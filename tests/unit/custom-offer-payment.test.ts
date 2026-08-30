/**
 * Custom checkout offers (admin-generated links) must follow the SAME deposit rule as a normal
 * booking: deposit at checkout, balance charged automatically before check-in, auto-cancellation
 * if the balance cannot be taken. 100% is charged only when check-in is inside the full-payment
 * threshold, because the scheduled balance day would already have passed.
 *
 * Two layers here:
 *  1. behaviour of the shared pure helper (server/lib/offer-payment-policy.ts)
 *  2. contract tests pinning the four call sites to that helper, so they can never drift apart
 *     and charge one amount in Stripe while recording another in the database.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";
import {
  computeOfferPaymentSplit,
  reconcileOfferSplit,
  normalizeOfferPaymentSettings,
  parseOfferDate,
  OFFER_PAYMENT_DEFAULTS,
} from "../../server/lib/offer-payment-policy";
import { isEligibleForBalanceChargeWindow } from "../../server/lib/balance-charge-policy";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

const DAY = 24 * 60 * 60 * 1000;
/**
 * Fixed "now" so the tests never depend on the wall clock. Pinned to 12:00 UTC because offer
 * check-in dates are stored at UTC noon, so `checkInIn(n)` is then exactly n days away and the
 * threshold boundary is unambiguous.
 */
const NOW = new Date("2026-01-01T12:00:00.000Z");
/** UTC-noon check-in `days` days after NOW, the shape createCustomOffer writes. */
const checkInIn = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString().slice(0, 10);

describe("custom offer — deposit split (default 25% / 21 days)", () => {
  it("charges 25% now and leaves 75% as balance for a far-out check-in", () => {
    const s = computeOfferPaymentSplit(1000, checkInIn(60), OFFER_PAYMENT_DEFAULTS, NOW);
    expect(s.paymentType).toBe("DEPOSIT");
    expect(s.isFullPayment).toBe(false);
    expect(s.amountDueNow).toBe(250);
    expect(s.depositAmount).toBe(250);
    expect(s.balanceAmount).toBe(750);
  });

  it("does NOT charge the full amount for a DEPOSIT offer (the old behaviour)", () => {
    const s = computeOfferPaymentSplit(1000, checkInIn(60), OFFER_PAYMENT_DEFAULTS, NOW);
    expect(s.amountDueNow).not.toBe(1000);
  });

  it("amountDueNow always equals depositAmount", () => {
    for (const total of [100, 724.5, 1999.99, 55.55]) {
      const s = computeOfferPaymentSplit(total, checkInIn(90), OFFER_PAYMENT_DEFAULTS, NOW);
      expect(s.amountDueNow).toBe(s.depositAmount);
    }
  });

  it("handles a real-world non-round total (724.50 → 181.13 + 543.37)", () => {
    const s = computeOfferPaymentSplit(724.5, checkInIn(60), OFFER_PAYMENT_DEFAULTS, NOW);
    expect(s.depositAmount).toBe(181.13);
    expect(s.balanceAmount).toBe(543.37);
  });

  it("deposit + balance equals the total EXACTLY — no stray cent can strand a booking", () => {
    const totals = [1, 3.33, 10.01, 99.99, 100, 333.33, 724.5, 1000, 1234.56, 9999.99, 12345.67];
    for (const total of totals) {
      const s = computeOfferPaymentSplit(total, checkInIn(60), OFFER_PAYMENT_DEFAULTS, NOW);
      expect(Math.round((s.depositAmount + s.balanceAmount) * 100)).toBe(Math.round(total * 100));
    }
  });
});

