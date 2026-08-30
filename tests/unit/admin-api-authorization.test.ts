/**
 * Authorization contract for the admin API and for refunds.
 *
 * Two holes this pins shut:
 *
 * 1. Six /api/admin/* routes shipped with no credential check at all. handleAdminRoutes has no
 *    entry guard — each route is expected to call requireStaffAuthNetlify itself, and these did
 *    not. Anyone on the internet could read every customer's name, email and phone and every
 *    booking, and could create properties and upload images. The admin panel also sent no
 *    Authorization header, which is why nobody noticed the routes were open.
 *
 * 2. The refund endpoint gated on `booking.user_id && booking.user_id !== userId`. Guest bookings
 *    have user_id NULL, so the check never ran for them — and every booking on this site is a
 *    guest booking. Any signed-in customer could refund and cancel any reservation.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { fileURLToPath } from "url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const read = (p: string) => readFileSync(join(__dirname, "../../", p), "utf-8");

const apiSource = read("netlify/functions/api.ts");

/** The body of handleAdminRoutes — every /api/admin/* route lives here. */
function adminRoutesSource(): string {
  const start = apiSource.indexOf("async function handleAdminRoutes");
  expect(start).toBeGreaterThan(-1);
  return apiSource.slice(start);
}

/**
 * Every `if (path ...)` route condition inside handleAdminRoutes, with whether a
 * requireStaffAuthNetlify guard appears in the lines immediately after it.
 */
