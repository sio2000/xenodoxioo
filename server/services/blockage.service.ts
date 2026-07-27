/**
 * Date-blockage service — shared by the Netlify function (production) and the
 * Express dev server. Lets staff (programmer/admin) mark date ranges as NOT
 * bookable for a specific accommodation. Blocked days are:
 *   - rejected at booking time (checkAvailability reads date_blockages), and
 *   - greyed out on the guest calendar (occupied-dates includes blockages).
 *
 * Dates are stored inclusive: a blockage of 10–12 blocks the nights 10, 11 and 12.
 */

/** Parse a YYYY-MM-DD string into a UTC-midnight Date (day boundaries align with
 *  the availability check, which normalizes booking dates to UTC midnight). */
function parseDay(s: string): Date | null {
  const m = String(s || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 0, 0, 0));
}

/** Shift a YYYY-MM-DD string by n days, returning YYYY-MM-DD. */
function shiftDay(isoDay: string, n: number): string {
  const d = new Date(`${String(isoDay).slice(0, 10)}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export interface BlockageInput {
  unitId: string;
  startDate: string;
  endDate: string;
  reason?: string;
}

/** List all blockages (with accommodation name) plus the accommodations dropdown. */
export async function listBlockagesAndUnits(supabase: any): Promise<{
  blockages: Array<{ id: string; propertyId: string; accommodation: string; startDate: string; endDate: string; reason: string | null; createdAt: string }>;
  units: Array<{ id: string; name: string; slug: string; propertyId: string }>;
}> {
  const [{ data: units }, { data: props }, { data: blockages }] = await Promise.all([
    supabase.from("units").select("id,name,slug,property_id").eq("is_active", true).order("name"),
    supabase.from("properties").select("id,name"),
    supabase.from("date_blockages").select("*").order("start_date", { ascending: true }),
  ]);

  const propName: Record<string, string> = {};
  for (const p of props || []) propName[p.id] = p.name;
  const unitByProp: Record<string, string> = {};
  for (const u of units || []) unitByProp[u.property_id] = u.name;

  const enriched = (blockages || []).map((b: any) => ({
    id: b.id,
    propertyId: b.property_id,
    accommodation: unitByProp[b.property_id] || propName[b.property_id] || "—",
    startDate: String(b.start_date).slice(0, 10),
    // end_date is stored EXCLUSIVE (day after the last blocked day); show the inclusive last day.
    endDate: shiftDay(String(b.end_date), -1),
    reason: b.reason || null,
    createdAt: b.created_at,
  }));

  const unitList = (units || []).map((u: any) => ({ id: u.id, name: u.name, slug: u.slug, propertyId: u.property_id }));
  return { blockages: enriched, units: unitList };
}

/** Create a blockage for the accommodation's property over [startDate, endDate] inclusive. */
export async function createBlockage(supabase: any, input: BlockageInput): Promise<any> {
  const start = parseDay(input.startDate);
  const end = parseDay(input.endDate);
  if (!start || !end) throw new Error("Invalid dates");
  if (end.getTime() < start.getTime()) throw new Error("End date must be on or after start date");
  if (!input.unitId) throw new Error("Accommodation is required");

  const { data: unit } = await supabase.from("units").select("id,property_id").eq("id", input.unitId).single();
  if (!unit) throw new Error("Accommodation not found");

  // Store end_date EXCLUSIVE (day after the last blocked day). This satisfies the
  // DB check constraint (end_date > start_date) even for single-day blocks, and
  // matches the existing data convention + the half-open calendar/availability logic.
  const endExclusive = new Date(end);
  endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);

  const { data, error } = await supabase
    .from("date_blockages")
    .insert({
      property_id: unit.property_id,
      start_date: start.toISOString(),
      end_date: endExclusive.toISOString(),
      reason: input.reason ? String(input.reason).slice(0, 200) : null,
    })
    .select()
    .single();
  if (error) throw new Error(error.message || "Failed to create blockage");
  return data;
}

/** Remove a blockage by id. */
export async function deleteBlockage(supabase: any, id: string): Promise<boolean> {
  if (!id) throw new Error("Blockage id is required");
  const { error } = await supabase.from("date_blockages").delete().eq("id", id);
  if (error) throw new Error(error.message || "Failed to delete blockage");
  return true;
}