describe("custom offer — 21-day full-payment threshold", () => {
  it("charges 100% when check-in is 10 days away", () => {
    const s = computeOfferPaymentSplit(1000, checkInIn(10), OFFER_PAYMENT_DEFAULTS, NOW);
    expect(s.paymentType).toBe("FULL");
    expect(s.amountDueNow).toBe(1000);
    expect(s.balanceAmount).toBe(0);
    expect(s.scheduledChargeDate).toBeNull();
  });

  it("charges 100% at exactly the threshold (21 days)", () => {
    const s = computeOfferPaymentSplit(1000, checkInIn(21), OFFER_PAYMENT_DEFAULTS, NOW);
    expect(s.paymentType).toBe("FULL");
    expect(s.amountDueNow).toBe(1000);
  });

  it("switches to DEPOSIT one day past the threshold (22 days)", () => {
    const s = computeOfferPaymentSplit(1000, checkInIn(22), OFFER_PAYMENT_DEFAULTS, NOW);
    expect(s.paymentType).toBe("DEPOSIT");
    expect(s.amountDueNow).toBe(250);
  });

  it("charges 100% for a check-in that is today or already past", () => {
    for (const days of [0, -1, -30]) {
      const s = computeOfferPaymentSplit(500, checkInIn(days), OFFER_PAYMENT_DEFAULTS, NOW);
      expect(s.paymentType).toBe("FULL");
      expect(s.amountDueNow).toBe(500);
    }
  });

  it("uses the exact same day-count formula as the normal booking flow", () => {
    // create-guest-payment-intent.ts / booking.service.daysUntilDate:
    //   Math.ceil((checkIn - now) / DAY) <= fullPaymentThresholdDays  ->  FULL
    for (const days of [-5, 0, 1, 20, 21, 22, 45, 400]) {
      const checkIn = checkInIn(days);
      const expectedDays = Math.ceil((parseOfferDate(checkIn).getTime() - NOW.getTime()) / DAY);
      const s = computeOfferPaymentSplit(1000, checkIn, OFFER_PAYMENT_DEFAULTS, NOW);
      expect(s.daysToCheckIn).toBe(expectedDays);
      expect(s.isFullPayment).toBe(expectedDays <= OFFER_PAYMENT_DEFAULTS.fullPaymentThresholdDays);
    }
  });
});

describe("custom offer — scheduled balance charge date", () => {
  it("is exactly balanceChargeDaysBefore days before check-in", () => {
    const s = computeOfferPaymentSplit(1000, "2026-06-01", OFFER_PAYMENT_DEFAULTS, NOW);
    expect(s.scheduledChargeDate?.slice(0, 10)).toBe("2026-05-11");
  });

  it("is null for FULL payments (nothing left to charge)", () => {
    const s = computeOfferPaymentSplit(1000, checkInIn(5), OFFER_PAYMENT_DEFAULTS, NOW);
    expect(s.scheduledChargeDate).toBeNull();
  });
});

describe("custom offer — fulfilment is derived from the amount Stripe charged", () => {
  it("records a deposit payment as DEPOSIT_PAID with the balance still outstanding", () => {
    const s = reconcileOfferSplit(1000, "2026-06-01", 250, OFFER_PAYMENT_DEFAULTS);
    expect(s.paymentType).toBe("DEPOSIT");
    expect(s.isFullPayment).toBe(false);
    expect(s.depositAmount).toBe(250);
    expect(s.balanceAmount).toBe(750);
    expect(s.scheduledChargeDate?.slice(0, 10)).toBe("2026-05-11");
  });

  it("records a full payment as settled with nothing scheduled", () => {
    const s = reconcileOfferSplit(1000, "2026-06-01", 1000, OFFER_PAYMENT_DEFAULTS);
    expect(s.paymentType).toBe("FULL");
    expect(s.isFullPayment).toBe(true);
    expect(s.balanceAmount).toBe(0);
    expect(s.scheduledChargeDate).toBeNull();
  });

  it("never marks a booking paid in full when only the deposit was taken, whatever the clock says", () => {
    // The threshold rolls over at 12:00 UTC. If the intent was created just before the rollover
    // and the webhook lands just after, a clock-based recomputation would say FULL while Stripe
    // only took 25%. Deriving from the charged amount makes that impossible.
    const charged = computeOfferPaymentSplit(1000, checkInIn(22), OFFER_PAYMENT_DEFAULTS, NOW);
    expect(charged.paymentType).toBe("DEPOSIT");
    expect(charged.amountDueNow).toBe(250);

    const fulfilledLater = reconcileOfferSplit(1000, checkInIn(22), charged.amountDueNow, OFFER_PAYMENT_DEFAULTS);
    expect(fulfilledLater.paymentType).toBe("DEPOSIT");
    expect(fulfilledLater.depositAmount).toBe(250);
    expect(fulfilledLater.balanceAmount).toBe(750);
  });

  it("round-trips every charged amount back to a total that still adds up", () => {
    for (const total of [1, 3.33, 99.99, 724.5, 1000, 12345.67]) {
      const charged = computeOfferPaymentSplit(total, checkInIn(60), OFFER_PAYMENT_DEFAULTS, NOW);
      const fulfilled = reconcileOfferSplit(total, checkInIn(60), charged.amountDueNow, OFFER_PAYMENT_DEFAULTS);
      expect(fulfilled.depositAmount).toBe(charged.depositAmount);
      expect(fulfilled.balanceAmount).toBe(charged.balanceAmount);
      expect(fulfilled.paymentType).toBe(charged.paymentType);
      expect(Math.round((fulfilled.depositAmount + fulfilled.balanceAmount) * 100)).toBe(Math.round(total * 100));
    }
  });

  it("clamps a rounding overshoot instead of writing a negative balance", () => {
    const s = reconcileOfferSplit(1000, "2026-06-01", 1000.004, OFFER_PAYMENT_DEFAULTS);
    expect(s.balanceAmount).toBe(0);
    expect(s.isFullPayment).toBe(true);
  });
});

