import { Router } from "express";
import { z } from "zod";
import { validate } from "../middleware/validation";
import { authenticate, optionalAuthenticate } from "../middleware/auth";
import { supabase } from "../lib/db";
import * as bookingService from "../services/booking.service";
import * as customOfferService from "../services/custom-offer.service";
import { getOccupiedDateRangesIncludingExternal } from "../services/ical.service";
import { routeParam } from "../lib/route-param";

const router = Router();

// ── Schemas ────────────────────────────────────────────────────────

const checkAvailabilitySchema = z.object({
  unitId: z.string(),
  checkInDate: z.string(),
  checkOutDate: z.string(),
});

const getAvailableUnitsSchema = z.object({
  checkInDate: z.string(),
  checkOutDate: z.string(),
  guests: z.coerce.number().min(1),
  propertyId: z.string().optional(),
});

const quoteSchema = z.object({
  unitId: z.string(),
  checkInDate: z.string(),
  checkOutDate: z.string(),
  guests: z.coerce.number().min(1),
  couponCode: z.string().optional(),
});

const createBookingSchema = z.object({
  unitId: z.string(),
  checkInDate: z.string(),
  checkOutDate: z.string(),
  guests: z.number().min(1),
  guestName: z.string().min(2),
  guestEmail: z.string().email(),
  guestPhone: z.string().optional(),
  specialRequests: z.string().optional(),
  couponCode: z.string().optional(),
});

const cancelBookingSchema = z.object({
  reason: z.string().optional(),
  guestEmail: z.string().email().optional(),
});

// ── Routes ─────────────────────────────────────────────────────────

router.get("/occupied-dates", async (req, res, next) => {
  try {
    const unitIdParam = String(req.query.unitId || "").trim();
    if (!unitIdParam) return res.status(400).json({ success: false, error: "unitId required" });

    // Match Netlify /api: UUID or unit slug, internal bookings + external_bookings (iCal sync)
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(unitIdParam);
    let unitId = unitIdParam;
    if (!isUuid) {
      const { data: unit } = await supabase.from("units").select("id").eq("slug", unitIdParam).single();
      if (!unit) return res.status(404).json({ success: false, error: "Unit not found" });
      unitId = unit.id;
    }

    const ranges = await getOccupiedDateRangesIncludingExternal(supabase, unitId);
    res.json({ success: true, data: ranges });
  } catch (error) {
    next(error);
  }
});

