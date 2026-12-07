import {
  isBigBungalowUnit,
  isSmallBungalowUnit,
} from "@/lib/room-display-order";

/**
 * Lowest nightly rate per house across the year, taken from "Πίνακας Τιμών Δωματίων.txt"
 * (Ogra & Lykoskufi 5 = the 6-guest rate). Shown as "from X€ / night"; the exact price is
 * given personally when the guest gets in touch.
 * shortcut: hardcoded from the price table; update here when that table changes.
 */
export function getFromNightlyPrice(
  unitName: string,
  propertyName = "",
  fallback: number | null = null,
): number | null {
  const n = `${unitName} ${propertyName}`.toLowerCase().replace(/\s+/g, " ");
  if (/ogra/.test(n)) return 200;
  if (/lykoskufi\s*5|lykoskufi5/.test(n)) return 300;
  if (/lykoskufi\s*2|lykoskufi2/.test(n)) return 120;
  if (/lykoskufi\s*1|lykoskufi1/.test(n)) return 90;
  if (isBigBungalowUnit(unitName, propertyName)) return 70;
  if (isSmallBungalowUnit(unitName, propertyName)) return 60;
  return fallback;
}
