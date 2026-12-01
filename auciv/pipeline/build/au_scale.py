"""AU lens colour scales (docs/DATA_CONTRACTS.md "AU M2", domain rule). A helper, not a builder.

Most AU hexes are near-empty outback, so area percentiles alone push every city to the top colour. The AU domain is
the union of the area percentiles (p2–p98 over land hexes) and the population-weighted percentiles (p2–p98, each hex
weighted by its residents), widened to include the Australian value, then rounded outward to 2 significant digits.
"""

from __future__ import annotations

from .lenses import nice

DOMAIN_NOTE = (" Colours span the 2nd–98th percentile of hexes by area and by residents, whichever reaches further, "
               "and always include the Australian value; values beyond are drawn at the end colours.")
MAX_END_SHARE = 0.10  # pipeline check: at most this share of residents at or beyond either end of a scale


def _usable(values, log: bool, owner=None):
    return [(i, v) for i, v in enumerate(values)
            if v is not None and (v > 0 or not log) and (owner is None or owner[i] >= 0)]


def weighted_percentile(pairs: list[tuple[float, float]], q: float) -> float | None:
    """The smallest value whose cumulative weight reaches q of the total (pairs: (value, weight))."""
    pairs = sorted(p for p in pairs if p[1] > 0)
    total = sum(w for _, w in pairs)
    if not total:
        return None
    acc = 0.0
    for v, w in pairs:
        acc += w
        if acc >= q * total:
            return v
    return pairs[-1][0]


def au_domain(values: list, residents: list, log: bool, national: float | None = None, owner=None) -> list | None:
    """[lo, hi] by the AU rule (module docstring); None if the lens has no usable values."""
    use = _usable(values, log, owner)
    if not use:
        return None
    vals = sorted(v for _, v in use)
    lo, hi = vals[int(0.02 * (len(vals) - 1))], vals[int(0.98 * (len(vals) - 1))]
    pairs = [(v, residents[i] or 0) for i, v in use if residents[i] is not None]
    plo, phi = weighted_percentile(pairs, 0.02), weighted_percentile(pairs, 0.98)
    lo = min(x for x in (lo, plo) if x is not None)
    hi = max(x for x in (hi, phi) if x is not None)
    if national is not None and (national > 0 or not log):
        lo, hi = min(lo, national), max(hi, national)
    lo, hi = nice(lo, False), nice(hi, True)
    return [lo, hi] if hi > lo else [lo, nice(vals[-1], True) if vals[-1] > lo else lo + 1]


def natural_limits(lens: dict) -> tuple[float | None, float | None]:
    """The values a lens cannot go beyond (every AU lens is ≥ 0; shares ≤ 1; faith ≤ 100): a hex exactly at such
    an end is drawn at its true colour, not clipped."""
    if lens.get("scale") == "log":
        return None, None
    cap = 1 if lens.get("format") == "pct" else 100 if lens.get("id") == "faith" else None
    return 0, cap


def end_shares(values: list, residents: list, domain: list, limits=(None, None)) -> tuple[float, float]:
    """Share of residents whose hex value is clipped at the low end and at the high end of the scale: at or beyond
    the end, except a value exactly at a natural limit (`natural_limits`) that is also the end."""
    lo, hi = domain
    floor, cap = limits
    total = low = high = 0.0
    for v, r in zip(values, residents):
        if v is None or not r:
            continue
        total += r
        low += r if v < lo or (v == lo and lo != floor) else 0
        high += r if v > hi or (v == hi and hi != cap) else 0
    return (low / total, high / total) if total else (0.0, 0.0)
