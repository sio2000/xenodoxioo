import './silence-logs';
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import {
  reconcileOfferSplit,
  normalizeOfferPaymentSettings,
  parseOfferDate,
} from "../../server/lib/offer-payment-policy";
import {
  buildBookingUpdateAfterPayment,
  depositBookingCanBeCharged,
  paymentMethodIdFrom,
  customerIdFrom,
} from "../../server/lib/booking-payment-update";

const GUEST_USER_ID = "00000000-0000-0000-0000-000000000001";

export const handler = async (event: any) => {
  console.log("[WEBHOOK] Received request");
  const sig = event.headers["stripe-signature"] || event.headers["Stripe-Signature"];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!sig) {
    console.error("[WEBHOOK] Missing stripe-signature header");
    return { statusCode: 400, body: "Missing signature" };
  }

  const rawBody = typeof event.body === "string" ? event.body : JSON.stringify(event.body || {});

  if (!webhookSecret) {
    console.error("[WEBHOOK] STRIPE_WEBHOOK_SECRET not set — webhook cannot verify events");
    return { statusCode: 500, body: "Webhook not configured" };
  }

  let stripeEvent: Stripe.Event;
  try {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {});
    stripeEvent = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err: any) {
    console.error("[WEBHOOK] Signature verification failed:", err.message);
    return { statusCode: 400, body: `Webhook Error: ${err.message}` };
  }

  console.log("[WEBHOOK] Verified event:", stripeEvent.type, stripeEvent.id);

  const supabase = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {});

  try {
    if (stripeEvent.type === "payment_intent.succeeded") {
      const pi = stripeEvent.data.object as Stripe.PaymentIntent;
      const chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id;
      console.log("[WEBHOOK] Processing payment_intent.succeeded", pi.id);
      await processSuccessfulPayment(supabase, stripe, pi.id, chargeId);
    } else if (stripeEvent.type === "charge.succeeded") {
      const charge = stripeEvent.data.object as Stripe.Charge;
      if (charge.payment_intent) {
        const piId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent.id;
        // Custom offers are fulfilled on payment_intent.succeeded (pending row is deleted there).
        // Stripe also sends charge.succeeded — running again would log a false "missing pending" error.
        const piMeta = await stripe.paymentIntents.retrieve(piId);
        if (piMeta.metadata?.type === "custom_offer" || piMeta.metadata?.offerToken) {
          console.log("[WEBHOOK] Skipping charge.succeeded for custom_offer PI (already handled):", piId);
        } else {
          await processSuccessfulPayment(supabase, stripe, piId, charge.id);
        }
      }
    }
  } catch (err: any) {
    console.error("[WEBHOOK] Processing error:", err);
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }

  return { statusCode: 200, body: JSON.stringify({ received: true }) };
};

