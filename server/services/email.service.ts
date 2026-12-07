import { Resend } from "resend";
import { supabase } from "../lib/db";

/** Map legacy FROM_EMAIL @leonidion-houses.com → verified @leonidionhouses.com (Resend). */
function resolveFromEmail(): string {
  const raw = (process.env.FROM_EMAIL || "info@leonidionhouses.com").trim();
  if (/@leonidion-houses\.com$/i.test(raw)) {
    return raw.replace(/@leonidion-houses\.com$/i, "@leonidionhouses.com");
  }
  return raw;
}

const FROM_EMAIL = resolveFromEmail();
const FROM_NAME = process.env.FROM_NAME || "LEONIDIONHOUSES";

function getFrontendUrl(): string {
  return process.env.FRONTEND_URL || "https://www.leonidionhouses.com";
}

interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  type:
    | "WELCOME"
    | "BOOKING_CONFIRMATION"
    | "PAYMENT_RECEIPT"
    | "PAYMENT_REMINDER"
    | "CANCELLATION_CONFIRMATION"
    | "PASSWORD_RESET"
    | "ARRIVAL_REMINDER"
    | "REVIEW_REQUEST"
    | "ADMIN_ALERT"
    | "INQUIRY_NEW"
    | "INQUIRY_REPLY"
    | "BOOKING_CANCELLED_UNPAID_BALANCE";
  userId?: string;
  bookingId?: string;
  /** Defaults to FROM_EMAIL; enquiry alerts use the guest's address so the owner can just hit Reply. */
  replyTo?: string;
}

/**
 * Send email via Resend and log to database
 */
async function sendEmail(options: EmailOptions) {
  try {
    const { to, subject, html, type, userId, bookingId, replyTo } = options;

    // Log email in database first
    const { data: emailLog } = await supabase
      .from("email_logs")
      .insert({
        to_email: to,
        subject,
        type,
        user_id: userId,
        booking_id: bookingId,
        status: "PENDING",
      })
      .select()
      .single();

    // Send via Resend if API key is configured
    const apiKey = process.env.RESEND_API_KEY;
    if (apiKey) {
      const resend = new Resend(apiKey);
      const from = `${FROM_NAME} <${FROM_EMAIL}>`;
      const { data, error } = await resend.emails.send({
        from,
        to: [to],
        replyTo: replyTo || FROM_EMAIL,
        subject,
        html,
      });

      if (error) {
        console.error("[EMAIL] Resend error:", error);

        if (emailLog) {
          await supabase
            .from("email_logs")
            .update({ status: "FAILED",
              sent_at: new Date().toISOString() })
            .eq("id", emailLog.id);
        }
        throw error;
      }

      console.log("[EMAIL] Sent via Resend:", type, "to", to);
    } else {
      console.log("[EMAIL] RESEND_API_KEY not set — would send to:", to, "Subject:", subject);
    }

    // Mark as sent
    if (emailLog) {
      await supabase
        .from("email_logs")
        .update({ status: "SENT", sent_at: new Date().toISOString() })
        .eq("id", emailLog.id);
    }

    return emailLog;
  } catch (error: any) {
    console.error("Error sending email:", error);
    throw error;
  }
}

/**
 * Welcome email
 */
export async function sendWelcomeEmail(
  email: string,
  firstName: string,
  userId?: string,
) {
  const html = `
    <h1>Welcome to LEONIDIONHOUSES!</h1>
    <p>Dear ${firstName},</p>
    <p>Thank you for joining us. We're excited to have you on board.</p>
    <p>You can now browse our beautiful accommodations and make your first booking.</p>
    <a href="${getFrontendUrl()}/properties" style="background-color: #0677A1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Browse Rooms</a>
    <p>Best regards,<br/>The LEONIDIONHOUSES Team</p>
  `;

  return sendEmail({
    to: email,
    subject: "Welcome to LEONIDIONHOUSES",
    html,
    type: "WELCOME",
    userId,
  });
}

const GUEST_USER_ID = "00000000-0000-0000-0000-000000000001";

/**
 * Προειδοποίηση: αυτόματη χρέωση υπολοίπου (75%) ~21 ημέρες πριν το check-in.
 * (Ο scheduler μπορεί να το καλεί προαιρετικά πριν την 1η προσπάθεια χρέωσης.)
 */
