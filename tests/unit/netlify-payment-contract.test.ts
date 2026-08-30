/**
 * Contract tests: Netlify functions (create-guest-payment-intent, api.ts)
 * must use the same 25%/75% and 21-day logic as the main payment service.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

describe("Netlify create-guest-payment-intent - 25% / 21 days contract", () => {
  const path = join(__dirname, "../../netlify/functions/create-guest-payment-intent.ts");
  const source = readFileSync(path, "utf-8");

  it("uses fullPaymentThresholdDays default 21", () => {
    expect(source).toContain("fullPaymentThresholdDays = 21");
  });

  it("uses depositPct default 25", () => {
    expect(source).toContain("depositPct = 25");
  });

  it("determines FULL when daysToCheckIn <= fullPaymentThresholdDays", () => {
    expect(source).toContain("daysToCheckIn <= fullPaymentThresholdDays");
    expect(source).toContain("FULL");
    expect(source).toContain("DEPOSIT");
  });

  it("charges total_price for FULL, deposit_amount for DEPOSIT", () => {
    expect(source).toContain("effectiveType === \"FULL\"");
    expect(source).toContain("booking.total_price");
    expect(source).toContain("deposit_amount");
  });

  it("sets setup_future_usage for DEPOSIT (off-session balance charge)", () => {
    expect(source).toContain("setup_future_usage");
    expect(source).toContain("off_session");
  });
});

describe("Netlify stripe-webhook - scheduled_charge_date 21 days", () => {
  const path = join(__dirname, "../../netlify/functions/stripe-webhook.ts");
  const source = readFileSync(path, "utf-8");

  // The DEPOSIT update now lives in the shared builder (server/lib/booking-payment-update.ts) so
  // the webhook, the client-side confirm-status fallback and the Express service cannot drift
  // apart. These assertions check the webhook still feeds it the right inputs; the resulting
  // values are verified behaviourally in tests/unit/deposit-balance-integrity.test.ts.
  it("reads balance_charge_days_before and passes it to the shared builder", () => {
    expect(source).toContain("balance_charge_days_before");
    expect(source).toContain("buildBookingUpdateAfterPayment");
    expect(source).toContain("balanceChargeDaysBefore");
  });

  it("the shared builder sets scheduled_charge_date from that setting", () => {
    const helper = readFileSync(join(__dirname, "../../server/lib/booking-payment-update.ts"), "utf-8");
    expect(helper).toContain("scheduled_charge_date");
    expect(helper).toContain("scheduledBalanceChargeDate");
    expect(helper).toContain("setUTCDate");
  });

  it("updates DEPOSIT_PAID and stores stripe_payment_method_id for future charge", () => {
    const helper = readFileSync(join(__dirname, "../../server/lib/booking-payment-update.ts"), "utf-8");
    expect(helper).toContain("DEPOSIT_PAID");
    expect(helper).toContain("stripe_payment_method_id");
    // The webhook must actually supply the card, not just rely on the builder accepting one.
    expect(source).toContain("paymentMethodIdFrom");
  });
});