describe("custom offer — the resulting booking is picked up by the balance scheduler", () => {
  /** The row a DEPOSIT offer writes, as the scheduler will read it back. */
  const bookingRowFor = (checkIn: string) => {
    const charged = computeOfferPaymentSplit(1000, checkIn, OFFER_PAYMENT_DEFAULTS, NOW);
    const s = reconcileOfferSplit(1000, checkIn, charged.amountDueNow, OFFER_PAYMENT_DEFAULTS);
    return {
      status: "CONFIRMED",
      payment_status: s.isFullPayment ? "PAID_FULL" : "DEPOSIT_PAID",
      balance_paid: s.isFullPayment,
      balance_charge_attempt_count: 0,
      check_in_date: parseOfferDate(checkIn).toISOString(),
      remaining_amount: s.balanceAmount,
      balance_amount: s.balanceAmount,
    };
  };

  it("becomes eligible on the balance day (check-in − 21 days)", () => {
    const row = bookingRowFor("2026-06-01");
    expect(row.payment_status).toBe("DEPOSIT_PAID");
    expect(isEligibleForBalanceChargeWindow(row, new Date("2026-05-11T08:00:00Z"), 21)).toBe(true);
  });

  it("is NOT eligible the day before the balance day", () => {
    const row = bookingRowFor("2026-06-01");
    expect(isEligibleForBalanceChargeWindow(row, new Date("2026-05-10T08:00:00Z"), 21)).toBe(false);
  });

  it("a FULL offer booking is never picked up by the scheduler", () => {
    const row = bookingRowFor(checkInIn(10));
    expect(row.payment_status).toBe("PAID_FULL");
    expect(isEligibleForBalanceChargeWindow(row, new Date("2026-12-31T08:00:00Z"), 21)).toBe(false);
  });
});

describe("custom offer — settings come from payment_settings, not hardcoded", () => {
  it("honours a different deposit percentage and threshold", () => {
    const settings = normalizeOfferPaymentSettings({
      deposit_percentage: 40,
      full_payment_threshold_days: 14,
      balance_charge_days_before: 14,
    });
    const s = computeOfferPaymentSplit(1000, checkInIn(30), settings, NOW);
    expect(s.depositAmount).toBe(400);
    expect(s.balanceAmount).toBe(600);

    const inside = computeOfferPaymentSplit(1000, checkInIn(14), settings, NOW);
    expect(inside.paymentType).toBe("FULL");
  });

  it("falls back to 25 / 21 / 21 when payment_settings is missing", () => {
    expect(normalizeOfferPaymentSettings(null)).toEqual(OFFER_PAYMENT_DEFAULTS);
    expect(normalizeOfferPaymentSettings({})).toEqual(OFFER_PAYMENT_DEFAULTS);
  });

  it("accepts both snake_case rows and camelCase settings objects", () => {
    const snake = normalizeOfferPaymentSettings({ deposit_percentage: 30, full_payment_threshold_days: 10, balance_charge_days_before: 12 });
    const camel = normalizeOfferPaymentSettings({ depositPercentage: 30, fullPaymentThresholdDays: 10, balanceChargeDaysBefore: 12 });
    expect(snake).toEqual(camel);
  });
});

describe("custom offer — date parsing is timezone stable", () => {
  it("normalises a plain date, an ISO timestamp and a Date to the same UTC noon", () => {
    const a = parseOfferDate("2026-06-01");
    const b = parseOfferDate("2026-06-01T12:00:00.000Z");
    const c = parseOfferDate(new Date("2026-06-01T12:00:00.000Z"));
    expect(a.toISOString()).toBe("2026-06-01T12:00:00.000Z");
    expect(b.toISOString()).toBe(a.toISOString());
    expect(c.toISOString()).toBe(a.toISOString());
  });

  it("gives the same split whether check-in is a date string or a timestamp", () => {
    const fromDate = computeOfferPaymentSplit(1000, "2026-06-01", OFFER_PAYMENT_DEFAULTS, NOW);
    const fromTs = computeOfferPaymentSplit(1000, "2026-06-01T12:00:00.000Z", OFFER_PAYMENT_DEFAULTS, NOW);
    expect(fromTs).toEqual(fromDate);
  });
});

// ── Contract tests: every call site must use the shared helper ──────────────────────

