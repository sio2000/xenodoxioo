import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { Resend } from "resend";
import {
  buildBookingUpdateAfterPayment,
  depositBookingCanBeCharged,
  paymentMethodIdFrom,
  customerIdFrom,
} from "../../server/lib/booking-payment-update";

export const handler = async (event: any) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "Method not allowed" }) };
  }

  const path = event.path || event.rawPath || "";
  const match = path.match(/\/api\/payments\/confirm-status\/([^/]+)/);
  const bookingId = match?.[1];

  if (!bookingId) {
    return {
      statusCode: 400,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ success: false, error: "bookingId is required" }),
    };
  }

  const supabase = createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {});

  try {
    const { data: payment, error: paymentError } = await supabase
      .from("payments")
      .select("*")
      .eq("booking_id", bookingId)
      .order("created_at", { ascending: false })
      .limit(1)
      .single();

    if (paymentError || !payment) {
      return {
        statusCode: 404,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ success: false, error: "No payment found" }),
      };
    }

    if (payment.status === "COMPLETED") {
      const { data: booking } = await supabase.from("bookings").select("id, status, payment_status").eq("id", bookingId).single();
      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ success: true, data: { alreadyConfirmed: true, booking } }),
      };
    }

    if (!payment.stripe_payment_intent_id) {
      return {
        statusCode: 400,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ success: false, error: "No Stripe payment intent" }),
      };
    }

    const pi = await stripe.paymentIntents.retrieve(payment.stripe_payment_intent_id);

    if (pi.status === "succeeded") {
      const chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id;
      await supabase.from("payments").update({
        status: "COMPLETED",
        processed_at: new Date().toISOString(),
        stripe_charge_id: chargeId,
      }).eq("id", payment.id);

      const payType = payment.payment_type || "FULL";

      // This fallback runs the moment Stripe resolves in the browser and usually beats the
      // webhook. Whichever path lands first marks the payment COMPLETED and the other one skips,
      // so this MUST write everything the webhook would — above all the card, without which the
      // scheduled balance charge fails and auto-cancels a booking the guest already paid for.
      const { data: bookingRow } = await supabase
        .from("bookings")
        .select("total_price, check_in_date")
        .eq("id", bookingId)
        .single();

      const { data: completedPayments } = await supabase
        .from("payments")
        .select("amount")
        .eq("booking_id", bookingId)
        .eq("status", "COMPLETED");
      const totalPaid = completedPayments?.reduce((s: number, p: any) => s + Number(p.amount), 0) || Number(payment.amount);

      const { data: paySettings } = await supabase
        .from("payment_settings")
        .select("balance_charge_days_before")
        .eq("is_active", true)
        .maybeSingle();

      const directUpdate = buildBookingUpdateAfterPayment({
        paymentType: payType,
        totalPaid,
        totalPrice: Number(bookingRow?.total_price) || 0,
        checkInDate: bookingRow?.check_in_date ?? new Date().toISOString(),
        balanceChargeDaysBefore: Number(paySettings?.balance_charge_days_before) || 21,
        stripePaymentMethodId: paymentMethodIdFrom(pi),
        stripeCustomerId: customerIdFrom(pi),
      });

      await supabase.from("bookings").update(directUpdate).eq("id", bookingId);

      if (payType === "DEPOSIT" && !depositBookingCanBeCharged(directUpdate)) {
        console.error(
          `[confirm-payment-status] Booking ${bookingId} is DEPOSIT_PAID without customer/payment method (customer=${directUpdate.stripe_customer_id}, pm=${directUpdate.stripe_payment_method_id}) — the balance charge will fail and auto-cancel it`
        );
      }

      // Send confirmation emails (frontend polling path - webhook may not fire)
      const apiKey = process.env.RESEND_API_KEY;
      if (apiKey) {
        const { data: fullBooking } = await supabase
          .from("bookings")
          .select("*, unit:units(*, property:properties(*))")
          .eq("id", bookingId)
          .single();

        if (fullBooking) {
          const resend = new Resend(apiKey);
          const fromEmail = process.env.FROM_EMAIL || "info@leonidionhouses.com";
          const from = `${process.env.FROM_NAME || "LEONIDIONHOUSES"} <${fromEmail}>`;
          const frontendUrl = process.env.FRONTEND_URL || "https://www.leonidionhouses.com";
          const unit = fullBooking.unit as any;
          const property = unit?.property;
          const GUEST_USER_ID = "00000000-0000-0000-0000-000000000001";
          const isGuest = !fullBooking.user_id || fullBooking.user_id === GUEST_USER_ID;
          const viewBookingUrl = isGuest
            ? `${frontendUrl}/booking/${fullBooking.id}?email=${encodeURIComponent(fullBooking.guest_email || "")}`
            : `${frontendUrl}/dashboard`;

          try {
            await resend.emails.send({
              from,
              to: fullBooking.guest_email,
              replyTo: fromEmail,
              subject: `Payment Receipt - ${fullBooking.booking_number}`,
              html: `
                <h1>Payment Receipt</h1>
                <p>Dear ${fullBooking.guest_name},</p>
                <p>Your payment has been successfully processed.</p>
                <ul>
                  <li><strong>Booking:</strong> ${fullBooking.booking_number}</li>
                  <li><strong>Amount:</strong> €${Number(payment.amount).toFixed(2)}</li>
                </ul>
                <a href="${viewBookingUrl}" style="background:#0677A1;color:white;padding:10px 20px;text-decoration:none;border-radius:5px;">View Booking</a>
                <p>Best regards,<br/>LEONIDIONHOUSES</p>
              `,
            });

            const cancelLink = fullBooking.cancellation_token
              ? `${frontendUrl}/cancel-booking?token=${fullBooking.cancellation_token}`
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
              to: fullBooking.guest_email,
              replyTo: fromEmail,
              subject: "Booking Confirmation",
              html: `
                <h1>Booking Confirmation</h1>
                <p>Dear ${fullBooking.guest_name},</p>
                <p>Thank you for your booking.</p>
                <ul>
                  <li><strong>Booking:</strong> ${fullBooking.booking_number}</li>
                  <li><strong>Room:</strong> ${property?.name || unit?.name || "N/A"}</li>
                  <li><strong>Arrival:</strong> ${new Date(fullBooking.check_in_date).toLocaleDateString("en-GB")}</li>
                  <li><strong>Departure:</strong> ${new Date(fullBooking.check_out_date).toLocaleDateString("en-GB")}</li>
                  <li><strong>Total:</strong> €${Number(fullBooking.total_price).toFixed(2)}</li>
                </ul>
                ${cancelSection}
                <p><a href="${viewBookingUrl}" style="background:#0677A1;color:white;padding:10px 20px;text-decoration:none;border-radius:5px;">View Booking</a></p>
                <p>Best regards,<br/>LEONIDIONHOUSES</p>
              `,
            });
          } catch (emailErr: any) {
            console.error("[confirm-payment-status] Email send failed:", emailErr);
          }
        }
      }

      const { data: updatedBooking } = await supabase
        .from("bookings")
        .select("id, status, payment_status, booking_number")
        .eq("id", bookingId)
        .single();

      return {
        statusCode: 200,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ success: true, data: { confirmed: true, booking: updatedBooking } }),
      };
    }

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        success: true,
        data: { confirmed: false, status: pi.status, message: `Payment status: ${pi.status}` },
      }),
    };
  } catch (err: any) {
    console.error("[confirm-payment-status] Error:", err);
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ success: false, error: err.message }),
    };
  }
};