export async function sendBalanceDueReminderEmail(
  guestEmail: string,
  payload: {
    bookingId: string;
    bookingNumber: string;
    guestName: string;
    remainingEur: number;
    scheduledChargeDateIso: string;
    checkInDateIso: string;
    propertyName?: string;
    unitName?: string;
  },
  userId?: string | null,
) {
  const viewUrl = `${getFrontendUrl()}/booking/${payload.bookingId}?email=${encodeURIComponent(guestEmail)}`;
  const due = formatDateSafe(payload.scheduledChargeDateIso);
  const checkIn = formatDateSafe(payload.checkInDateIso);

  const html = `
    <h1>Reminder: balance payment</h1>
    <p>Dear ${payload.guestName},</p>
    <p>This is a reminder that the <strong>remaining balance (75%)</strong> for your stay will be charged automatically to the card you used for the deposit on or shortly after <strong>${due}</strong> (according to our policy, about 21 days before check-in).</p>
    <h2>Details</h2>
    <ul>
      <li><strong>Booking number:</strong> ${payload.bookingNumber}</li>
      <li><strong>Property:</strong> ${payload.propertyName || "N/A"}</li>
      <li><strong>Unit:</strong> ${payload.unitName || "N/A"}</li>
      <li><strong>Check-in:</strong> ${checkIn}</li>
      <li><strong>Amount to charge:</strong> €${payload.remainingEur.toFixed(2)}</li>
    </ul>
    <p>If your card has expired or you need to use another card, please contact us before the charge date.</p>
    <p><a href="${viewUrl}" style="background-color: #0677A1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">View booking</a></p>
    <p>Best regards,<br/>The LEONIDIONHOUSES Team</p>
  `;

  return sendEmail({
    to: guestEmail,
    subject: `Reminder — balance €${payload.remainingEur.toFixed(2)} (due ${due}) — ${payload.bookingNumber}`,
    html,
    type: "PAYMENT_REMINDER",
    userId: userId ?? undefined,
    bookingId: payload.bookingId,
  });
}

function getViewBookingUrl(booking: any, userId?: string | null, guestEmail?: string): string {
  const base = getFrontendUrl();
  const isGuest = !userId || userId === GUEST_USER_ID;
  if (isGuest && guestEmail && booking?.id) {
    return `${base}/booking/${booking.id}?email=${encodeURIComponent(guestEmail)}`;
  }
  return `${base}/dashboard`;
}

function formatDateSafe(dateVal: string | Date): string {
  if (!dateVal) return "N/A";
  const s = typeof dateVal === "string" ? dateVal.trim() : "";
  const isoPrefix = typeof dateVal === "string" && /^\d{4}-\d{2}-\d{2}/.test(s);
  if (isoPrefix) {
    const [y, m, day] = s.slice(0, 10).split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1, day, 12, 0, 0));
    return d.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  const d = new Date(dateVal as Date);
  return isNaN(d.getTime())
    ? String(dateVal)
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/**
 * Booking confirmation email
 */
export async function sendBookingConfirmationEmail(
  email: string,
  booking: any,
  userId?: string,
) {
  const viewUrl = getViewBookingUrl(booking, userId, email);
  const cancelUrl = booking.cancellationToken
    ? `${getFrontendUrl()}/cancel-booking?token=${encodeURIComponent(booking.cancellationToken)}`
    : null;
  const html = `
    <h1>Booking Confirmation</h1>
    <p>Dear ${booking.guestName},</p>
    <p>Thank you for booking with LEONIDIONHOUSES!</p>
    <h2>Booking Details</h2>
    <ul>
      <li><strong>Booking Number:</strong> ${booking.bookingNumber}</li>
      <li><strong>Room:</strong> ${booking.unit?.property?.name || 'N/A'}</li>
      <li><strong>Unit:</strong> ${booking.unit?.name || 'N/A'}</li>
      <li><strong>Check-in:</strong> ${formatDateSafe(booking.checkInDate)}</li>
      <li><strong>Check-out:</strong> ${formatDateSafe(booking.checkOutDate)}</li>
      <li><strong>Nights:</strong> ${booking.nights}</li>
      <li><strong>Guests:</strong> ${booking.guests}</li>
    </ul>
    <h2>Total Amount: €${booking.totalPrice?.toFixed(2) || '0.00'}</h2>
    <p><strong>Deposit (25%):</strong> €${((booking.totalPrice || 0) * 0.25).toFixed(2)} (Due immediately)</p>
    <p><strong>Balance (75%):</strong> €${((booking.totalPrice || 0) * 0.75).toFixed(2)} (Due 21 days before arrival)</p>
    <p><a href="${viewUrl}" style="background-color: #0677A1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">View Booking</a></p>
    ${cancelUrl ? `<p>Need to cancel? <a href="${cancelUrl}" style="color: #0677A1;">Cancel your booking</a></p>` : ""}
    <p>Best regards,<br/>The LEONIDIONHOUSES Team</p>
  `;

  return sendEmail({
    to: email,
    subject: `Booking Confirmation - ${booking.bookingNumber}`,
    html,
    type: "BOOKING_CONFIRMATION",
    userId,
    bookingId: booking.id,
  });
}