describe("contract — netlify/functions/api.ts offer endpoints", () => {
  const source = readFileSync(join(__dirname, "../../netlify/functions/api.ts"), "utf-8");

  it("create-intent-from-offer charges the split, not custom_total_eur", () => {
    expect(source).toContain("const amountEur = offerSplit.amountDueNow;");
    expect(source).not.toContain("const amountEur = Number(offer.custom_total_eur) || 0;");
  });

  it("create-intent-from-offer keeps the card on file for DEPOSIT", () => {
    expect(source).toContain("piParams.setup_future_usage = 'off_session';");
  });

  it("complete-offer-payment derives the split from the charged amount", () => {
    expect(source).toContain("reconcileOfferSplit");
    expect(source).toContain("(pi.amount_received || pi.amount || 0) / 100");
  });

  it("complete-offer-payment records the split and the saved card", () => {
    expect(source).toContain("deposit_amount: split.depositAmount");
    expect(source).toContain("remaining_amount: split.balanceAmount");
    expect(source).toContain("payment_type: split.paymentType");
    expect(source).toContain("scheduled_charge_date: split.scheduledChargeDate");
    expect(source).toContain("stripe_payment_method_id: piPaymentMethodId");
  });

  it("complete-offer-payment marks DEPOSIT_PAID rather than always PAID_FULL", () => {
    expect(source).toContain("payment_status: split.isFullPayment ? 'PAID_FULL' : 'DEPOSIT_PAID'");
  });

  it("no offer path still hardcodes a FULL payment type", () => {
    expect(source).not.toContain("paymentType: 'FULL' } })");
    expect(source).not.toContain("payment_type: 'FULL',\n            stripe_payment_intent_id: paymentIntentId,");
  });
});

describe("contract — netlify/functions/stripe-webhook.ts offer fulfilment", () => {
  const source = readFileSync(join(__dirname, "../../netlify/functions/stripe-webhook.ts"), "utf-8");

  it("derives the split from the amount Stripe charged, not from the clock", () => {
    expect(source).toContain("reconcileOfferSplit");
    expect(source).toContain("paymentIntent.amount_received || paymentIntent.amount");
    expect(source).not.toContain("computeOfferPaymentSplit");
  });

  it("writes the deposit fields the scheduler depends on", () => {
    expect(source).toContain("deposit_amount: split.depositAmount");
    expect(source).toContain("balance_amount: split.balanceAmount");
    expect(source).toContain("remaining_amount: split.balanceAmount");
    expect(source).toContain("scheduled_charge_date: split.scheduledChargeDate");
    expect(source).toContain("balance_charge_attempt_count: 0");
  });

  it("stores the Stripe customer AND payment method for the off-session balance charge", () => {
    expect(source).toContain("stripe_customer_id: stripeCustomerId");
    expect(source).toContain("stripe_payment_method_id: stripePaymentMethodId");
    expect(source).toContain("paymentIntent.payment_method");
  });

  it("marks DEPOSIT_PAID so chargeScheduledPayments picks the booking up", () => {
    expect(source).toContain('payment_status: split.isFullPayment ? "PAID_FULL" : "DEPOSIT_PAID"');
  });
});

describe("contract — server/services/payment.service.ts offer flow", () => {
  const source = readFileSync(join(__dirname, "../../server/services/payment.service.ts"), "utf-8");

  it("uses the shared split helper for the offer payment intent", () => {
    expect(source).toContain("computeOfferPaymentSplit");
    expect(source).toContain("const amountEur = split.amountDueNow;");
  });

  it("fulfils the booking from the charged amount and refuses to guess", () => {
    expect(source).toContain("reconcileOfferSplit");
    expect(source).toContain("(pi.amount_received || pi.amount || 0) / 100");
    expect(source).toContain("charged amount unknown");
  });

  it("keeps the card on file for DEPOSIT offers", () => {
    expect(source).toContain('intentParams.setup_future_usage = "off_session"');
  });

  it("never falls back to a guest uuid that has no users row", () => {
    // payments.user_id is a FK; the all-zero uuid does not exist, so an offer booking
    // (user_id NULL) would abort the whole scheduler run on a failed balance charge.
    expect(source).not.toContain('"00000000-0000-0000-0000-000000000000"');
    expect(source).toContain("booking.user_id || GUEST_USER_ID");
  });
});

describe("contract — client checkout shows the server's split", () => {
  const source = readFileSync(join(__dirname, "../../client/pages/Checkout.tsx"), "utf-8");

  it("no longer hardcodes isFullPayment for offer links", () => {
    expect(source).not.toContain("isFullPayment: true,");
    expect(source).toContain("isFullPayment: offerIsFullPayment");
  });

  it("takes the payment type from the API response", () => {
    expect(source).toContain('setPaymentType(paymentJson.data.paymentType || "FULL")');
  });
});
