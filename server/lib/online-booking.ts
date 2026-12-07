/**
 * The site is an enquiry-only landing page: guests book by phone/email, never online.
 * Every endpoint that creates a booking, takes a payment or charges a card checks this flag
 * and answers 410 Gone. Flip to false only if online booking is ever reintroduced.
 */
export const ONLINE_BOOKING_RETIRED = true;

export const RETIRED_RESPONSE = {
  success: false,
  error: "Online booking is no longer available. Please contact us by phone or email.",
} as const;

/** POST endpoints that create bookings, take/refund payments, charge cards or create guest accounts. */
const RETIRED_POST_PATHS: RegExp[] = [
  /^\/api\/bookings\/?$/,
  /^\/api\/bookings\/[^/]+\/cancel\/?$/,
  /^\/api\/payments\/(create-intent|create-intent-from-offer|complete-offer-payment|create-guest-intent|refund|run-scheduler)\/?$/,
  /^\/api\/cancel-booking\/?$/,
  /^\/api\/auth\/register\/?$/,
  /^\/api\/inquiries\/admin\/[^/]+\/custom-offer\/?$/,
];

export function isRetiredBookingRequest(method: string, path: string): boolean {
  if (!ONLINE_BOOKING_RETIRED || method.toUpperCase() !== "POST") return false;
  const clean = path.split("?")[0];
  return RETIRED_POST_PATHS.some((re) => re.test(clean));
}