router.post("/availability", validate(checkAvailabilitySchema), async (req, res, next) => {
  try {
    const { unitId, checkInDate, checkOutDate } = req.body;
    const result = await bookingService.checkAvailability(unitId, new Date(checkInDate), new Date(checkOutDate));
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

router.post("/search", validate(getAvailableUnitsSchema), async (req, res, next) => {
  try {
    const { checkInDate, checkOutDate, guests, propertyId } = req.body;
    const units = await bookingService.getAvailableUnits(checkInDate, checkOutDate, guests, propertyId);
    res.json({ success: true, data: units });
  } catch (error) {
    next(error);
  }
});

// Parse date string as YYYY-MM-DD or M/D/YYYY (date-only) to avoid timezone shifts
function parseDateOnly(str: string): Date {
  const s = String(str).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return new Date(Date.UTC(parseInt(iso[1], 10), parseInt(iso[2], 10) - 1, parseInt(iso[3], 10), 12, 0, 0));
  }
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) {
    const month = parseInt(us[1], 10) - 1;
    const day = parseInt(us[2], 10);
    const year = parseInt(us[3], 10);
    return new Date(Date.UTC(year, month, day, 12, 0, 0));
  }
  return new Date(s);
}

// Get custom offer by token (public, for checkout)
router.get("/offer/:token", async (req, res, next) => {
  try {
    const offer = await customOfferService.getOfferByToken(req.params.token);
    const checkInStr = (offer.check_in_date || "").toString().slice(0, 10);
    const checkOutStr = (offer.check_out_date || "").toString().slice(0, 10);
    // Server-computed deposit split so checkout can never display a figure that differs from
    // what createPaymentIntentFromOffer charges.
    const split = await customOfferService.getOfferPaymentSplit(offer);
    res.json({
      success: true,
      data: {
        token: offer.token,
        unitId: offer.unit_id,
        propertyId: offer.property_id,
        checkIn: checkInStr,
        checkOut: checkOutStr,
        guests: offer.guests,
        customTotalEur: Number(offer.custom_total_eur),
        unit: offer.unit,
        property: offer.property,
        depositAmount: split.depositAmount,
        balanceAmount: split.balanceAmount,
        isFullPayment: split.isFullPayment,
        scheduledChargeDate: split.scheduledChargeDate,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Quote endpoint — uses dynamic tax and payment settings
router.post("/quote", validate(quoteSchema), async (req, res, next) => {
  try {
    const { unitId, checkInDate, checkOutDate, guests, couponCode } = req.body;
    const checkIn = parseDateOnly(checkInDate);
    const checkOut = parseDateOnly(checkOutDate);

    if (isNaN(checkIn.getTime()) || isNaN(checkOut.getTime())) {
      return res.status(400).json({ success: false, error: "Invalid dates" });
    }
    if (checkIn >= checkOut) {
      return res.status(400).json({ success: false, error: "Check-out must be after check-in" });
    }

    const availability = await bookingService.checkAvailability(unitId, checkIn, checkOut);
    if (!availability.isAvailable) {
      return res.status(409).json({
        success: false,
        error: availability.reason || "Dates not available",
      });
    }

    const pricing = await bookingService.calculateBookingPrice(unitId, checkIn, checkOut, guests, couponCode);

    res.json({
      success: true,
      data: {
        unit: { id: unitId },
        pricing: {
          nights: pricing.nights,
          basePrice: pricing.basePrice,
          subtotal: pricing.subtotal,
          cleaningFee: pricing.cleaningFee,
          discountAmount: pricing.discountAmount,
          taxes: pricing.taxes,
          taxRate: pricing.taxRate,
          totalPrice: pricing.finalTotal,
          depositAmount: pricing.depositAmount,
          balanceAmount: pricing.balanceAmount,
          isFullPayment: pricing.isFullPayment,
          scheduledChargeDate: pricing.scheduledChargeDate,
        },
      },
    });
  } catch (error) {
    next(error);
  }
});

// Create Booking
router.post("/", optionalAuthenticate, validate(createBookingSchema), async (req, res, next) => {
  try {
    const {
      unitId, checkInDate, checkOutDate, guests,
      guestName, guestEmail, guestPhone, specialRequests, couponCode,
    } = req.body;

    const userId = req.user?.userId ?? null;
    const booking = await bookingService.createBooking(
      unitId, userId,
      parseDateOnly(checkInDate), parseDateOnly(checkOutDate),
      guests, guestName, guestEmail, guestPhone, specialRequests, couponCode,
    );

    res.status(201).json({ success: true, data: booking });
  } catch (error) {
    next(error);
  }
});

// Get My Bookings
router.get("/user", authenticate, async (req, res, next) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const pageSize = parseInt(req.query.pageSize as string) || 20;
    const result = await bookingService.getUserBookings(req.user!.userId, page, pageSize);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

// Get Booking Details
router.get("/:id", optionalAuthenticate, async (req, res, next) => {
  try {
    let opts: { userId?: string; guestEmail?: string } | undefined;
    if (req.user) {
      opts = { userId: req.user.userId };
    } else if (typeof req.query.email === "string" && req.query.email.trim()) {
      opts = { guestEmail: req.query.email.trim() };
    }
    if (!opts) {
      return res.status(401).json({ success: false, error: "Sign in or provide email" });
    }
    const booking = await bookingService.getBookingById(routeParam(req.params.id), opts);
    res.json({ success: true, data: booking });
  } catch (error) {
    next(error);
  }
});

// Cancel Booking
router.post("/:id/cancel", optionalAuthenticate, validate(cancelBookingSchema), async (req, res, next) => {
  try {
    const { reason, guestEmail } = req.body;
    let opts: { userId?: string; guestEmail?: string } | undefined;
    if (req.user) {
      opts = { userId: req.user.userId };
    } else if (guestEmail) {
      opts = { guestEmail };
    }
    if (!opts) {
      return res.status(401).json({ success: false, error: "Sign in or provide guest email" });
    }
    const result = await bookingService.cancelBooking(routeParam(req.params.id), opts, reason);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

export const bookingRouter = router;
