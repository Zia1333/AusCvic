// Estimated values (DATA_CONTRACTS.md "AU M1", the `estimates` list). A record (city, state, nation.json `nation`)
// lists the field paths whose value is a modelled estimate ("gdp", "yields.gold"). The UI prefixes ≈ to those values
// and to values derived from them: GDP per person, the GDP and Gold ranks, shares of national GDP. Absent (US files)
// or [] means nothing is estimated.

// Derived value → the estimated fields it is computed from.
const DERIVED = {
  gdp_per_capita: ["gdp"],
  gdp_share: ["gdp"],
  "ranks.gdp": ["gdp"],
  "ranks.gdp_per_capita": ["gdp"],
  "ranks.gold": ["yields.gold", "gdp"],
};

const listed = (o, path) => Array.isArray(o?.estimates) && o.estimates.includes(path);

/** True when `path` of record `o` (or what it is derived from) is an estimate. */
export function isEstimate(o, path) {
  return listed(o, path) || (DERIVED[path] || []).some((p) => listed(o, p));
}

/** "≈" for an estimated value, else "". */
export const approx = (o, path) => (isEstimate(o, path) ? "≈" : "");

/** True when a record has any estimate at all (for a footnote). */
export const hasEstimates = (o) => Array.isArray(o?.estimates) && o.estimates.length > 0;
