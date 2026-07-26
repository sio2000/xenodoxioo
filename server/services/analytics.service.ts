/**
 * Website analytics service — shared by the Netlify function (production) and the
 * Express dev server so /api/track and /api/stats/overview behave identically in
 * both environments.
 *
 * Privacy: never stores raw IP. Coarse geo (country/city) comes only from
 * Netlify's edge geolocation header (x-nf-geo); pseudonymous visitor/session ids
 * are generated client-side. All errors are swallowed so tracking can never break
 * the site.
 */

type AnyHeaders = Record<string, any> | undefined | null;

/** Classify a raw referrer URL into a coarse traffic source. */
export function deriveReferrerSource(referrer: string | undefined | null, siteHost: string): string {
  if (!referrer) return "Direct";
  try {
    const h = new URL(referrer).hostname.replace(/^www\./, "").toLowerCase();
    const site = (siteHost || "").replace(/^www\./, "").toLowerCase();
    if (site && h === site) return "Internal";
    if (/(^|\.)(google|bing|yahoo|duckduckgo|ecosia|yandex|baidu|qwant|startpage)\./.test(h)) return "Search";
    if (h === "t.co" || h === "lnkd.in" || /(^|\.)(facebook|instagram|twitter|x\.com|linkedin|pinterest|reddit|youtube|tiktok|whatsapp|telegram)\b/.test(h)) return "Social";
    return "Referral: " + h;
  } catch {
    return "Direct";
  }
}

/** Extract coarse geo from Netlify's edge geolocation header (never an IP). */
export function geoFromHeaders(headers: AnyHeaders): { country?: string; country_code?: string; city?: string; timezone?: string } {
  try {
    const raw = headers?.["x-nf-geo"] || headers?.["X-Nf-Geo"];
    if (raw) {
      const g = JSON.parse(Buffer.from(String(raw), "base64").toString("utf8"));
      return {
        country: g?.country?.name || undefined,
        country_code: g?.country?.code || undefined,
        city: g?.city || undefined,
        timezone: g?.timezone || undefined,
      };
    }
  } catch { /* ignore */ }
  return {};
}

/** Ingest one beacon: a "pageview" (insert) or a "duration" update. Best-effort. */
export async function ingestVisit(supabase: any, body: any, headers: AnyHeaders): Promise<void> {
  try {
    if (!body || !body.visitId) return;
    if (body.type === "duration") {
      const dur = Math.max(0, Math.min(86400, Math.round(Number(body.duration) || 0)));
      await supabase
        .from("page_visits")
        .update({ duration_seconds: dur, is_bounce: dur < 10 })
        .eq("visit_id", String(body.visitId).slice(0, 64));
      return;
    }
    const geo = geoFromHeaders(headers);
    const siteHost = String(headers?.host || headers?.Host || "leonidionhouses.com");
    const referrer = typeof body.referrer === "string" && body.referrer ? body.referrer.slice(0, 500) : null;
    const device = ["mobile", "tablet", "desktop"].includes(body.device) ? body.device : null;
    await supabase.from("page_visits").insert({
      visit_id: String(body.visitId).slice(0, 64),
      visitor_id: String(body.visitorId || "anon").slice(0, 64),
      session_id: String(body.sessionId || "anon").slice(0, 64),
      path: String(body.path || "/").slice(0, 300),
      referrer,
      referrer_source: deriveReferrerSource(referrer, siteHost),
      country: geo.country || null,
      country_code: geo.country_code || null,
      city: geo.city || null,
      device_type: device,
      browser: typeof body.browser === "string" ? body.browser.slice(0, 40) : null,
      os: typeof body.os === "string" ? body.os.slice(0, 40) : null,
      language: typeof body.language === "string" ? body.language.slice(0, 20) : null,
      timezone: (typeof body.timezone === "string" ? body.timezone.slice(0, 60) : null) || geo.timezone || null,
      screen_width: Number.isFinite(Number(body.screenWidth)) ? Math.round(Number(body.screenWidth)) : null,
      duration_seconds: 0,
      is_bounce: true,
    });
  } catch { /* analytics must never break anything */ }
}

/** Turn a raw path into a human label; property pages resolve to their name. */
export function friendlyPageLabel(path: string, nameMap: Record<string, string>): string {
  const p = (path.split("?")[0].replace(/\/+$/, "") || "/");
  if (p === "/") return "Αρχική";
  const m = p.match(/^\/properties\/(.+)$/);
  if (m) {
    const key = decodeURIComponent(m[1]);
    return nameMap[key] || "Κατάλυμα";
  }
  const statics: Record<string, string> = {
    "/properties": "Καταλύματα (λίστα)",
    "/about": "Σχετικά",
    "/contact": "Επικοινωνία",
    "/faq": "Συχνές ερωτήσεις",
    "/legal": "Νομικά / Όροι",
    "/checkout": "Ταμείο (Checkout)",
    "/cancel-booking": "Ακύρωση κράτησης",
    "/dashboard": "Ο λογαριασμός μου",
    "/login": "Σύνδεση",
    "/register": "Εγγραφή",
  };
  if (statics[p]) return statics[p];
  if (p.startsWith("/booking/")) return "Λεπτομέρειες κράτησης";
  if (p.startsWith("/inquiry/")) return "Συνομιλία αιτήματος";
  return p;
}