async function processOfferPayment(
  supabase: ReturnType<typeof createClient>,
  paymentIntent: Stripe.PaymentIntent,
  paymentIntentId: string,
  chargeId?: string
) {
  console.log("[WEBHOOK-OFFER] Starting processOfferPayment for PI", paymentIntentId);

  // Ensure guest user exists (required for payments FK)
  const { error: guestErr } = await supabase.from("users").upsert(
    {
      id: GUEST_USER_ID,
      email: "guest-system@leonidionhouses.com",
      first_name: "Guest",
      last_name: "User",
      password: "no-login-placeholder",
      role: "CUSTOMER",
      status: "INACTIVE",
    },
    { onConflict: "id" }
  );
  if (guestErr) {
    console.warn("[WEBHOOK] Guest user upsert failed (may already exist):", guestErr.message);
  }

  const { data: pending } = await supabase
    .from("pending_offer_checkouts")
    .select("*")
    .eq("stripe_payment_intent_id", paymentIntentId)
    .maybeSingle();

  if (!pending) {
    const { data: existingPayment } = await supabase
      .from("payments")
      .select("id, status, stripe_charge_id")
      .eq("stripe_payment_intent_id", paymentIntentId)
      .maybeSingle();
    if (existingPayment?.status === "COMPLETED") {
      if (chargeId && !existingPayment.stripe_charge_id) {
        await supabase.from("payments").update({ stripe_charge_id: chargeId }).eq("id", existingPayment.id);
        console.log("[WEBHOOK-OFFER] Backfilled stripe_charge_id for PI", paymentIntentId);
      } else {
        console.log("[WEBHOOK-OFFER] Idempotent skip — offer already fulfilled for PI", paymentIntentId);
      }
      return;
    }
    console.error(
      "[WEBHOOK-OFFER] No pending_offer_checkouts record for PI",
      paymentIntentId,
      "- create-intent-from-offer may not have run or used different DB"
    );
    return;
  }
  console.log("[WEBHOOK-OFFER] Found pending record, offer_token:", pending.offer_token);

  const { data: offer } = await supabase
    .from("custom_checkout_offers")
    .select("*")
    .eq("token", pending.offer_token)
    .single();

  if (!offer || offer.used_at) {
    console.error("[WEBHOOK-OFFER] Offer not found or already used:", pending.offer_token);
    return;
  }
  console.log("[WEBHOOK-OFFER] Using offer, unit:", offer.unit_id, "checkIn:", offer.check_in_date);

  const { nanoid } = await import("nanoid");
  const { randomBytes } = await import("crypto");
  const bookingNumber = `BK${nanoid(8).toUpperCase()}`;
  // Parse dates as YYYY-MM-DD noon UTC to avoid timezone shift when displaying
  const checkIn = parseOfferDate((offer.check_in_date || "").toString().slice(0, 10));
  const checkOut = parseOfferDate((offer.check_out_date || "").toString().slice(0, 10));
  const nights = Math.ceil((checkOut.getTime() - checkIn.getTime()) / (1000 * 60 * 60 * 24));
  const customTotal = Number(offer.custom_total_eur) || 0;
  const cancellationToken = randomBytes(32).toString("hex");

  // Derive the split from what Stripe ACTUALLY took, never by recomputing against the clock:
  // create-intent-from-offer decided the amount moments earlier, and the day count rolls over at
  // 12:00 UTC, so a recomputation here could mark a deposit-only payment as paid in full.
  const { data: paySettings } = await supabase
    .from("payment_settings")
    .select("deposit_percentage, full_payment_threshold_days, balance_charge_days_before")
    .eq("is_active", true)
    .maybeSingle();
  const offerSettings = normalizeOfferPaymentSettings(paySettings);
  const amountPaidEur = (paymentIntent.amount_received || paymentIntent.amount || 0) / 100;
  const split = reconcileOfferSplit(customTotal, checkIn, amountPaidEur, offerSettings);
  console.log(
    `[WEBHOOK-OFFER] Split from Stripe: ${split.paymentType} — paid €${split.amountDueNow}, balance €${split.balanceAmount} of total €${customTotal}`
  );

  // A DEPOSIT booking must be chargeable off-session later, so keep the Stripe customer and the
  // card that was used. Without both, chargeScheduledPayments fails and auto-cancels the booking.
  const stripeCustomerId =
    typeof paymentIntent.customer === "string" ? paymentIntent.customer : paymentIntent.customer?.id ?? null;
  const stripePaymentMethodId =
    typeof paymentIntent.payment_method === "string" ? paymentIntent.payment_method : paymentIntent.payment_method?.id ?? null;
  if (!split.isFullPayment && (!stripeCustomerId || !stripePaymentMethodId)) {
    console.error(
      `[WEBHOOK-OFFER] DEPOSIT booking ${bookingNumber} is missing customer/payment method (customer=${stripeCustomerId}, pm=${stripePaymentMethodId}) — balance charge will fail`
    );
  }

  const { data: booking, error: bookErr } = await supabase
    .from("bookings")
    .insert({
      booking_number: bookingNumber,
      unit_id: offer.unit_id,
      user_id: null,
      check_in_date: checkIn.toISOString(),
      check_out_date: checkOut.toISOString(),
      nights,
      base_price: Math.round((customTotal / nights) * 100) / 100,
      total_nights: nights,
      subtotal: customTotal,
      cleaning_fee: 0,
      taxes: 0,
      discount_amount: 0,
      deposit_amount: split.depositAmount,
      balance_amount: split.balanceAmount,
      remaining_amount: split.balanceAmount,
      total_price: customTotal,
      guests: offer.guests,
      guest_name: pending.guest_name,
      guest_email: pending.guest_email,
      guest_phone: pending.guest_phone,
      payment_status: "PENDING",
      payment_type: split.paymentType,
      deposit_paid: false,
      balance_paid: false,
      status: "PENDING",
      scheduled_charge_date: split.scheduledChargeDate,
      balance_charge_attempt_count: 0,
      stripe_customer_id: stripeCustomerId,
      stripe_payment_method_id: stripePaymentMethodId,
      cancellation_token: cancellationToken,
    })
    .select()
    .single();

  if (bookErr || !booking) {
    console.error("[WEBHOOK] Failed to create booking from offer:", bookErr);
    throw new Error(`Booking insert failed: ${bookErr?.message || "unknown"}`);
  }
  console.log("[WEBHOOK] Offer booking created:", bookingNumber, booking.id);

  const { error: payErr } = await supabase.from("payments").insert({
    booking_id: booking.id,
    user_id: GUEST_USER_ID,
    amount: split.amountDueNow,
    currency: "EUR",
    payment_type: split.paymentType,
    stripe_payment_intent_id: paymentIntentId,
    stripe_charge_id: chargeId || null,
    stripe_customer_id: stripeCustomerId,
    status: "COMPLETED",
    processed_at: new Date().toISOString(),
    description: `${split.isFullPayment ? "Full payment" : "Deposit payment"} (custom offer) for ${bookingNumber}`,
  });
  if (payErr) {
    console.error("[WEBHOOK] Payments insert failed — run scripts/add-custom-checkout-offers.sql in Supabase:", payErr);
    throw new Error(`Payments insert failed: ${payErr.message}. Ensure guest user exists.`);
  }

  // DEPOSIT_PAID is what chargeScheduledPayments looks for; it then takes the balance
  // balanceChargeDaysBefore days before check-in and auto-cancels after two failed attempts.
  await supabase
    .from("bookings")
    .update({
      deposit_paid: true,
      balance_paid: split.isFullPayment,
      payment_status: split.isFullPayment ? "PAID_FULL" : "DEPOSIT_PAID",
      status: "CONFIRMED",
      total_paid: split.amountDueNow,
      remaining_amount: split.balanceAmount,
    })
    .eq("id", booking.id);

  await supabase
    .from("custom_checkout_offers")
    .update({ used_at: new Date().toISOString() })
    .eq("token", pending.offer_token);

  await supabase.from("pending_offer_checkouts").delete().eq("id", pending.id);

  const frontendUrl = process.env.FRONTEND_URL || "https://www.leonidionhouses.com";
  const { data: fullBooking } = await supabase
    .from("bookings")
    .select("*, unit:units(*, property:properties(*))")
    .eq("id", booking.id)
    .single();

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn("[WEBHOOK-OFFER] RESEND_API_KEY not set — emails will not be sent to", booking.guest_email);
  }
  if (apiKey && fullBooking) {
    const resend = new Resend(apiKey);
    const fromEmail = process.env.FROM_EMAIL || "info@leonidionhouses.com";
    const from = `${process.env.FROM_NAME || "LEONIDIONHOUSES"} <${fromEmail}>`;
    const unit = (fullBooking as any).unit;
    const property = unit?.property;
    const viewUrl = `${frontendUrl}/booking/${booking.id}?email=${encodeURIComponent(booking.guest_email || "")}`;
    const cancelUrl = cancellationToken ? `${frontendUrl}/cancel-booking?token=${encodeURIComponent(cancellationToken)}` : null;
    const checkInStr = checkIn.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    const checkOutStr = checkOut.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    const balanceLine = split.isFullPayment
      ? ""
      : `<li><strong>Paid now:</strong> €${split.amountDueNow.toFixed(2)}</li><li><strong>Remaining balance:</strong> €${split.balanceAmount.toFixed(2)}, charged automatically to the same card on ${new Date(split.scheduledChargeDate as string).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</li>`;

    const receiptRes = await resend.emails.send({
      from,
      to: booking.guest_email,
      replyTo: fromEmail,
      subject: "Payment Receipt - " + bookingNumber,
      html: `<h1>Payment Receipt</h1><p>Dear ${booking.guest_name},</p><p>Your payment of €${split.amountDueNow.toFixed(2)} has been processed. Booking ${bookingNumber} confirmed.</p><p><a href="${viewUrl}" style="background:#0677A1;color:white;padding:10px 20px;text-decoration:none;border-radius:5px;">View Booking</a></p><p>Best regards,<br/>LEONIDIONHOUSES</p>`,
    });
    if (receiptRes.error) console.error("[WEBHOOK-OFFER] Receipt email failed:", receiptRes.error);
    else console.log("[WEBHOOK-OFFER] Receipt email sent to", booking.guest_email);

    const confirmRes = await resend.emails.send({
      from,
      to: booking.guest_email,
      replyTo: fromEmail,
      subject: "Booking Confirmation",
      html: `<h1>Booking Confirmation</h1><p>Dear ${booking.guest_name},</p><p>Thank you for your booking.</p><ul><li><strong>Booking:</strong> ${bookingNumber}</li><li><strong>Room:</strong> ${property?.name || "N/A"}</li><li><strong>Arrival:</strong> ${checkInStr}</li><li><strong>Departure:</strong> ${checkOutStr}</li><li><strong>Total:</strong> €${customTotal.toFixed(2)}</li>${balanceLine}</ul><p><a href="${viewUrl}" style="background:#0677A1;color:white;padding:10px 20px;text-decoration:none;border-radius:5px;">View Booking</a></p>${cancelUrl ? `<p>Need to cancel? <a href="${cancelUrl}" style="color:#0677A1;">Cancel your booking</a></p>` : ""}<p>Best regards,<br/>LEONIDIONHOUSES</p>`,
    });
    if (confirmRes.error) console.error("[WEBHOOK-OFFER] Confirmation email failed:", confirmRes.error);
    else console.log("[WEBHOOK-OFFER] Confirmation email sent to", booking.guest_email);
  }

  console.log("[WEBHOOK-OFFER] DONE — booking", bookingNumber, "created, status CONFIRMED");
}