/**
 * Payment receipt email
 */
export async function sendPaymentReceiptEmail(
  email: string,
  booking: any,
  payment: any,
  userId?: string,
) {
  const viewUrl = getViewBookingUrl(booking, userId, email);
  const paymentTypeText =
    payment.paymentType === "DEPOSIT"
      ? "Deposit (25%)"
      : payment.paymentType === "BALANCE"
        ? "Balance (75%)"
        : "Full Payment";

  const html = `
    <h1>Payment Receipt</h1>
    <p>Dear ${booking.guestName},</p>
    <p>Your payment has been successfully processed.</p>
    <h2>Payment Details</h2>
    <ul>
      <li><strong>Booking Number:</strong> ${booking.bookingNumber}</li>
      <li><strong>Payment Type:</strong> ${paymentTypeText}</li>
      <li><strong>Amount:</strong> €${payment.amount?.toFixed(2) || '0.00'}</li>
      <li><strong>Date:</strong> ${new Date(payment.createdAt || Date.now()).toLocaleDateString()}</li>
      <li><strong>Transaction ID:</strong> ${payment.stripeChargeId || "N/A"}</li>
    </ul>
    <p>Thank you for your payment!</p>
    <a href="${viewUrl}" style="background-color: #0677A1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">View Booking</a>
    <p>Best regards,<br/>The LEONIDIONHOUSES Team</p>
  `;

  return sendEmail({
    to: email,
    subject: `Payment Receipt - ${booking.bookingNumber}`,
    html,
    type: "PAYMENT_RECEIPT",
    userId,
    bookingId: booking.id,
  });
}

/**
 * Password reset email
 */
export async function sendPasswordResetEmail(
  email: string,
  resetToken: string,
  userId?: string,
) {
  const resetLink = `${getFrontendUrl()}/reset-password?token=${resetToken}`;

  const html = `
    <h1>Password Reset Request</h1>
    <p>You requested to reset your password. Click the link below to proceed:</p>
    <a href="${resetLink}" style="background-color: #0677A1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Reset Password</a>
    <p>This link will expire in 1 hour.</p>
    <p>If you didn't request a password reset, please ignore this email.</p>
    <p>Best regards,<br/>The LEONIDIONHOUSES Team</p>
  `;

  return sendEmail({
    to: email,
    subject: "Password Reset - LEONIDIONHOUSES",
    html,
    type: "PASSWORD_RESET",
    userId,
  });
}

/**
 * Arrival reminder email
 */
