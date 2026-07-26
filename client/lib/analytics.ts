/**
 * Lightweight, privacy-friendly visit tracking for leonidionhouses.com.
 * - Sends a "pageview" beacon on every route change.
 * - Sends a "duration" beacon (time on page) when the tab is hidden/closed.
 * - No cookies, no raw IP. A random anonymous visitor id lives in localStorage;
 *   a session id (30-min sliding window) lives in localStorage with a timestamp.
 * - Internal/management routes (/admin, /programmer, /stats) are never tracked.
 */
import { apiUrl } from "@/lib/api";

const VID_KEY = "lh_vid";
const SID_KEY = "lh_sid";
const SID_TS_KEY = "lh_sid_ts";
const SESSION_TTL_MS = 30 * 60 * 1000;

function uuid(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch { /* fall through */ }
  return "xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function safeLocal(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

function getVisitorId(): string {
  const ls = safeLocal();
  if (!ls) return "anon";
  let v = ls.getItem(VID_KEY);
  if (!v) {
    v = uuid();
    try { ls.setItem(VID_KEY, v); } catch { /* ignore */ }
  }
  return v;
}

function getSessionId(): string {
  const ls = safeLocal();
  if (!ls) return "anon";
  const now = Date.now();
  const ts = Number(ls.getItem(SID_TS_KEY) || 0);
  let sid = ls.getItem(SID_KEY);
  if (!sid || !ts || now - ts > SESSION_TTL_MS) {
    sid = uuid();
    try { ls.setItem(SID_KEY, sid); } catch { /* ignore */ }
  }
  try { ls.setItem(SID_TS_KEY, String(now)); } catch { /* ignore */ }
  return sid;
}

function detectDevice(): "mobile" | "tablet" | "desktop" {
  const ua = navigator.userAgent || "";
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) return "mobile";
  return "desktop";
}

function detectBrowser(): string {
  const ua = navigator.userAgent || "";
  if (/Edg\//.test(ua)) return "Edge";
  if (/OPR\/|Opera/.test(ua)) return "Opera";
  if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) return "Chrome";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return "Safari";
  return "Other";
}

function detectOS(): string {
  const ua = navigator.userAgent || "";
  if (/Windows/.test(ua)) return "Windows";
  if (/Android/.test(ua)) return "Android";
  if (/iPhone|iPad|iPod/.test(ua)) return "iOS";
  if (/Mac OS X/.test(ua)) return "macOS";
  if (/Linux/.test(ua)) return "Linux";
  return "Other";
}

function shouldTrack(path: string): boolean {
  return !/^\/(admin|programmer|stats)(\/|$|\?)/.test(path);
}

/**
 * The language the visitor actually chose on the site (persisted by useLanguage
 * under "leonidion-language": en/fr/de/el), not the browser's Accept-Language.
 * Falls back to the browser language only if nothing was selected yet.
 */
function getSiteLanguage(): string {
  try {
    const v = safeLocal()?.getItem("leonidion-language");
    if (v) return v;
  } catch { /* ignore */ }
  return (typeof navigator !== "undefined" ? navigator.language || "" : "").slice(0, 20);
}

function send(payload: Record<string, unknown>): void {
  try {
    const url = apiUrl("/api/track");
    const body = JSON.stringify(payload);
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
      return;
    }
    fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  } catch { /* never throw from analytics */ }
}

let current: { visitId: string; start: number } | null = null;

/** Send elapsed time for the current page view (idempotent — server keeps latest). */
export function finalizeCurrent(): void {
  if (!current) return;
  const duration = Math.round((Date.now() - current.start) / 1000);
  if (duration > 0) send({ type: "duration", visitId: current.visitId, duration });
}

/** Record a page view. Call on initial load and every SPA route change. */
export function trackPageview(path: string): void {
  if (typeof window === "undefined") return;
  finalizeCurrent();
  if (!shouldTrack(path)) { current = null; return; }

  const visitId = uuid();
  current = { visitId, start: Date.now() };
  let timezone = "";
  try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* ignore */ }

  send({
    type: "pageview",
    visitId,
    visitorId: getVisitorId(),
    sessionId: getSessionId(),
    path,
    referrer: document.referrer || "",
    language: getSiteLanguage(),
    timezone,
    device: detectDevice(),
    browser: detectBrowser(),
    os: detectOS(),
    screenWidth: window.innerWidth || 0,
  });
}

let initialized = false;
/** Register exit listeners once so time-on-page is captured. */
export function initAnalytics(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") finalizeCurrent();
  });
  window.addEventListener("pagehide", finalizeCurrent);
}