export interface StatsOverview {
  range: string;
  since: string;
  totals: { pageviews: number; visitors: number; sessions: number; avgSessionSeconds: number; bounceRate: number };
  timeseries: { label: string; pageviews: number; visitors: number }[];
  topPages: { name: string; count: number }[];
  topCountries: { name: string; count: number }[];
  topSources: { name: string; count: number }[];
  devices: { name: string; count: number }[];
  languages: { name: string; count: number }[];
  recent: { path: string; country: string | null; source: string | null; device: string | null; duration: number; created_at: string }[];
  note?: string;
}

function emptyOverview(range = "week", note?: string): StatsOverview {
  return {
    range, since: new Date(0).toISOString(),
    totals: { pageviews: 0, visitors: 0, sessions: 0, avgSessionSeconds: 0, bounceRate: 0 },
    timeseries: [], topPages: [], topCountries: [], topSources: [], devices: [], languages: [], recent: [],
    ...(note ? { note } : {}),
  };
}

/** Aggregate page_visits into the dashboard payload for the given range. */
export async function computeStatsOverview(supabase: any, rangeInput: string): Promise<StatsOverview> {
  try {
    const range = String(rangeInput || "week").toLowerCase();
    const now = Date.now();
    const windows: Record<string, number> = { day: 864e5, week: 7 * 864e5, month: 30 * 864e5, year: 365 * 864e5 };
    const since = range === "all" ? new Date(0) : new Date(now - (windows[range] ?? windows.week));

    const { data: rowsRaw, error } = await supabase
      .from("page_visits")
      .select("visitor_id,session_id,path,referrer_source,country,device_type,language,duration_seconds,created_at")
      .gte("created_at", since.toISOString())
      .order("created_at", { ascending: false })
      .limit(50000);
    if (error) return emptyOverview(range, "analytics table not ready");
    const visits: any[] = rowsRaw || [];

    // Resolve property ids/slugs → friendly names for the "top pages" list.
    const nameMap: Record<string, string> = {};
    try {
      const { data: props } = await supabase.from("properties").select("id,slug,name");
      for (const p of props || []) {
        if (p.id) nameMap[p.id] = p.name;
        if (p.slug) nameMap[p.slug] = p.name;
      }
    } catch { /* names optional */ }

    const uniq = (arr: string[]) => new Set(arr).size;
    const pageviews = visits.length;
    const visitors = uniq(visits.map((v) => v.visitor_id));
    const sessions = uniq(visits.map((v) => v.session_id));

    const sessDur: Record<string, number> = {};
    const sessCount: Record<string, number> = {};
    for (const v of visits) {
      sessDur[v.session_id] = (sessDur[v.session_id] || 0) + (Number(v.duration_seconds) || 0);
      sessCount[v.session_id] = (sessCount[v.session_id] || 0) + 1;
    }
    const durVals = Object.values(sessDur);
    const avgSessionSeconds = durVals.length ? Math.round(durVals.reduce((a, b) => a + b, 0) / durVals.length) : 0;
    const bounceSessions = Object.values(sessCount).filter((c) => c === 1).length;
    const bounceRate = sessions ? Math.round((bounceSessions / sessions) * 100) : 0;

    const topBy = (key: string) => {
      const m: Record<string, number> = {};
      for (const v of visits) {
        const k = v[key] === null || v[key] === undefined || v[key] === "" ? "Unknown" : String(v[key]);
        m[k] = (m[k] || 0) + 1;
      }
      return Object.entries(m).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    };

    const byHour = range === "day";
    const fmt = (d: Date) => (byHour ? `${d.toISOString().slice(0, 10)} ${String(d.getUTCHours()).padStart(2, "0")}:00` : d.toISOString().slice(0, 10));
    const tsMap: Record<string, { pageviews: number; visitorsSet: Set<string> }> = {};
    for (const v of visits) {
      const k = fmt(new Date(v.created_at));
      (tsMap[k] = tsMap[k] || { pageviews: 0, visitorsSet: new Set<string>() });
      tsMap[k].pageviews++;
      tsMap[k].visitorsSet.add(v.visitor_id);
    }
    const timeseries = Object.entries(tsMap)
      .map(([label, o]) => ({ label, pageviews: o.pageviews, visitors: o.visitorsSet.size }))
      .sort((a, b) => (a.label < b.label ? -1 : 1));

    // Top pages: show accommodation names, and hide the checkout page.
    const pageCounts: Record<string, number> = {};
    for (const v of visits) {
      const raw = String(v.path || "/");
      if (raw.startsWith("/checkout")) continue;
      const label = friendlyPageLabel(raw, nameMap);
      pageCounts[label] = (pageCounts[label] || 0) + 1;
    }
    const topPages = Object.entries(pageCounts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    const recent = visits.slice(0, 25).map((v) => ({
      path: friendlyPageLabel(String(v.path || "/"), nameMap), country: v.country, source: v.referrer_source,
      device: v.device_type, duration: v.duration_seconds, created_at: v.created_at,
    }));

    return {
      range, since: since.toISOString(),
      totals: { pageviews, visitors, sessions, avgSessionSeconds, bounceRate },
      timeseries,
      topPages,
      topCountries: topBy("country").slice(0, 10),
      topSources: topBy("referrer_source").slice(0, 10),
      devices: topBy("device_type"),
      languages: topBy("language").slice(0, 8),
      recent,
    };
  } catch {
    return emptyOverview("week", "analytics table not ready");
  }
}