/**
 * Repair a DEPOSIT booking whose payment was completed by the client-side confirm-status fallback
 * before this webhook arrived. chargeScheduledPayments needs BOTH the Stripe customer and the
 * saved card; if either is missing it fails twice and cancels the booking. Idempotent: it only
 * writes fields that are actually missing, and never touches a booking that is already complete.
 */
async function backfillDepositCard(
  supabase: ReturnType<typeof createClient>,
  payment: any,
  paymentIntentId: string,
  pi: Stripe.PaymentIntent
) {
  if (payment.payment_type !== "DEPOSIT") return;

  const { data: booking } = await supabase
    .from("bookings")
    .select("id, booking_number, stripe_customer_id, stripe_payment_method_id, payment_status, status")
    .eq("id", payment.booking_id)
    .maybeSingle();
  if (!booking) return;
  if (depositBookingCanBeCharged(booking as any)) return;

  const patch: Record<string, any> = {};
  if (!booking.stripe_payment_method_id) {
    const pm = paymentMethodIdFrom(pi);
    if (pm) patch.stripe_payment_method_id = pm;
  }
  if (!booking.stripe_customer_id) {
    const cust = customerIdFrom(pi);
    if (cust) patch.stripe_customer_id = cust;
  }
  if (Object.keys(patch).length === 0) {
    console.error(
      `[WEBHOOK-BACKFILL] Booking ${booking.booking_number} still has no card on PI ${paymentIntentId} — the balance charge cannot run`
    );
    return;
  }

  const { error } = await supabase.from("bookings").update(patch).eq("id", booking.id);
  if (error) console.error("[WEBHOOK-BACKFILL] Failed:", error.message);
  else console.log(`[WEBHOOK-BACKFILL] Restored ${Object.keys(patch).join(", ")} on ${booking.booking_number}`);
}

