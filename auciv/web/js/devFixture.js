// Dev-only data override: load some data files from a hand-made fixture in auciv/tests/fixtures/ instead of
// web/data/, so the front end can be built against a contract before the pipeline writes the real files.
//
// OFF by default. It turns on only with a `?fixture=<name>` query parameter AND a local host (localhost / 127.0.0.1
// / [::1]); a published site never reads fixtures. The fixtures live outside web/, so serve the auciv/ folder
// (not web/) and open the app under /web/:
//
//   cd auciv && uv run python -m http.server 8791 --bind 127.0.0.1
//   open http://127.0.0.1:8791/web/?fixture=m1          (the app)
//   open http://127.0.0.1:8791/web/dev/art.html?fixture=m1   (the art gallery's banner specimens)
//   open http://127.0.0.1:8791/web/?fixture=m2          (the M2 lenses; lens ramps in the gallery too)
//   open http://127.0.0.1:8791/web/?fixture=m3          (M3 resources, wonders, districts, City View Economy)
//   open http://127.0.0.1:8791/web/?fixture=m4          (M4 ports, airports, freight routes, defence bases)
//
// Files a fixture does not have still come from web/data/. Fixture values are FAKE (see each fixture's README);
// never copy them into web/data/.

// name → {dir under tests/fixtures/, the data files it provides}
const FIXTURES = {
  m1: { dir: "m1_cities_fixture", files: ["cities", "nation", "states", "citizens"] },
  // AU M2: 4 lenses (log, index, pct, category) + residents per hex, and 10 SA2 rows (Townsville, Canberra).
  m2: { dir: "m2_lenses_fixture", files: ["lenses", "counties"] },
  // AU M3: resources, 3 wonders, districts (Sydney, Canberra, Townsville). economy.json patches the committed
  // web/data/ cities.json and nation.json rows by id (gdp_by_industry, gdp_estimated, estimates; nation `industries`).
  m3: { dir: "m3_fixture", files: ["resources", "wonders", "districts"], patch: { cities: "economy", nation: "economy" } },
  // AU M4: 4 ports and 5 airports (infrastructure.json, no roads or rail), 3 freight routes (trade.json, in kt) and
  // 3 defence bases (military.json).
  m4: { dir: "m4_fixture", files: ["infrastructure", "trade", "military"] },
};

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

function active() {
  try {
    if (typeof location === "undefined" || !LOCAL.test(location.hostname)) return null;
    const name = new URLSearchParams(location.search).get("fixture");
    return name && Object.hasOwn(FIXTURES, name) ? { name, ...FIXTURES[name] } : null;
  } catch {
    return null;
  }
}

const fixture = active();
if (fixture) console.info(`[auciv] dev fixture "${fixture.name}": ${fixture.files.join(", ")} from tests/fixtures/${fixture.dir}/ (FAKE values)`);

/** The active fixture ({name, dir, files}) or null. */
export const devFixture = () => fixture;

/** The fixture URL for data file `name` when the active fixture provides it, else null (load web/data/ as usual). */
export function fixtureURL(name) {
  if (!fixture || !fixture.files.includes(String(name))) return null;
  return new URL(`../../tests/fixtures/${fixture.dir}/${name}.json`, import.meta.url).href;
}

/**
 * Data file `name` with the active fixture's patch applied (a fixture `patch` file holds row patches, not whole
 * files: {cities: [{id, …keys}], nation: {…keys}, industries_add: {key: label}}). Returns `data` unchanged when there
 * is no patch for it.
 */
export async function patchFixture(name, data) {
  const file = fixture?.patch?.[name];
  if (!file || data == null) return data;
  let p;
  try {
    const r = await fetch(new URL(`../../tests/fixtures/${fixture.dir}/${file}.json`, import.meta.url).href);
    if (!r.ok) return data;
    p = await r.json();
  } catch {
    return data;
  }
  if (name === "cities" && Array.isArray(data) && Array.isArray(p.cities)) {
    const byId = new Map(p.cities.map((c) => [c.id, c]));
    return data.map((c) => (byId.has(c.id) ? { ...c, ...byId.get(c.id), id: c.id } : c));
  }
  if (name === "nation" && data.nation && p.nation) {
    return { ...data, nation: { ...data.nation, ...p.nation }, industries: { ...(data.industries || {}), ...(p.industries_add || {}) } };
  }
  return data;
}
