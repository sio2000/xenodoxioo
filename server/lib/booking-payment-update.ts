/**
 * The single definition of what a booking row must look like after a payment succeeds.
 *
 * Three code paths apply a successful payment to a booking:
 *   1. netlify/functions/stripe-webhook.ts   — the Stripe webhook (primary)
 *   2. netlify/functions/confirm-payment-status.ts — the client-side fallback, called by the
 *      checkout page the moment Stripe resolves, in case the webhook is slow or never arrives
 *   3. server/services/payment.service.ts    — the Express server (dev / self-hosted)
 *
 * They used to build this update independently, and (2) omitted stripe_payment_method_id.
 * Because whichever path runs first marks the payment COMPLETED, the other one skips — so a
 * deposit booking confirmed through (2) never stored the card. Three weeks later the scheduled
 * balance charge could not run, failed twice, and auto-cancelled a booking the guest had paid for.
 *
 * Keeping the rule in one pure function is what stops that class of bug coming back: any path
 * that forgets a field now fails the contract tests instead of silently losing a booking.
 */

export type BookingPaymentUpdateInput = {
  /** payments.payment_type for the payment that just succeeded. */
  paymentType: string;
  /** Sum of every COMPLETED payment on the booking, in euros. */
  totalPaid: number;
  /** bookings.total_price, in euros. */
  totalPrice: number;
  /** bookings.check_in_date — used to derive the scheduled balance charge date. */
  checkInDate: string | Date;
  /** payment_settings.balance_charge_days_before (e.g. 21). */
  balanceChargeDaysBefore: number;
  /**
   * The card Stripe used, from PaymentIntent.payment_method. REQUIRED in practice for a DEPOSIT:
   * without it chargeScheduledPayments cannot take the balance off-session and the booking is
   * auto-cancelled after two failed attempts.
   */
  stripePaymentMethodId?: string | null;
  /** PaymentIntent.customer — also required by the off-session balance charge. */
  stripeCustomerId?: string | null;
};

/** Treat the booking as settled once payments cover 99% of the total (rounding tolerance). */
const SETTLED_RATIO = 0.99;

/**
 * The day the outstanding balance is charged: check-in minus `balanceChargeDaysBefore` days.
 * UTC arithmetic so the date does not drift with the server timezone or DST.
 */
export function scheduledBalanceChargeDate(
  checkInDate: string | Date,
  balanceChargeDaysBefore: number,
): string {
  const d = new Date(checkInDate);
  d.setUTCDate(d.getUTCDate() - balanceChargeDaysBefore);
  return d.toISOString();
}

/**
 * Build the `bookings` update for a payment that has just succeeded.
 *
 * DEPOSIT  -> DEPOSIT_PAID + the card and schedule the balance charge needs
 * BALANCE  -> settles the booking when the payments cover the total
 * FULL     -> PAID_FULL, nothing outstanding
 */
export function buildBookingUpdateAfterPayment(
  input: BookingPaymentUpdateInput,
): Record<string, any> {
  const { paymentType, totalPaid, totalPrice, checkInDate, balanceChargeDaysBefore } = input;

  const update: Record<string, any> = { total_paid: totalPaid };

  if (paymentType === "DEPOSIT") {
    update.deposit_paid = true;
    update.payment_status = "DEPOSIT_PAID";
    update.status = "CONFIRMED";
    update.payment_type = "DEPOSIT";
    update.balance_charge_attempt_count = 0;
    update.scheduled_charge_date = scheduledBalanceChargeDate(checkInDate, balanceChargeDaysBefore);
    update.remaining_amount = Math.round((totalPrice - totalPaid) * 100) / 100;
  } else if (paymentType === "BALANCE") {
    update.balance_paid = true;
    if (totalPaid >= totalPrice * SETTLED_RATIO) {
      update.payment_status = "PAID_FULL";
      update.remaining_amount = 0;
    }
  } else if (paymentType === "FULL") {
    update.deposit_paid = true;
    update.balance_paid = true;
    update.payment_status = "PAID_FULL";
    update.status = "CONFIRMED";
    update.payment_type = "FULL";
    update.balance_charge_attempt_count = 0;
    update.remaining_amount = 0;
  }

  // Written for every payment type: a DEPOSIT cannot be charged later without them, and keeping
  // them on FULL bookings makes refunds and support lookups possible.
  if (input.stripePaymentMethodId) update.stripe_payment_method_id = input.stripePaymentMethodId;
  if (input.stripeCustomerId) update.stripe_customer_id = input.stripeCustomerId;

  return update;
}

/**
 * True when a booking left in this state can actually have its balance collected later.
 *
 * chargeScheduledPayments requires BOTH the Stripe customer and the saved card; if either is
 * missing it records a failure and, after the retry, cancels the booking. Call sites log loudly
 * when this returns false so a silent auto-cancellation three weeks later becomes a visible
 * error at payment time.
 */
export function depositBookingCanBeCharged(booking: {
  stripe_customer_id?: string | null;
  stripe_payment_method_id?: string | null;
}): boolean {
  return Boolean(booking.stripe_customer_id) && Boolean(booking.stripe_payment_method_id);
}

/** Extract the card id from a PaymentIntent, whether expanded or not. */
export function paymentMethodIdFrom(pi: any): string | null {
  if (!pi) return null;
  return typeof pi.payment_method === "string" ? pi.payment_method : pi.payment_method?.id ?? null;
}

/** Extract the customer id from a PaymentIntent, whether expanded or not. */
export function customerIdFrom(pi: any): string | null {
  if (!pi) return null;
  return typeof pi.customer === "string" ? pi.customer : pi.customer?.id ?? null;
}
