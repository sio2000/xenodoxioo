/**
 * The site is enquiry-only: every endpoint that creates a booking, takes or refunds a payment,
 * charges a card or creates a guest account must answer 410, on Express and on Netlify.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";
import { isRetiredBookingRequest, ONLINE_BOOKING_RETIRED } from "../../server/lib/online-booking";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const read = (p: string) => readFileSync(join(__dirname, "../../", p), "utf-8");

describe("isRetiredBookingRequest", () => {
  it("is switched on", () => {
    expect(ONLINE_BOOKING_RETIRED).toBe(true);
  });

  it.each([
    "/api/bookings",
    "/api/bookings/",
    "/api/bookings/2f1c/cancel",
    "/api/payments/create-intent",
    "/api/payments/create-intent-from-offer",
    "/api/payments/complete-offer-payment",
    "/api/payments/create-guest-intent",
    "/api/payments/refund",
    "/api/payments/run-scheduler",
    "/api/cancel-booking",
    "/api/auth/register",
    "/api/auth/register?x=1",
    "/api/inquiries/admin/abc/custom-offer",
  ])("blocks POST %s", (path) => {
    expect(isRetiredBookingRequest("POST", path)).toBe(true);
    expect(isRetiredBookingRequest("post", path)).toBe(true);
  });

  it.each([
    ["POST", "/api/inquiries"],
    ["POST", "/api/contact"],
    ["POST", "/api/inquiries/abc/guest-reply"],
    ["POST", "/api/inquiries/admin/abc/reply"],
    ["POST", "/api/admin/login"],
    ["POST", "/api/auth/login"],
    ["POST", "/api/payments/webhook"],
    ["POST", "/api/bookings/quote"],
    ["GET", "/api/bookings/occupied-dates"],
    ["GET", "/api/properties"],
    ["GET", "/api/cancel-booking"],
  ])("leaves %s %s alone", (method, path) => {
    expect(isRetiredBookingRequest(method, path)).toBe(false);
  });
});

describe("both servers apply the guard and the auto-charge scheduler stays off", () => {
  it("Express answers 410 before any router and does not start the scheduler", () => {
    const src = read("server/index.ts");
    const guard = src.indexOf("isRetiredBookingRequest(req.method, req.originalUrl)");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(src.indexOf('app.use("/api/payments", paymentRouter)'));
    expect(src).toContain("!ONLINE_BOOKING_RETIRED");
  });

  it("Netlify api answers 410 before touching Supabase", () => {
    const src = read("netlify/functions/api.ts");
    const guard = src.indexOf("isRetiredBookingRequest(method, path)");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(src.indexOf("const { createClient } = await import('@supabase/supabase-js');"));
  });
});

describe("admin enquiry routes need staff credentials (they hold guest emails and phones)", () => {
  it("Express mounts staff auth on /admin before the admin enquiry handlers", () => {
    const src = read("server/routes/inquiries.ts");
    const auth = src.indexOf('router.use("/admin", ...requireAdminOrProgrammer)');
    expect(auth).toBeGreaterThan(-1);
    expect(auth).toBeLessThan(src.indexOf('router.get("/admin/list"'));
  });

  it("Netlify checks the staff token for every /api/inquiries/admin path", () => {
    const src = read("netlify/functions/api.ts");
    expect(src).toMatch(/path\.startsWith\('\/api\/inquiries\/admin\/'\)[\s\S]{0,200}requireStaffAuthNetlify\(event\)/);
  });
});
