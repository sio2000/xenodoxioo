/**
 * Regression tests for the bug that could auto-cancel a paid deposit booking.
 *
 * Three code paths apply a successful payment to a booking: the Stripe webhook, the client-side
 * confirm-status fallback, and the Express service. Whichever runs first marks the payment
 * COMPLETED, so the others skip. confirm-status did not save the card, so a booking confirmed
 * through it reached the scheduled balance charge with no payment method, failed twice, and was
 * auto-cancelled three weeks after the guest had paid.
 *
 * These tests pin the invariant that matters: ANY path that confirms a DEPOSIT must leave the
 * booking in a state chargeScheduledPayments can actually charge.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";
import {
  buildBookingUpdateAfterPayment,
  depositBookingCanBeCharged,
  scheduledBalanceChargeDate,
  paymentMethodIdFrom,
  customerIdFrom,
} from "../../server/lib/booking-payment-update";
import { isEligibleForBalanceChargeWindow } from "../../server/lib/balance-charge-policy";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const DAY = 24 * 60 * 60 * 1000;

const CARD = { stripePaymentMethodId: "pm_test_123", stripeCustomerId: "cus_test_123" };
const deposit = (over: Record<string, any> = {}) =>
  buildBookingUpdateAfterPayment({
    paymentType: "DEPOSIT",
    totalPaid: 250,
    totalPrice: 1000,
    checkInDate: "2026-06-01T12:00:00.000Z",
    balanceChargeDaysBefore: 21,
    ...CARD,
    ...over,
  });

describe("a confirmed DEPOSIT must be chargeable later", () => {
  it("stores the card and the customer", () => {
    const u = deposit();
    expect(u.stripe_payment_method_id).toBe("pm_test_123");
    expect(u.stripe_customer_id).toBe("cus_test_123");
    expect(depositBookingCanBeCharged(u as any)).toBe(true);
  });

  it("marks DEPOSIT_PAID with the balance still outstanding", () => {
    const u = deposit();
    expect(u.payment_status).toBe("DEPOSIT_PAID");
    expect(u.status).toBe("CONFIRMED");
    expect(u.deposit_paid).toBe(true);
    expect(u.balance_paid).toBeUndefined();
    expect(u.total_paid).toBe(250);
    expect(u.remaining_amount).toBe(750);
    expect(u.balance_charge_attempt_count).toBe(0);
  });

  it("schedules the balance for check-in minus balanceChargeDaysBefore", () => {
    expect(deposit().scheduled_charge_date.slice(0, 10)).toBe("2026-05-11");
    expect(deposit({ balanceChargeDaysBefore: 14 }).scheduled_charge_date.slice(0, 10)).toBe("2026-05-18");
  });

  it("the resulting row is picked up by the scheduler on the scheduled day, not before", () => {
    const u = deposit();
    const row = {
      status: u.status,
      payment_status: u.payment_status,
      balance_paid: false,
      balance_charge_attempt_count: u.balance_charge_attempt_count,
      check_in_date: "2026-06-01T12:00:00.000Z",
      remaining_amount: u.remaining_amount,
      balance_amount: u.remaining_amount,
    };
    const day = new Date(u.scheduled_charge_date);
    expect(isEligibleForBalanceChargeWindow(row, new Date(day.getTime() - DAY), 21)).toBe(false);
    expect(isEligibleForBalanceChargeWindow(row, day, 21)).toBe(true);
  });

  it("REGRESSION: a deposit confirmed without a card is flagged as uncharageable", () => {
    // This is exactly the state the old confirm-payment-status produced. The scheduler would
    // fail on it twice and cancel the booking.
    const u = deposit({ stripePaymentMethodId: null, stripeCustomerId: null });
    expect(u.stripe_payment_method_id).toBeUndefined();
    expect(depositBookingCanBeCharged(u as any)).toBe(false);
  });

  it("never loses a card that Stripe did provide", () => {
    for (const pi of [
      { payment_method: "pm_1", customer: "cus_1" },
      { payment_method: { id: "pm_1" }, customer: { id: "cus_1" } },
    ]) {
      expect(paymentMethodIdFrom(pi)).toBe("pm_1");
      expect(customerIdFrom(pi)).toBe("cus_1");
    }
    expect(paymentMethodIdFrom(null)).toBeNull();
    expect(paymentMethodIdFrom({})).toBeNull();
  });
});

describe("FULL and BALANCE payments settle the booking", () => {
  it("FULL leaves nothing owed and nothing scheduled", () => {
    const u = buildBookingUpdateAfterPayment({
      paymentType: "FULL", totalPaid: 1000, totalPrice: 1000,
      checkInDate: "2026-06-01T12:00:00.000Z", balanceChargeDaysBefore: 21, ...CARD,
    });
    expect(u.payment_status).toBe("PAID_FULL");
    expect(u.status).toBe("CONFIRMED");
    expect(u.deposit_paid).toBe(true);
    expect(u.balance_paid).toBe(true);
    expect(u.remaining_amount).toBe(0);
    expect(u.scheduled_charge_date).toBeUndefined();
  });

  it("BALANCE settles the booking and clears the outstanding amount", () => {
    const u = buildBookingUpdateAfterPayment({
      paymentType: "BALANCE", totalPaid: 1000, totalPrice: 1000,
      checkInDate: "2026-06-01T12:00:00.000Z", balanceChargeDaysBefore: 21, ...CARD,
    });
    expect(u.balance_paid).toBe(true);
    expect(u.payment_status).toBe("PAID_FULL");
    expect(u.remaining_amount).toBe(0);
  });

  it("a short BALANCE payment does NOT mark the booking settled", () => {
    const u = buildBookingUpdateAfterPayment({
      paymentType: "BALANCE", totalPaid: 400, totalPrice: 1000,
      checkInDate: "2026-06-01T12:00:00.000Z", balanceChargeDaysBefore: 21, ...CARD,
    });
    expect(u.balance_paid).toBe(true);
    expect(u.payment_status).toBeUndefined();
  });

  it("a settled booking is never picked up by the scheduler again", () => {
    const row = {
      status: "CONFIRMED", payment_status: "PAID_FULL", balance_paid: true,
      balance_charge_attempt_count: 0, check_in_date: "2026-06-01T12:00:00.000Z",
      remaining_amount: 0, balance_amount: 0,
    };
    expect(isEligibleForBalanceChargeWindow(row, new Date("2026-05-11"), 21)).toBe(false);
  });
});

describe("money never goes missing across deposit then balance", () => {
  it("deposit + balance always reconstructs the total, to the cent", () => {
    for (const total of [1, 3.33, 99.99, 724.5, 810, 1000, 1234.56, 12345.67]) {
      const dep = Math.round(total * 25) / 100;
      const d = buildBookingUpdateAfterPayment({
        paymentType: "DEPOSIT", totalPaid: dep, totalPrice: total,
        checkInDate: "2026-06-01T12:00:00.000Z", balanceChargeDaysBefore: 21, ...CARD,
      });
      expect(Math.round((d.total_paid + d.remaining_amount) * 100)).toBe(Math.round(total * 100));

      const b = buildBookingUpdateAfterPayment({
        paymentType: "BALANCE", totalPaid: total, totalPrice: total,
        checkInDate: "2026-06-01T12:00:00.000Z", balanceChargeDaysBefore: 21, ...CARD,
      });
      expect(b.payment_status).toBe("PAID_FULL");
      expect(b.remaining_amount).toBe(0);
    }
  });

  it("scheduled date arithmetic is timezone stable", () => {
    expect(scheduledBalanceChargeDate("2026-01-05T12:00:00.000Z", 21).slice(0, 10)).toBe("2025-12-15");
    expect(scheduledBalanceChargeDate("2026-03-25T12:00:00.000Z", 21).slice(0, 10)).toBe("2026-03-04");
  });
});

// ── Contract: every path that confirms a payment must use the shared builder ──────────────

const read = (p: string) => readFileSync(join(__dirname, "../../", p), "utf-8");

describe("contract — all three confirmation paths share one implementation", () => {
  const paths = {
    "stripe-webhook": "netlify/functions/stripe-webhook.ts",
    "confirm-payment-status": "netlify/functions/confirm-payment-status.ts",
    "payment.service": "server/services/payment.service.ts",
  };

  for (const [name, file] of Object.entries(paths)) {
    it(`${name} builds the booking update with buildBookingUpdateAfterPayment`, () => {
      expect(read(file)).toContain("buildBookingUpdateAfterPayment");
    });

    it(`${name} passes the card and customer from the PaymentIntent`, () => {
      const src = read(file);
      expect(src).toContain("paymentMethodIdFrom");
      expect(src).toContain("customerIdFrom");
    });

    it(`${name} no longer hand-rolls the DEPOSIT_PAID update`, () => {
      const src = read(file);
      expect(src).not.toContain('update.payment_status = "DEPOSIT_PAID"');
      expect(src).not.toContain('payment_status: payType === "FULL" ? "PAID_FULL" : "DEPOSIT_PAID"');
    });
  }

  it("confirm-payment-status computes total_paid from all completed payments, not just the last", () => {
    const src = read("netlify/functions/confirm-payment-status.ts");
    expect(src).toContain('.eq("status", "COMPLETED")');
    expect(src).not.toContain("total_paid: Number(payment.amount)");
  });

  it("the webhook repairs a deposit booking left without a card instead of skipping silently", () => {
    const src = read("netlify/functions/stripe-webhook.ts");
    expect(src).toContain("backfillDepositCard");
    expect(src).not.toContain('if (payment.status === "COMPLETED") return;');
  });

  it("the scheduler still refuses to charge a booking with no saved card", () => {
    const src = read("server/services/payment.service.ts");
    expect(src).toContain("!booking.stripe_customer_id || !booking.stripe_payment_method_id");
  });
});