export async function sendArrivalReminderEmail(
  email: string,
  booking: any,
  userId?: string,
) {
  const viewUrl = getViewBookingUrl(booking, userId, email);
  const checkInDate = new Date(booking.checkInDate).toLocaleDateString();

  const html = `
    <h1>Arrival Reminder</h1>
    <p>Dear ${booking.guestName},</p>
    <p>This is a friendly reminder that your check-in is tomorrow at the ${booking.unit?.property?.name || 'N/A'}!</p>
    <h2>Check-in Details</h2>
    <ul>
      <li><strong>Room:</strong> ${booking.unit?.property?.name || 'N/A'}</li>
      <li><strong>Address:</strong> ${booking.unit?.property?.location || 'N/A'}, ${booking.unit?.property?.city || 'N/A'}</li>
      <li><strong>Check-in Date:</strong> ${checkInDate}</li>
      <li><strong>Check-in Time:</strong> 3:00 PM (or by arrangement)</li>
    </ul>
    <p>Please ensure you have the necessary documents and contact information saved.</p>
    <a href="${viewUrl}" style="background-color: #0677A1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">View Booking Details</a>
    <p>If you have any questions, please don't hesitate to contact us.</p>
    <p>Best regards,<br/>The LEONIDIONHOUSES Team</p>
  `;

  return sendEmail({
    to: email,
    subject: `Arrival Reminder - ${booking.bookingNumber}`,
    html,
    type: "ARRIVAL_REMINDER",
    userId,
    bookingId: booking.id,
  });
}

/**
 * Booking auto-cancelled after two failed scheduled balance charge attempts (≈21 and ≈19 days before check-in).
 */
export async function sendBookingCancelledUnpaidBalanceEmail(bookingId: string) {
  const { data: booking } = await supabase
    .from("bookings")
    .select("*, unit:units(*, property:properties(*))")
    .eq("id", bookingId)
    .single();

  if (!booking) {
    console.error("[EMAIL] sendBookingCancelledUnpaidBalanceEmail: booking not found", bookingId);
    return;
  }

  const guestEmail = booking.guest_email;
  if (!guestEmail) return;

  const unit = booking.unit as any;
  const property = unit?.property;
  const guestName = booking.guest_name || "Guest";
  const bookingNumber = booking.booking_number || bookingId;
  const viewUrl = getViewBookingUrl(booking, booking.user_id, guestEmail);

  const html = `
    <h1>Booking cancelled — balance not received</h1>
    <p>Dear ${guestName},</p>
    <p>We attempted to charge the remaining balance for your stay twice (first when due before arrival, then on the retry date). Both attempts were unsuccessful.</p>
    <p>As a result, your booking is now <strong>cancelled</strong> and the dates have been released for other guests.</p>
    <h2>Booking details</h2>
    <ul>
      <li><strong>Booking number:</strong> ${bookingNumber}</li>
      <li><strong>Property:</strong> ${property?.name || "N/A"}</li>
      <li><strong>Unit:</strong> ${unit?.name || "N/A"}</li>
      <li><strong>Check-in:</strong> ${formatDateSafe(booking.check_in_date)}</li>
      <li><strong>Check-out:</strong> ${formatDateSafe(booking.check_out_date)}</li>
    </ul>
    <p>If you still wish to stay with us, please place a new booking and complete payment with a valid card.</p>
    <p>If you believe this message was sent in error, reply to this email or contact us and we will help.</p>
    <p><a href="${getFrontendUrl()}/properties" style="background-color: #0677A1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Browse availability</a></p>
    <p><a href="${viewUrl}" style="color: #0677A1;">Previous booking summary (reference only)</a></p>
    <p>Best regards,<br/>The LEONIDIONHOUSES Team</p>
  `;

  return sendEmail({
    to: guestEmail,
    subject: `Booking cancelled — ${bookingNumber} — balance unpaid`,
    html,
    type: "BOOKING_CANCELLED_UNPAID_BALANCE",
    userId: booking.user_id || undefined,
    bookingId: booking.id,
  });
}

/**
 * Cancellation confirmation email
 */
export async function sendCancellationConfirmationEmail(
  email: string,
  booking: any,
  refundAmount: number,
  userId?: string,
) {
  const html = `
    <h1>Booking Cancelled</h1>
    <p>Dear ${booking.guestName},</p>
    <p>Your booking has been successfully cancelled.</p>
    <h2>Cancellation Details</h2>
    <ul>
      <li><strong>Booking Number:</strong> ${booking.bookingNumber}</li>
      <li><strong>Room:</strong> ${booking.unit?.property?.name || 'N/A'}</li>
      <li><strong>Original Check-in:</strong> ${new Date(booking.checkInDate).toLocaleDateString()}</li>
      <li><strong>Refund Amount:</strong> €${refundAmount.toFixed(2)}</li>
    </ul>
    <p>The refund will be processed back to your original payment method within 5-7 business days.</p>
    <p>We hope to see you again in the future!</p>
    <p>Best regards,<br/>The LEONIDIONHOUSES Team</p>
  `;

  return sendEmail({
    to: email,
    subject: `Booking Cancelled - ${booking.bookingNumber}`,
    html,
    type: "CANCELLATION_CONFIRMATION",
    userId,
    bookingId: booking.id,
  });
}

