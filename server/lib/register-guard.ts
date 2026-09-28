/**
 * Anti-bot guard for public account registration (POST /api/auth/register).
 *
 * Since Aug 2026 a bot has been creating accounts with gibberish names and Gmail
 * addresses stuffed with dots (e.g. "ja.x.ep.icu.7.9@gmail.com" — Gmail ignores dots,
 * so every variant lands in the same inbox). Layers, all stateless (no DB, no email,
 * no third-party service):
 *
 * 1. Honeypot — a hidden field real users never see. Filled ⇒ bot. The caller answers
 *    with a fake success so the bot learns nothing, and nothing is written.
 * 2. Signed form token — issued by GET /api/auth/register-challenge when the form opens,
 *    HMAC-signed with a server secret. Scripts posting straight to the API have none.
 * 3. Minimum fill time — the token must be at least MIN_FILL_MS old at submit. The form
 *    itself waits out any remainder, so a human never sees this.
 * 4. Dotted Gmail — 4+ dots before @gmail.com. Every bot address had 4–8; real people
 *    use 0–2. Answered with a real, helpful error: dots are optional in Gmail.
 */
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "crypto";

export const REGISTER_HONEYPOT_FIELD = "hp_extra";
export const MIN_FILL_MS = 3_000;
export const MAX_TOKEN_AGE_MS = 24 * 60 * 60 * 1000;
export const GMAIL_MAX_DOTS = 3;

const TOKEN_VERSION = "r1";

export type RegisterBlockReason =
  | "honeypot"
  | "missing_token"
  | "bad_token"
  | "too_fast"
  | "expired"
  | "dotted_gmail";

/** Why an attempt was refused and what to answer. `silent` ⇒ answer with a fake success. */
export interface RegisterBlock {
  reason: RegisterBlockReason;
  status: number;
  code: string;
  error: string;
  silent: boolean;
}

function signingKey(): string | null {
  const base = process.env.JWT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base) return null;
  // Derived key: a register token can never be mistaken for a JWT or anything else.
  return createHmac("sha256", base).update("register-form-guard:v1").digest("hex");
}

function sign(payload: string, key: string): string {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

/** Token handed to the registration form when it opens. Null only if no server secret exists. */
export function issueRegisterToken(now: number = Date.now()): string | null {
  const key = signingKey();
  if (!key) return null;
  const payload = `${TOKEN_VERSION}.${now.toString(36)}.${randomBytes(9).toString("base64url")}`;
  return `${payload}.${sign(payload, key)}`;
}

/** Issue time of a token with a valid signature, or null if forged/garbled. */
function verifiedIssuedAt(token: string): number | null {
  const key = signingKey();
  if (!key) return null;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== TOKEN_VERSION) return null;
  const payload = parts.slice(0, 3).join(".");
  const expected = Buffer.from(sign(payload, key));
  const given = Buffer.from(parts[3]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const issuedAt = parseInt(parts[1], 36);
  return Number.isFinite(issuedAt) ? issuedAt : null;
}

/** 4+ dots before @gmail.com / @googlemail.com. */
export function isDottedGmail(email: string): boolean {
  const [local, domain] = String(email).toLowerCase().trim().split("@");
  if (!local || (domain !== "gmail.com" && domain !== "googlemail.com")) return false;
  return (local.match(/\./g) || []).length > GMAIL_MAX_DOTS;
}

function block(
  reason: RegisterBlockReason,
  status: number,
  code: string,
  error: string,
  silent = false,
): RegisterBlock {
  return { reason, status, code, error, silent };
}

/** Null when the attempt looks human; otherwise the block to answer with. */
export function checkRegisterAttempt(
  body: Record<string, unknown> | null | undefined,
  now: number = Date.now(),
): RegisterBlock | null {
  const b = body || {};

  const honeypot = b[REGISTER_HONEYPOT_FIELD];
  if (typeof honeypot === "string" ? honeypot.trim() !== "" : honeypot != null) {
    return block("honeypot", 201, "OK", "", true);
  }

  const token = typeof b.formToken === "string" ? b.formToken : "";
  if (!token) {
    return block("missing_token", 400, "FORM_TOKEN_MISSING", "Please reload the page and try again.");
  }
  const issuedAt = verifiedIssuedAt(token);
  if (issuedAt === null) {
    return block("bad_token", 400, "FORM_TOKEN_INVALID", "Please reload the page and try again.");
  }
  const age = now - issuedAt;
  if (age > MAX_TOKEN_AGE_MS || age < -60_000) {
    return block("expired", 400, "FORM_EXPIRED", "This form has expired. Please try again.");
  }
  if (age < MIN_FILL_MS) {
    return block("too_fast", 400, "FORM_TOO_FAST", "Please try again.");
  }

  if (typeof b.email === "string" && isDottedGmail(b.email)) {
    return block(
      "dotted_gmail",
      400,
      "EMAIL_TOO_MANY_DOTS",
      "Gmail ignores dots in addresses. Please enter your Gmail address without the dots.",
    );
  }

  return null;
}

/** Body of the fake 201 given to a bot that filled the honeypot — same shape as a real one. */
export function fakeRegisterSuccess(body: Record<string, unknown> | null | undefined) {
  const b = body || {};
  return {
    success: true,
    data: {
      id: randomUUID(),
      email: String(b.email ?? "").toLowerCase(),
      firstName: String(b.firstName ?? "").trim(),
      lastName: String(b.lastName ?? "").trim(),
      role: "CUSTOMER",
    },
  };
}

/** One log line per blocked attempt (Netlify function log only — nothing in the DB or admin). */
export function logRegisterBlock(
  reason: RegisterBlockReason,
  email: unknown,
  headers: Record<string, string | string[] | undefined> | undefined,
): void {
  const h = headers || {};
  const pick = (k: string) => {
    const v = h[k] ?? h[k.toLowerCase()];
    return Array.isArray(v) ? v[0] : v || "";
  };
  const ip = pick("x-nf-client-connection-ip") || String(pick("x-forwarded-for")).split(",")[0].trim();
  const domain = typeof email === "string" ? email.split("@")[1] || "" : "";
  console.warn(
    `[register-guard] blocked reason=${reason} emailDomain=${domain} ip=${ip} ua=${String(pick("user-agent")).slice(0, 160)}`,
  );
}
