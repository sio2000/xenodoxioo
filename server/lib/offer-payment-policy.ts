/**
 * Pure payment policy for custom checkout offers (admin-generated checkout links).
 *
 * Custom offers used to always charge 100% up front. They now follow the SAME rule as a
 * normal booking: a deposit is charged at checkout and the balance is charged automatically
 * by the scheduled balance job (`chargeScheduledPayments`) `balanceChargeDaysBefore` days
 * before check-in — with the same two-strike auto-cancellation if the balance cannot be taken.
 *
 * Exception (unchanged behaviour, and the only case that still charges 100%):
 * when check-in is within `fullPaymentThresholdDays`, the scheduled balance day has already
 * passed, so the whole amount must be taken at checkout. This mirrors
 * `calculateBookingPrice` (server/services/booking.service.ts) and
 * `create-guest-payment-intent` (netlify/functions/create-guest-payment-intent.ts).
 *
 * This module is intentionally free of DB / Stripe / network imports so that every call site
 * (Netlify webhook, Netlify api function, Express payment service, client checkout) derives
 * an IDENTICAL split, and so it can be unit-tested without any infrastructure.
 */

export type OfferPaymentSettings = {
  /** Percentage 0-100, straight from payment_settings.deposit_percentage (e.g. 25). */
  depositPercentage: number;
  /** Charge 100% when check-in is this many days away or fewer (e.g. 21). */
  fullPaymentThresholdDays: number;
  /** Balance is charged this many days before check-in (e.g. 21). */
  balanceChargeDaysBefore: number;
};

export const OFFER_PAYMENT_DEFAULTS: OfferPaymentSettings = {
  depositPercentage: 25,
  fullPaymentThresholdDays: 21,
  balanceChargeDaysBefore: 21,
};

export type OfferPaymentSplit = {
  paymentType: "FULL" | "DEPOSIT";
  isFullPayment: boolean;
  /** Amount actually charged at checkout. Always equals depositAmount. */
  amountDueNow: number;
  /** bookings.deposit_amount */
  depositAmount: number;
  /** bookings.balance_amount and bookings.remaining_amount */
  balanceAmount: number;
  /** bookings.scheduled_charge_date — null for FULL payments. */
  scheduledChargeDate: string | null;
  /** Whole days from now until check-in, for logging / diagnostics. */
  daysToCheckIn: number;
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Parse an offer check-in/check-out value to UTC noon of that calendar day.
 *
 * custom_checkout_offers rows are written by createCustomOffer as UTC noon already, so this is
 * a no-op for well-formed rows; it also normalises any legacy row or plain "YYYY-MM-DD" string.
 * UTC noon keeps the calendar day stable regardless of the server timezone or DST.
 */
export function parseOfferDate(value: string | Date): Date {
  if (value instanceof Date) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate(), 12, 0, 0));
  }
  const s = String(value || "").trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    return new Date(Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10), 12, 0, 0));
  }
  return new Date(s);
}

export function normalizeOfferPaymentSettings(raw: any): OfferPaymentSettings {
  if (!raw) return { ...OFFER_PAYMENT_DEFAULTS };
  return {
    depositPercentage: Number(raw.deposit_percentage ?? raw.depositPercentage) || OFFER_PAYMENT_DEFAULTS.depositPercentage,
    fullPaymentThresholdDays:
      Number(raw.full_payment_threshold_days ?? raw.fullPaymentThresholdDays) || OFFER_PAYMENT_DEFAULTS.fullPaymentThresholdDays,
    balanceChargeDaysBefore:
      Number(raw.balance_charge_days_before ?? raw.balanceChargeDaysBefore) || OFFER_PAYMENT_DEFAULTS.balanceChargeDaysBefore,
  };
}

/**
 * The single source of truth for how much a custom offer charges at checkout.
 *
 * `deposit + balance` is guaranteed to equal `customTotalEur` exactly (balance is derived by
 * subtraction, never by an independent percentage), so a booking can never be left with a
 * stray remaining cent that would keep it in DEPOSIT_PAID forever.
 */
export function computeOfferPaymentSplit(
  customTotalEur: number,
  checkInDate: string | Date,
  settings: OfferPaymentSettings = OFFER_PAYMENT_DEFAULTS,
  now: Date = new Date(),
): OfferPaymentSplit {
  const total = round2(Number(customTotalEur) || 0);
  const checkIn = parseOfferDate(checkInDate);
  const daysToCheckIn = Math.ceil((checkIn.getTime() - now.getTime()) / MS_PER_DAY);

  const isFullPayment = daysToCheckIn <= settings.fullPaymentThresholdDays;

  const depositAmount = isFullPayment ? total : round2((total * settings.depositPercentage) / 100);
  const balanceAmount = round2(total - depositAmount);

  let scheduledChargeDate: string | null = null;
  if (!isFullPayment) {
    const chargeDay = new Date(checkIn.getTime());
    chargeDay.setUTCDate(chargeDay.getUTCDate() - settings.balanceChargeDaysBefore);
    scheduledChargeDate = chargeDay.toISOString();
  }

  return {
    paymentType: isFullPayment ? "FULL" : "DEPOSIT",
    isFullPayment,
    amountDueNow: depositAmount,
    depositAmount,
    balanceAmount,
    scheduledChargeDate,
    daysToCheckIn,
  };
}

/**
 * The split to WRITE when fulfilling a paid offer, derived from the amount Stripe actually took.
 *
 * `computeOfferPaymentSplit` decides what to charge and depends on the clock. Fulfilment happens
 * moments later, and the day count rolls over at 12:00 UTC (offer check-in dates are stored at UTC
 * noon), so recomputing at fulfilment time could classify a payment differently from the intent
 * that was charged — recording a booking as paid in full when only the deposit was taken.
 *
 * Deriving from `amountPaidEur` removes the clock from the equation entirely: the booking row can
 * never disagree with Stripe. The scheduled charge date is still derived from check-in, which is
 * a fixed date and therefore safe.
 */
export function reconcileOfferSplit(
  customTotalEur: number,
  checkInDate: string | Date,
  amountPaidEur: number,
  settings: OfferPaymentSettings = OFFER_PAYMENT_DEFAULTS,
): OfferPaymentSplit {
  const total = round2(Number(customTotalEur) || 0);
  const paid = round2(Number(amountPaidEur) || 0);
  const balanceAmount = Math.max(0, round2(total - paid));
  const isFullPayment = balanceAmount <= 0;

  let scheduledChargeDate: string | null = null;
  if (!isFullPayment) {
    const chargeDay = parseOfferDate(checkInDate);
    chargeDay.setUTCDate(chargeDay.getUTCDate() - settings.balanceChargeDaysBefore);
    scheduledChargeDate = chargeDay.toISOString();
  }

  return {
    paymentType: isFullPayment ? "FULL" : "DEPOSIT",
    isFullPayment,
    amountDueNow: paid,
    depositAmount: paid,
    balanceAmount,
    scheduledChargeDate,
    daysToCheckIn: Math.ceil((parseOfferDate(checkInDate).getTime() - Date.now()) / MS_PER_DAY),
  };
}