/**
 * Review request email
 */
export async function sendReviewRequestEmail(
  email: string,
  booking: any,
  userId?: string,
) {
  const reviewLink = `${getFrontendUrl()}/dashboard/bookings/${booking.id}/review`;

  const html = `
    <h1>Share Your Experience</h1>
    <p>Dear ${booking.guestName},</p>
    <p>Thank you for staying at ${booking.unit?.property?.name || 'N/A'}! We'd love to hear about your experience.</p>
    <p>Your review helps other guests make informed decisions and helps us improve our properties.</p>
    <a href="${reviewLink}" style="background-color: #0677A1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Write a Review</a>
    <p>Best regards,<br/>The LEONIDIONHOUSES Team</p>
  `;

  return sendEmail({
    to: email,
    subject: `Review Request - ${booking.unit?.property?.name || 'N/A'}`,
    html,
    type: "REVIEW_REQUEST",
    userId,
    bookingId: booking.id,
  });
}

/**
 * New inquiry notification to admin
 */
export async function sendInquiryNotificationEmail(
  adminEmail: string,
  inquiry: {
    guest_name: string;
    guest_email: string;
    guest_phone?: string | null;
    checkin_date: string;
    checkout_date: string;
    guests: number;
    message?: string | null;
  },
  propertyName: string,
) {
  const dashboardUrl = `${getFrontendUrl()}/admin#admin-section-inquiries`;
  const esc = (v: unknown) => escapeHtmlText(String(v ?? ""));
  const fmt = (d: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ""));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : esc(d);
  };
  const phone = (inquiry.guest_phone || "").trim();
  const telDigits = phone.replace(/[^\d+]/g, "");

  const html = `
    <h1 style="margin:0 0 8px">Νέο αίτημα διαθεσιμότητας</h1>
    <p style="margin:0 0 16px">Για το <strong>${esc(propertyName)}</strong></p>
    <table cellpadding="6" style="border-collapse:collapse;font-size:15px">
      <tr><td><strong>Όνομα</strong></td><td>${esc(inquiry.guest_name)}</td></tr>
      <tr><td><strong>Email</strong></td><td><a href="mailto:${esc(inquiry.guest_email)}">${esc(inquiry.guest_email)}</a></td></tr>
      ${phone ? `<tr><td><strong>Τηλέφωνο</strong></td><td><a href="tel:${esc(telDigits)}">${esc(phone)}</a></td></tr>` : ""}
      <tr><td><strong>Άφιξη</strong></td><td>${fmt(inquiry.checkin_date)}</td></tr>
      <tr><td><strong>Αναχώρηση</strong></td><td>${fmt(inquiry.checkout_date)}</td></tr>
      <tr><td><strong>Άτομα</strong></td><td>${esc(inquiry.guests)}</td></tr>
    </table>
    ${inquiry.message ? `<h3 style="margin:20px 0 6px">Μήνυμα</h3><div style="background:#f5f5f5;padding:12px;border-radius:6px;white-space:pre-wrap">${esc(inquiry.message)}</div>` : ""}
    <p style="margin:20px 0">Απαντήστε σε αυτό το email για να γράψετε απευθείας στον επισκέπτη${phone ? " ή καλέστε τον" : ""}.</p>
    <a href="${dashboardUrl}" style="background-color: #0677A1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">Άνοιγμα στο admin</a>
    <p>LEONIDIONHOUSES</p>
  `;

  const subject = `Νέο αίτημα: ${inquiry.guest_name} - ${propertyName}`;

  const primary = await sendEmail({
    to: adminEmail,
    subject,
    html,
    type: "INQUIRY_NEW",
    replyTo: inquiry.guest_email,
  });

  // Also notify the owner mailboxes (Yahoo). Env override: ENQUIRY_NOTIFY_EMAILS="a@x.com,b@y.com".
  // Defaults match the inbound-email forwarder recipients.
  const extraRecipients = (
    process.env.ENQUIRY_NOTIFY_EMAILS
      ? process.env.ENQUIRY_NOTIFY_EMAILS.split(",").map((s) => s.trim()).filter(Boolean)
      : ["ggmericas@yahoo.com", "leonidionhouses@yahoo.com"]
  ).filter((e) => e.toLowerCase() !== adminEmail.toLowerCase());

  for (const to of extraRecipients) {
    try {
      await sendEmail({ to, subject, html, type: "INQUIRY_NEW", replyTo: inquiry.guest_email });
    } catch (err) {
      console.error("[INQUIRY] Extra notification failed for", to, err);
    }
  }

  return primary;
}