async function processSuccessfulPayment(
  supabase: ReturnType<typeof createClient>,
  stripe: Stripe,
  paymentIntentId: string,
  chargeId?: string
) {
  const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
  if (pi.metadata?.type === "custom_offer" || pi.metadata?.offerToken) {
    await processOfferPayment(supabase, pi, paymentIntentId, chargeId);
    return;
  }

  const { data: payment } = await supabase
    .from("payments")
    .select("*")
    .eq("stripe_payment_intent_id", paymentIntentId)
    .single();

  if (!payment) {
    console.warn("[WEBHOOK] No payment record for PI", paymentIntentId);
    return;
  }

  if (payment.status === "COMPLETED") {
    // Already handled — normally by the client-side confirm-status fallback, which also sent the
    // emails, so do not process (or re-send) anything here. Only repair a deposit booking that
    // was left without the card it needs for the scheduled balance charge; without this backfill
    // such a booking is auto-cancelled three weeks later even though the guest paid.
    await backfillDepositCard(supabase, payment, paymentIntentId, pi);
    return;
  }

  await supabase
    .from("payments")
    .update({
      status: "COMPLETED",
      processed_at: new Date().toISOString(),
      stripe_charge_id: chargeId || null,
    })
    .eq("id", payment.id);

  const { data: booking } = await supabase
    .from("bookings")
    .select("*, unit:units(*, property:properties(*))")
    .eq("id", payment.booking_id)
    .single();

  if (!booking) return;

  const { data: completedPayments } = await supabase
    .from("payments")
    .select("*")
    .eq("booking_id", booking.id)
    .eq("status", "COMPLETED");

  const totalPaid = completedPayments?.reduce((s: number, p: any) => s + Number(p.amount), 0) || 0;
  const totalPrice = Number(booking.total_price) || 0;

  const { data: paySettings } = await supabase
    .from("payment_settings")
    .select("balance_charge_days_before")
    .eq("is_active", true)
    .maybeSingle();

  // Same builder the client-side confirm-status fallback uses, so the two can never write a
  // different booking state for the same payment.
  const update = buildBookingUpdateAfterPayment({
    paymentType: payment.payment_type,
    totalPaid,
    totalPrice,
    checkInDate: booking.check_in_date,
    balanceChargeDaysBefore: Number(paySettings?.balance_charge_days_before) || 21,
    stripePaymentMethodId: paymentMethodIdFrom(pi),
    stripeCustomerId: customerIdFrom(pi),
  });

  await supabase.from("bookings").update(update).eq("id", booking.id);

  if (payment.payment_type === "DEPOSIT" && !depositBookingCanBeCharged(update)) {
    console.error(
      `[WEBHOOK] Booking ${booking.booking_number} is DEPOSIT_PAID without customer/payment method — the balance charge will fail and auto-cancel it`
    );
  }

  // Send emails via Resend
  const frontendUrl = process.env.FRONTEND_URL || "https://www.leonidionhouses.com";
  const unit = booking.unit as any;
  const property = unit?.property;
  const bookingForEmail = {
    guestName: booking.guest_name,
    bookingNumber: booking.booking_number,
    checkInDate: booking.check_in_date,
    checkOutDate: booking.check_out_date,
    nights: booking.nights,
    guests: booking.guests,
    totalPrice: Number(booking.total_price),
    unit: { name: unit?.name || "N/A", property: { name: property?.name || "N/A" } },
  };

  const apiKey = process.env.RESEND_API_KEY;
  if (apiKey) {
    const resend = new Resend(apiKey);
    const fromEmail = process.env.FROM_EMAIL || "info@leonidionhouses.com";
    const from = `${process.env.FROM_NAME || "LEONIDIONHOUSES"} <${fromEmail}>`;
    const isGuest = !booking.user_id || booking.user_id === GUEST_USER_ID;
    const viewBookingUrl = isGuest
      ? `${frontendUrl}/booking/${booking.id}?email=${encodeURIComponent(booking.guest_email || "")}`
      : `${frontendUrl}/dashboard`;

    await resend.emails.send({
      from,
      to: booking.guest_email,
      replyTo: fromEmail,
      subject: `Payment Receipt - ${booking.booking_number}`,
      html: `
        <h1>Payment Receipt</h1>
        <p>Dear ${bookingForEmail.guestName},</p>
        <p>Your payment has been successfully processed.</p>
        <ul>
          <li><strong>Booking:</strong> ${bookingForEmail.bookingNumber}</li>
          <li><strong>Amount:</strong> €${payment.amount?.toFixed(2)}</li>
        </ul>
        <a href="${viewBookingUrl}" style="background:#0677A1;color:white;padding:10px 20px;text-decoration:none;border-radius:5px;">View Booking</a>
        <p>Best regards,<br/>LEONIDIONHOUSES</p>
      `,
    });

    if (update.status === "CONFIRMED") {
      const cancelLink = booking.cancellation_token
        ? `${frontendUrl}/cancel-booking?token=${booking.cancellation_token}`
        : null;
      const cancelSection = cancelLink
        ? `
          <p>If you wish to cancel your booking, you can do so by clicking the link below:</p>
          <p><a href="${cancelLink}" style="background:#dc2626;color:white;padding:10px 20px;text-decoration:none;border-radius:5px;">Cancel Booking</a></p>
          <p><strong>Important:</strong> Before cancelling, you will see the terms and be asked to confirm. This link is personal and applies only to this specific booking.</p>
        `
        : "";

      await resend.emails.send({
        from,
        to: booking.guest_email,
        replyTo: fromEmail,
        subject: "Booking Confirmation",
        html: `
          <h1>Booking Confirmation</h1>
          <p>Dear ${bookingForEmail.guestName},</p>
          <p>Thank you for your booking.</p>
          <ul>
            <li><strong>Booking:</strong> ${bookingForEmail.bookingNumber}</li>
            <li><strong>Room:</strong> ${bookingForEmail.unit?.property?.name}</li>
            <li><strong>Arrival:</strong> ${new Date(bookingForEmail.checkInDate).toLocaleDateString("en-GB")}</li>
            <li><strong>Departure:</strong> ${new Date(bookingForEmail.checkOutDate).toLocaleDateString("en-GB")}</li>
            <li><strong>Total:</strong> €${bookingForEmail.totalPrice?.toFixed(2)}</li>
          </ul>
          ${cancelSection}
          <p><a href="${viewBookingUrl}" style="background:#0677A1;color:white;padding:10px 20px;text-decoration:none;border-radius:5px;">View Booking</a></p>
          <p>Best regards,<br/>LEONIDIONHOUSES</p>
        `,
      });
    }
  }
}
