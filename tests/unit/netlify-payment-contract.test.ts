/**
 * Contract tests: Netlify functions (create-guest-payment-intent, api.ts)
 * must use the same 25%/75% and 21-day logic as the main payment service.
 */

import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

describe("online booking retired: no Netlify function creates or charges payments", () => {
  it("the guest payment-intent and balance-charge functions are gone", () => {
    expect(existsSync(join(__dirname, "../../netlify/functions/create-guest-payment-intent.ts"))).toBe(false);
    expect(existsSync(join(__dirname, "../../netlify/functions/charge-scheduled-payments.ts"))).toBe(false);
  });

  it("netlify.toml no longer schedules a balance charge or routes to a payment-intent function", () => {
    const toml = readFileSync(join(__dirname, "../../netlify.toml"), "utf-8");
    expect(toml).not.toContain('[functions."charge-scheduled-payments"]');
    expect(toml).not.toContain("create-guest-payment-intent");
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
