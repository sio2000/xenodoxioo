/**
 * Production (Netlify) enquiry flow after the move to an enquiry-only site:
 * - the public form creates an enquiry with the guest's phone in the first message,
 * - bad input is refused before any database call,
 * - admin enquiry routes need a staff token,
 * - booking/payment endpoints answer 410.
 * The handler runs against a stubbed fetch and a fake Supabase URL; nothing reaches a real
 * database or sends email.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import jwt from "jsonwebtoken";

const FAKE_SUPABASE = "http://supabase.fake.invalid";
process.env.SUPABASE_URL = FAKE_SUPABASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role-key";
process.env.JWT_SECRET = "test-jwt-secret";
process.env.JWT_REFRESH_SECRET = "test-jwt-refresh-secret";
delete process.env.RESEND_API_KEY;

const PROPERTY_ID = "0ab7bbd1-b425-4a11-a69c-218cbb5c4eea";

type Call = { url: string; method: string; body: any };
let calls: Call[] = [];
let mails: any[] = [];
const realFetch = globalThis.fetch;

beforeAll(() => {
  globalThis.fetch = vi.fn(async (input: any, init: any = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (init.method || "GET").toUpperCase();
    // email.service may pick up a real RESEND key from .env: capture, never send.
    if (url.startsWith("https://api.resend.com")) {
      mails.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ id: "test-mail" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (!url.startsWith(FAKE_SUPABASE)) throw new Error(`Test tried to reach a real host: ${url}`);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, body });
    const json = (status: number, b: unknown) =>
      new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
    if (method === "POST") return json(201, { id: "22222222-2222-2222-2222-222222222222", ...(body || {}) });
    if (method === "PATCH") return json(200, []);
    if (url.includes("/rest/v1/properties")) return json(200, { name: "Lykoskufi 2" });
    if (url.includes("/rest/v1/inquiries")) return json(200, []);
    return json(200, []);
  }) as any;
});

afterAll(() => {
  globalThis.fetch = realFetch;
});

beforeEach(() => {
  calls = [];
  mails = [];
});

async function callApi(path: string, method: string, body?: unknown, headers: Record<string, string> = {}) {
  const { handler } = await import("../../netlify/functions/api");
  const res = await handler(
    {
      path,
      httpMethod: method,
      headers: { "user-agent": "vitest", ...headers },
      queryStringParameters: {},
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    {},
  );
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
}

const valid = (o: Record<string, unknown> = {}) => ({
  propertyId: PROPERTY_ID,
  guestName: "Maria Papadopoulou",
  guestEmail: "maria@example.com",
  guestPhone: "+30 690 000 0000",
  checkinDate: "2027-07-10",
  checkoutDate: "2027-07-17",
  guests: 4,
  message: "Θα ήθελα διαθεσιμότητα.\n\nΤηλέφωνο: +30 690 000 0000",
  ...o,
});

describe("POST /api/inquiries (Netlify)", () => {
  it("creates the enquiry and stores the message with the phone line", async () => {
    const r = await callApi("/api/inquiries", "POST", valid());
    expect(r.status).toBe(201);
    expect(r.json.success).toBe(true);

    const insert = calls.find((c) => c.method === "POST" && c.url.includes("/rest/v1/inquiries"));
    expect(insert?.body).toMatchObject({
      property_id: PROPERTY_ID,
      guest_name: "Maria Papadopoulou",
      guest_email: "maria@example.com",
      checkin_date: "2027-07-10",
      checkout_date: "2027-07-17",
      guests: 4,
      status: "NEW",
    });
    const msg = calls.find((c) => c.method === "POST" && c.url.includes("/rest/v1/inquiry_messages"));
    expect(msg?.body.message).toContain("Τηλέφωνο: +30 690 000 0000");
  });

  it("the owner alert shows phone + message and replies go straight to the guest", async () => {
    process.env.RESEND_API_KEY = process.env.RESEND_API_KEY || "re_test_dummy";
    await callApi("/api/inquiries", "POST", valid());
    expect(mails.length).toBeGreaterThanOrEqual(1);
    for (const m of mails) {
      expect(JSON.stringify(m.reply_to ?? m.replyTo)).toContain("maria@example.com");
      expect(m.html).toContain("+30 690 000 0000");
      expect(m.html).toContain("Θα ήθελα διαθεσιμότητα.");
      expect(m.subject).toContain("Maria Papadopoulou");
    }
    const to = mails.flatMap((m) => m.to);
    expect(to).toContain("ggmericas@yahoo.com");
  });

  it("escapes HTML the guest types into the owner alert", async () => {
    process.env.RESEND_API_KEY = process.env.RESEND_API_KEY || "re_test_dummy";
    await callApi("/api/inquiries", "POST", valid({ guestName: "<b>Evil</b>", message: "<script>alert(1)</script> hello" }));
    expect(mails.length).toBeGreaterThanOrEqual(1);
    expect(mails[0].html).not.toContain("<script>");
    expect(mails[0].html).toContain("&lt;script&gt;");
  });

  it.each([
    ["checkout before checkin", { checkoutDate: "2027-07-09" }],
    ["same-day stay", { checkoutDate: "2027-07-10" }],
    ["bad email", { guestEmail: "not-an-email" }],
    ["missing name", { guestName: "" }],
    ["bad property id", { propertyId: "abc" }],
    ["0 guests", { guests: 0 }],
    ["21 guests", { guests: 21 }],
    ["non-ISO date", { checkinDate: "10/07/2027" }],
    ["too short message", { message: "hi" }],
  ])("refuses %s with 400 and no database call", async (_label, o) => {
    const r = await callApi("/api/inquiries", "POST", valid(o));
    expect(r.status).toBe(400);
    expect(calls).toEqual([]);
  });
});

describe("admin enquiry routes (Netlify) need a staff token", () => {
  it("401 without a token, no database call", async () => {
    const r = await callApi("/api/inquiries/admin/list", "GET");
    expect(r.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it("403 for a customer token", async () => {
    const token = jwt.sign({ userId: "u", role: "CUSTOMER" }, "test-jwt-secret");
    const r = await callApi("/api/inquiries/admin/list", "GET", undefined, { authorization: `Bearer ${token}` });
    expect(r.status).toBe(403);
    expect(calls).toEqual([]);
  });

  it("works for an admin token", async () => {
    const token = jwt.sign({ userId: "a", role: "ADMIN" }, "test-jwt-secret");
    const r = await callApi("/api/inquiries/admin/list", "GET", undefined, { authorization: `Bearer ${token}` });
    expect(r.status).toBe(200);
    expect(calls.some((c) => c.url.includes("/rest/v1/inquiries"))).toBe(true);
  });
});

describe("booking and payment endpoints are retired on Netlify", () => {
  it.each([
    "/api/bookings",
    "/api/payments/create-intent",
    "/api/payments/create-intent-from-offer",
    "/api/payments/complete-offer-payment",
    "/api/payments/create-guest-intent",
    "/api/payments/refund",
    "/api/cancel-booking",
    "/api/inquiries/admin/x/custom-offer",
  ])("POST %s ⇒ 410, no database call", async (path) => {
    const r = await callApi(path, "POST", {});
    expect(r.status).toBe(410);
    expect(calls).toEqual([]);
  });
});
