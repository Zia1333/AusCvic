// "≈ hex average" (DATA_CONTRACTS.md "AU M4", Advisors): a lens measure for a city or a state that the ABS does not
// publish at that level, taken as the residents-weighted mean of the lens's hex values over the city's footprint
// (a state: its cells), weights lenses.json `residents.values`. Always an estimate (≈), never an ABS figure, and
// never used where the level has its own value (income, unemployment, rent, a city's degrees).
const fin = Number.isFinite;

export const HEX_AVG_LABEL = "≈ hex average";

/** The residents-weighted mean of lens `ref` (id or lens object) over `cells`, or null when no hex has both. */
export function hexAverage(app, cells, ref) {
  const lens = typeof ref === "string" ? app.lensById?.get(ref) : ref;
  const vals = lens?.values, res = app.data.lenses?.residents?.values;
  if (!vals || !res) return null;
  let s = 0, w = 0;
  for (const c of cells) {
    const v = vals[c], r = res[c];
    if (fin(v) && fin(r) && r > 0) { s += v * r; w += r; }
  }
  return w > 0 ? s / w : null;
}

/** For a category lens: residents by category over `cells` → {counts: [..], top: index | null}. */
export function hexCategoryResidents(app, cells, ref) {
  const lens = typeof ref === "string" ? app.lensById?.get(ref) : ref;
  const vals = lens?.values, res = app.data.lenses?.residents?.values;
  const n = lens?.categories?.length || 0;
  const counts = new Array(n).fill(0);
  if (!vals || !res) return { counts, top: null };
  for (const c of cells) {
    const v = vals[c], r = res[c];
    if (fin(v) && v >= 0 && v < n && fin(r) && r > 0) counts[v] += r;
  }
  let top = null;
  counts.forEach((v, i) => { if (v > 0 && (top == null || v > counts[top])) top = i; });
  return { counts, top };
}

/** The cells a city's hex average runs over: its footprint plus its own cell. */
export const cityCells = (c) => [...new Set([...(c?.footprint || []), ...(c?.cell != null ? [c.cell] : [])])];