/**
 * Inquiry reply email to guest (when admin replies)
 */
export async function sendInquiryReplyEmail(
  guestEmail: string,
  guestName: string,
  message: string,
  propertyName: string,
  inquiryId: string,
) {
  const inquiryUrl = `${getFrontendUrl()}/inquiry/${inquiryId}?email=${encodeURIComponent(guestEmail)}`;

  const html = `
    <h1>Reply to Your Enquiry</h1>
    <p>Dear ${guestName},</p>
    <p>You have received a reply regarding your enquiry for <strong>${propertyName}</strong>.</p>
    <div style="background: #f5f5f5; padding: 15px; border-radius: 5px; margin: 15px 0;">
      <p style="margin: 0;">${message.replace(/\n/g, "<br/>")}</p>
    </div>
    <a href="${inquiryUrl}" style="background-color: #0677A1; color: white; padding: 10px 20px; text-decoration: none; border-radius: 5px;">View Your Enquiry</a>
    <p>Best regards,<br/>The LEONIDIONHOUSES Team</p>
  `;

  return sendEmail({
    to: guestEmail,
    subject: `Reply to your enquiry - ${propertyName} [INQ#${inquiryId}]`,
    html,
    type: "INQUIRY_REPLY",
  });
}

/**
 * Admin alert email
 */
export async function sendAdminAlertEmail(
  subject: string,
  message: string,
  adminEmail?: string,
) {
  const email = adminEmail || process.env.ADMIN_EMAIL || FROM_EMAIL;

  const html = `
    <h1>${subject}</h1>
    <p>${message}</p>
    <p>Timestamp: ${new Date().toLocaleString()}</p>
  `;

  return sendEmail({
    to: email,
    subject: `ALERT: ${subject}`,
    html,
    type: "ADMIN_ALERT",
  });
}

function escapeHtmlText(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Public /contact form — delivers to inbox (default info@leonidionhouses.com). Does not use email_logs.
 */
export async function sendContactFormEmail(params: {
  name: string;
  email: string;
  phone?: string;
  message: string;
}): Promise<{ ok: boolean; error?: string }> {
  const name = params.name.trim().slice(0, 200);
  const email = params.email.trim().slice(0, 320);
  const message = params.message.trim().slice(0, 10000);
  const phone = params.phone?.trim().slice(0, 50) || undefined;
  if (!name || !email || !message) {
    return { ok: false, error: "Missing required fields" };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Invalid email" };
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.error("[CONTACT] RESEND_API_KEY not set");
    return { ok: false, error: "Email service not configured" };
  }

  const to = (process.env.CONTACT_INBOX_EMAIL || "info@leonidionhouses.com").trim();
  const resend = new Resend(apiKey);
  const from = `${FROM_NAME} <${FROM_EMAIL}>`;
  const html = `
    <h2>Contact form — leonidionhouses.com</h2>
    <p><strong>Name:</strong> ${escapeHtmlText(name)}</p>
    <p><strong>Email:</strong> ${escapeHtmlText(email)}</p>
    ${phone ? `<p><strong>Phone:</strong> ${escapeHtmlText(phone)}</p>` : ""}
    <p><strong>Message:</strong></p>
    <p style="white-space:pre-wrap">${escapeHtmlText(message)}</p>
  `;

  const { error } = await resend.emails.send({
    from,
    to: [to],
    replyTo: email,
    subject: `Contact: ${name.slice(0, 80)}`,
    html,
  });

  if (error) {
    console.error("[CONTACT] Resend error:", error);
    return { ok: false, error: "Failed to send message" };
  }
  return { ok: true };
}
