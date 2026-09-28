/**
 * Anti-bot guard on public registration.
 *
 * Since Aug 2026 a bot created ~13 accounts like "Uuuqw Iblmwwsq <ja.x.ep.icu.7.9@gmail.com>".
 * These tests pin that bots are turned away BEFORE any database call, and that a normal
 * person still registers. The handler runs against a stubbed fetch and a fake Supabase URL —
 * nothing here can reach a real database or send email.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";

const FAKE_SUPABASE = "http://supabase.fake.invalid";

process.env.SUPABASE_URL = FAKE_SUPABASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role-key";
process.env.JWT_SECRET = "test-jwt-secret";
process.env.JWT_REFRESH_SECRET = "test-jwt-refresh-secret";
delete process.env.RESEND_API_KEY;

import {
  checkRegisterAttempt,
  issueRegisterToken,
  isDottedGmail,
  MIN_FILL_MS,
  MAX_TOKEN_AGE_MS,
} from "../../server/lib/register-guard";

// Every address the bot actually used (from the production users table, Aug–Sep 2026).
const BOT_EMAILS = [
  "z.ax.u.w.ah.u.lu90@gmail.com",
  "zi.y.uv.ah.a.7.11@gmail.com",
  "h.i.bacawo.k.24@gmail.com",
  "o.b.ac.a.w.u.v.38@gmail.com",
  "axoki.n.o.w.a.90.0@gmail.com",
  "n.uk.og.is.u.li.7.6.6@gmail.com",
  "s.exul.o.h.ut.o.1.1@gmail.com",
  "vag.uc.e.w.iz14.3@gmail.com",
  "e.x.u.n.a.v.uto.x.e41@gmail.com",
  "big.ewa.mi.k.a.mi39@gmail.com",
  "i.v.i.fu.jiq.e.h.1.3@gmail.com",
  "b.a.h.e.vu.la.j.50.4@gmail.com",
  "ja.x.ep.icu.7.9@gmail.com",
];

const REAL_EMAILS = [
  "maria.papadopoulou@gmail.com",
  "john.a.smith@gmail.com",
  "nikos1985@gmail.com",
  "a.b.c.d.e@yahoo.gr",
  "first.middle.last.name@company.com",
  "Maria.Papadopoulou@Gmail.com",
];

const T0 = 1_790_000_000_000;
const human = (overrides: Record<string, unknown> = {}) => ({
  email: "maria.papadopoulou@gmail.com",
  firstName: "Maria",
  lastName: "Papadopoulou",
  password: "correct-horse-9",
  formToken: issueRegisterToken(T0),
  hp_extra: "",
  ...overrides,
});

describe("checkRegisterAttempt", () => {
  it("lets a normal person through", () => {
    expect(checkRegisterAttempt(human(), T0 + 20_000)).toBeNull();
  });

  it.each(REAL_EMAILS)("real address %s is not flagged", (email) => {
    expect(isDottedGmail(email)).toBe(false);
    expect(checkRegisterAttempt(human({ email }), T0 + 20_000)).toBeNull();
  });

  it.each(BOT_EMAILS)("bot address %s is blocked", (email) => {
    const r = checkRegisterAttempt(human({ email }), T0 + 20_000);
    expect(r).toMatchObject({ reason: "dotted_gmail", code: "EMAIL_TOO_MANY_DOTS", silent: false });
  });

  it("honeypot filled ⇒ silent fake success", () => {
    const r = checkRegisterAttempt(human({ hp_extra: "http://spam.example" }), T0 + 20_000);
    expect(r).toMatchObject({ reason: "honeypot", status: 201, silent: true });
  });

  it("honeypot with only whitespace is treated as empty", () => {
    expect(checkRegisterAttempt(human({ hp_extra: "  " }), T0 + 20_000)).toBeNull();
  });

  it("no token (direct API call, old bot script) ⇒ blocked", () => {
    const { formToken, ...noToken } = human();
    expect(checkRegisterAttempt(noToken, T0 + 20_000)).toMatchObject({ reason: "missing_token" });
  });

  it("forged or tampered token ⇒ blocked", () => {
    const token = issueRegisterToken(T0)!;
    const parts = token.split(".");
    const older = (T0 - 60_000).toString(36);
    const tampered = [parts[0], older, parts[2], parts[3]].join(".");
    expect(checkRegisterAttempt(human({ formToken: tampered }), T0 + 20_000)).toMatchObject({ reason: "bad_token" });
    expect(checkRegisterAttempt(human({ formToken: "r1.abc.def.ghi" }), T0 + 20_000)).toMatchObject({ reason: "bad_token" });
    expect(checkRegisterAttempt(human({ formToken: 12345 }), T0 + 20_000)).toMatchObject({ reason: "missing_token" });
  });

  it("token signed with another secret ⇒ blocked", () => {
    const saved = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "attacker-guess";
    const foreign = issueRegisterToken(T0);
    process.env.JWT_SECRET = saved;
    expect(checkRegisterAttempt(human({ formToken: foreign }), T0 + 20_000)).toMatchObject({ reason: "bad_token" });
  });

  it("submitted faster than a human could fill the form ⇒ blocked", () => {
    expect(checkRegisterAttempt(human(), T0 + MIN_FILL_MS - 1)).toMatchObject({ reason: "too_fast" });
    expect(checkRegisterAttempt(human(), T0 + MIN_FILL_MS)).toBeNull();
  });

  it("token older than a day ⇒ expired", () => {
    expect(checkRegisterAttempt(human(), T0 + MAX_TOKEN_AGE_MS + 1)).toMatchObject({ reason: "expired", code: "FORM_EXPIRED" });
    expect(checkRegisterAttempt(human(), T0 + MAX_TOKEN_AGE_MS)).toBeNull();
  });

  it("null / empty body never throws", () => {
    expect(checkRegisterAttempt(null)).not.toBeNull();
    expect(checkRegisterAttempt({})).not.toBeNull();
  });
});

// ── Full Netlify handler, database stubbed ─────────────────────────────────────

type Call = { url: string; method: string };
let calls: Call[] = [];
const realFetch = globalThis.fetch;

beforeAll(() => {
  globalThis.fetch = vi.fn(async (input: any, init: any = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (init.method || "GET").toUpperCase();
    if (!url.startsWith(FAKE_SUPABASE)) throw new Error(`Test tried to reach a real host: ${url}`);
    calls.push({ url, method });
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    if (url.includes("/rest/v1/users") && method === "GET") {
      return json(406, { code: "PGRST116", details: "", hint: null, message: "no rows" });
    }
    if (url.includes("/rest/v1/users") && method === "POST") {
      const b = JSON.parse(init.body);
      return json(201, { id: "11111111-1111-1111-1111-111111111111", role: "CUSTOMER", ...b });
    }
    return json(404, { message: "unexpected in test" });
  }) as any;
});

afterAll(() => {
  globalThis.fetch = realFetch;
});

beforeEach(() => {
  calls = [];
});

async function callApi(path: string, method: string, body?: unknown) {
  const { handler } = await import("../../netlify/functions/api");
  const res = await handler(
    { path, httpMethod: method, headers: { "user-agent": "vitest" }, body: body === undefined ? undefined : JSON.stringify(body) },
    {},
  );
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null };
}

async function freshToken(): Promise<string> {
  const r = await callApi("/api/auth/register-challenge", "GET");
  expect(r.status).toBe(200);
  return r.json.data.token;
}

describe("Netlify /api/auth/register with the guard", () => {
  it("challenge endpoint issues a token without touching the database", async () => {
    const token = await freshToken();
    expect(token.split(".")).toHaveLength(4);
    expect(calls).toEqual([]);
  });

  it("bot posting straight to the API (old payload) ⇒ 400, zero DB calls", async () => {
    const r = await callApi("/api/auth/register", "POST", {
      email: "ja.x.ep.icu.7.9@gmail.com",
      firstName: "Uuuqw",
      lastName: "Iblmwwsq",
      password: "12345678",
    });
    expect(r.status).toBe(400);
    expect(r.json.code).toBe("FORM_TOKEN_MISSING");
    expect(calls).toEqual([]);
  });

  it("bot filling the honeypot ⇒ looks like 201, zero DB calls", async () => {
    const r = await callApi("/api/auth/register", "POST", {
      ...human({ formToken: issueRegisterToken(Date.now() - 10_000) }),
      hp_extra: "anything",
    });
    expect(r.status).toBe(201);
    expect(r.json.success).toBe(true);
    expect(calls).toEqual([]);
  });

  it("instant submit with a fresh token ⇒ 400, zero DB calls", async () => {
    const token = await freshToken();
    const r = await callApi("/api/auth/register", "POST", human({ formToken: token }));
    expect(r.status).toBe(400);
    expect(r.json.code).toBe("FORM_TOO_FAST");
    expect(calls).toEqual([]);
  });

  it("bot-style dotted Gmail even with a valid token ⇒ 400, zero DB calls", async () => {
    const r = await callApi("/api/auth/register", "POST", human({
      email: "b.a.h.e.vu.la.j.50.4@gmail.com",
      formToken: issueRegisterToken(Date.now() - 10_000),
    }));
    expect(r.status).toBe(400);
    expect(r.json.code).toBe("EMAIL_TOO_MANY_DOTS");
    expect(calls).toEqual([]);
  });

  it("a real person still registers (exists-check + insert, nothing else)", async () => {
    const r = await callApi("/api/auth/register", "POST", human({
      formToken: issueRegisterToken(Date.now() - 10_000),
    }));
    expect(r.status).toBe(201);
    expect(r.json.success).toBe(true);
    expect(r.json.data.email).toBe("maria.papadopoulou@gmail.com");
    expect(calls.map((c) => c.method)).toEqual(["GET", "POST"]);
    expect(calls.every((c) => c.url.startsWith(`${FAKE_SUPABASE}/rest/v1/users`))).toBe(true);
  });

  it("the inserted row carries no guard fields (formToken / hp_extra never reach the DB)", async () => {
    let insertBody: any = null;
    const prev = globalThis.fetch;
    globalThis.fetch = (async (input: any, init: any = {}) => {
      if ((init.method || "GET").toUpperCase() === "POST") insertBody = JSON.parse(init.body);
      return prev(input, init);
    }) as any;
    try {
      await callApi("/api/auth/register", "POST", human({ formToken: issueRegisterToken(Date.now() - 10_000) }));
    } finally {
      globalThis.fetch = prev;
    }
    expect(Object.keys(insertBody).sort()).toEqual(["email", "first_name", "last_name", "password"]);
  });

  it("login and other auth routes are untouched by the guard", async () => {
    const r = await callApi("/api/auth/login", "POST", { email: "nobody@example.com", password: "x" });
    // Reaches the DB lookup (guard not involved) and fails normally for an unknown user.
    expect(r.status).not.toBe(201);
    expect(calls.length).toBeGreaterThan(0);
  });
});
