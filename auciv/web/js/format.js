export function compact(n) {
  if (n == null || Number.isNaN(n)) return "–";
  const a = Math.abs(n);
  if (a >= 1e12) return (n / 1e12).toFixed(a >= 1e13 ? 1 : 2) + "T";
  if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e11 ? 0 : 1) + "B";
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e8 ? 0 : 1) + "M";
  if (a >= 1e3) return (n / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace(/\.0$/, "") + "K";
  return String(Math.round(n));
}

// Currency prefix for every money value in the DOM UI: "$" (US data) or "A$" (nation.json currency "AUD"). Set once
// at load (main.js) from nation.json; the map banners' coin icon stands for the currency and prints no prefix.
let CUR = "$";
const PREFIX = { USD: "$", AUD: "A$" };
export function setCurrency(code) {
  CUR = PREFIX[String(code || "").toUpperCase()] || "$";
  return CUR;
}
export const currency = () => CUR;
/** True for a money unit of nation.json yields / report stats ("usd", "aud"). */
export const isMoneyUnit = (u) => u === "usd" || u === "aud";

export const money = (n) => (n == null ? "–" : CUR + compact(n));
export const dollars = (n) => (n == null ? "–" : CUR + Math.round(n).toLocaleString("en-US"));
export const int = (n) => (n == null ? "–" : Math.round(n).toLocaleString("en-US"));
export const pct = (x, d = 1) => (x == null ? "–" : (x * 100).toFixed(d) + "%");

export function yieldValue(y, v) {
  return isMoneyUnit(y.unit) ? money(v) : compact(v);
}

export function popShort(n) {
  if (n >= 1e7) return Math.round(n / 1e6) + "M";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  return Math.round(n / 1e3) + "K";
}

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