function adminRoutes(): { condition: string; guarded: boolean }[] {
  const lines = adminRoutesSource().split("\n");
  const out: { condition: string; guarded: boolean }[] = [];
  lines.forEach((line, i) => {
    if (!/^\s+if \(path/.test(line)) return;
    const window = lines.slice(i, i + 9).join("\n");
    out.push({ condition: line.trim(), guarded: window.includes("requireStaffAuthNetlify") });
  });
  return out;
}

describe("every admin route requires staff credentials", () => {
  // /api/admin/login is the login itself; /api/admin/stats verifies its own JWT and role inline.
  const EXEMPT = ["/api/admin/login", "/api/admin/stats"];
  const isExempt = (c: string) => EXEMPT.some((e) => c.includes(`'${e}'`));

  it("finds the admin routes at all (guards against this test silently passing)", () => {
    expect(adminRoutes().length).toBeGreaterThan(15);
  });

  it("no admin route is reachable without a token", () => {
    const open = adminRoutes().filter((r) => !r.guarded && !isExempt(r.condition));
    expect(open.map((r) => r.condition)).toEqual([]);
  });

  it.each([
    ["/api/admin/users", "GET"],
    ["/api/admin/bookings", "GET"],
    ["/api/admin/properties", "GET"],
    ["/api/admin/units", "GET"],
    ["/api/admin/properties", "POST"],
    ["/api/admin/upload-image", "POST"],
  ])("%s %s — the routes that leaked customer data — is guarded", (path, method) => {
    const route = adminRoutes().find(
      (r) => r.condition.includes(`'${path}'`) && r.condition.includes(`'${method}'`),
    );
    expect(route, `route ${method} ${path} not found`).toBeDefined();
    expect(route!.guarded).toBe(true);
  });

  it("the guard actually demands the ADMIN or PROGRAMMER role", () => {
    const guard = apiSource.slice(apiSource.indexOf("async function requireStaffAuthNetlify"));
    expect(guard).toContain("jwt.verify");
    expect(guard).toContain("payload.role === 'ADMIN'");
    expect(guard).toContain("PROGRAMMER");
    expect(guard).toContain("401");
    expect(guard).toContain("403");
  });

  it("the exempt login route is still reachable, or nobody can sign in", () => {
    const login = adminRoutes().find((r) => r.condition.includes("'/api/admin/login'"));
    expect(login?.guarded).toBe(false);
  });
});

describe("the admin panel sends its token, so locking the server down does not break it", () => {
  const components = [
    "client/components/admin/UserManagement.tsx",
    "client/components/admin/BookingManagement.tsx",
    "client/components/admin/PropertyManagement.tsx",
  ];

  it.each(components)("%s attaches auth to every /api/admin call", (file) => {
    const src = read(file);
    const lines = src.split("\n");
    const unauthenticated: string[] = [];
    lines.forEach((line, i) => {
      if (!line.includes("await fetch(")) return;
      const window = lines.slice(i, i + 5).join("\n");
      const targetsAdmin = window.includes("/api/admin") || /fetch\((uploadUrl|putUrl)/.test(window);
      if (!targetsAdmin) return;
      if (!/adminAuthHeaders|adminJsonHeaders|Authorization/.test(window)) {
        unauthenticated.push(`line ${i + 1}: ${line.trim()}`);
      }
    });
    expect(unauthenticated).toEqual([]);
  });

  it("the header helper accepts an admin OR a programmer session", () => {
    const helper = read("client/lib/adminAuthHeaders.ts");
    expect(helper).toContain('"admin"');
    expect(helper).toContain('"programmer"');
    expect(helper).toContain("Bearer");
  });

  it("the helper returns no header when signed out, rather than a broken one", () => {
    const helper = read("client/lib/adminAuthHeaders.ts");
    expect(helper).toContain("return token ? { Authorization: `Bearer ${token}` } : {};");
  });
});

describe("refunds are staff-only, and guest bookings are not everyone's to refund", () => {
  const refundBlock = (() => {
    const start = apiSource.indexOf("if (path === '/api/payments/refund'");
    expect(start).toBeGreaterThan(-1);
    return apiSource.slice(start, start + 4000);
  })();

  it("reads the caller's role from the token", () => {
    expect(refundBlock).toContain("requesterRole");
    expect(refundBlock).toContain("'ADMIN'");
    expect(refundBlock).toContain("'PROGRAMMER'");
  });

  it("REGRESSION: the check no longer skips bookings with a NULL user_id", () => {
    // The vulnerable form. `booking.user_id &&` short-circuits to false for guest bookings,
    // so the 403 was never reached — and all 31 bookings on this site are guest bookings.
    expect(refundBlock).not.toContain("if (booking.user_id && booking.user_id !== userId) {");
    expect(refundBlock).toContain("!isStaff && (!booking.user_id || booking.user_id !== userId)");
  });

  it("the Express service enforces the same rule", () => {
    const src = read("server/services/payment.service.ts");
    const start = src.indexOf("export async function refundPayment");
    const block = src.slice(start, start + 2500);
    expect(block).toContain("requesterRole");
    expect(block).toContain('isStaff = requesterRole === "ADMIN" || requesterRole === "PROGRAMMER"');
    expect(block).toContain("!isStaff && (!booking.user_id || booking.user_id !== userId)");
  });

  it("the Express route passes the caller's role through", () => {
    expect(read("server/routes/payments.ts")).toContain("req.user!.role");
  });
});

/**
 * The authorization decision, replayed as data so the rule is verified as behaviour and not only
 * as source text. Mirrors the condition in both implementations.
 */
function mayRefund(
  requesterRole: string | undefined,
  requesterId: string,
  bookingUserId: string | null,
): boolean {
  const isStaff = requesterRole === "ADMIN" || requesterRole === "PROGRAMMER";
  return isStaff || Boolean(bookingUserId && bookingUserId === requesterId);
}

describe("refund authorization decision table", () => {
  it.each([
    ["ADMIN",      "u1", null, true,  "staff refunding a guest booking"],
    ["PROGRAMMER", "u1", null, true,  "staff refunding a guest booking"],
    ["ADMIN",      "u1", "u2", true,  "staff refunding someone else's booking"],
    ["CUSTOMER",   "u1", "u1", true,  "customer refunding their own booking"],
    ["CUSTOMER",   "u1", "u2", false, "customer refunding another account's booking"],
    ["CUSTOMER",   "u1", null, false, "THE HOLE: customer refunding a guest booking"],
    [undefined,    "u1", null, false, "token with no role, guest booking"],
    [undefined,    "u1", "u2", false, "token with no role, someone else's booking"],
  ])("%s (%s) vs booking owner %s -> %s (%s)", (role, id, owner, expected) => {
    expect(mayRefund(role as string | undefined, id as string, owner as string | null)).toBe(expected);
  });

  it("every booking currently in production is a guest booking, so this rule is what protects them", () => {
    // 31 of 31 rows have user_id NULL. Under the old check every one of them was refundable by
    // any signed-in customer.
    expect(mayRefund("CUSTOMER", "any-customer", null)).toBe(false);
    expect(mayRefund("ADMIN", "staff", null)).toBe(true);
  });
});
