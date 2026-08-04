import type { Language } from "@/lib/translations";

/**
 * Whole calendar nights between two dates, timezone/DST-safe.
 *
 * The old approach — (checkOut - checkIn) / 86400000 on local-midnight Date
 * objects — broke whenever the stay crossed a daylight-saving change (e.g. the
 * EU clock change on the last Sunday of October): the span became 10 days + 1
 * hour and Math.ceil rounded it up to 11 nights on affected devices, while the
 * server (which uses UTC) correctly counted 10. This normalizes both endpoints
 * to their calendar day at UTC midnight, so the count is always exact and
 * identical on mobile, tablet, desktop and the server.
 */
export function nightsBetween(checkIn: Date, checkOut: Date): number {
  if (!(checkIn instanceof Date) || !(checkOut instanceof Date)) return 0;
  if (Number.isNaN(checkIn.getTime()) || Number.isNaN(checkOut.getTime())) return 0;
  const a = Date.UTC(checkIn.getFullYear(), checkIn.getMonth(), checkIn.getDate());
  const b = Date.UTC(checkOut.getFullYear(), checkOut.getMonth(), checkOut.getDate());
  return Math.round((b - a) / 86400000);
}

export function stayLocale(language: Language): string {
  switch (language) {
    case "el":
      return "el-GR";
    case "fr":
      return "fr-FR";
    case "de":
      return "de-DE";
    default:
      return "en-GB";
  }
}

/** Canonical YYYY-MM-DD from API (date-only or timestamptz). */
export function stayDateKeyFromApi(value: string | undefined | null): string {
  if (value == null || String(value).trim() === "") return "";
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const t = new Date(s).getTime();
  if (Number.isNaN(t)) return "";
  return new Date(t).toISOString().slice(0, 10);
}

/**
 * Ημερομηνία διαμονής όπως την είδε ο πελάτης στο checkout και ο admin:
 * ίδιο ημερολογιακό «βράδυ» με την DB (date-only → μεσημέρι UTC), χωρίς μετατόπιση ημέρας από timezone browser.
 */
export function formatStayDate(
  value: string | undefined | null,
  locale: string,
  month: "short" | "long" = "short",
): string {
  const key = stayDateKeyFromApi(value);
  if (!key) return "—";
  const m = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "—";
  const date = new Date(
    Date.UTC(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10), 12, 0, 0),
  );
  return date.toLocaleDateString(locale, {
    day: "2-digit",
    month,
    year: "numeric",
    timeZone: "UTC",
  });
}
