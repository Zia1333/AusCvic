"""ABS SEIFA 2021, Index of Relative Socio-economic Disadvantage (IRSD) by SA2.

See docs/AU_SOURCES.md "abs_seifa_2021_sa2". Sheet `Table 2`: column A SA2 code, D score, G decile within Australia.
"""

from __future__ import annotations

import re

from ..core.source import Source, SourceInfo
from ._abs_util import ABS_LICENCE, num
from ._resource_util import xlsx_rows

URL = ("https://www.abs.gov.au/statistics/people/people-and-communities/socio-economic-indexes-areas-seifa-australia/"
       "2021/Statistical%20Area%20Level%202%2C%20Indexes%2C%20SEIFA%202021.xlsx")
FILE = "seifa_2021_sa2_indexes.xlsx"
SA2 = re.compile(r"^\d{9}$")


def parse_irsd(rows) -> dict[str, list]:
    """`Table 2` rows ({column letter: text}) → {SA2 code: [score, decile]} (scored SA2s only)."""
    out = {}
    for r in rows:
        code, score, decile = r.get("A", ""), num(r.get("D")), num(r.get("G"))
        if SA2.match(code) and score is not None and decile is not None:
            out[code] = [round(score, 1), int(decile)]
    return out


class AbsSeifa2021Sa2(Source):
    info = SourceInfo(
        id="abs_seifa_2021_sa2",
        title="Socio-Economic Indexes for Areas (SEIFA) 2021, SA2: Index of Relative Socio-economic Disadvantage",
        publisher="Australian Bureau of Statistics",
        homepage="https://www.abs.gov.au/statistics/people/people-and-communities/socio-economic-indexes-areas-seifa-australia/2021",
        license=ABS_LICENCE,
        description="SEIFA 2021 (released 27 April 2023, from the 2021 Census): the IRSD score and national decile of "
        "each SA2. Scores were standardised to mean 1,000 and standard deviation 100 over SA1s; a higher score means "
        "less disadvantage. An area index, not a poverty rate. 101 real SA2s with almost no residents have no score.",
        used_for=["Lenses: Disadvantage (SEIFA IRSD)", "Member SA2 table: IRSD score and decile"],
    )

    def fetch(self, force=False):
        self.download(URL, FILE, force=force, expect_binary=True)

    def process(self):
        irsd = parse_irsd(xlsx_rows(self.raw_dir / FILE, "Table 2"))
        if len(irsd) < 2000:
            raise ValueError(f"SEIFA Table 2: only {len(irsd)} scored SA2s (expected about 2,353)")
        print(f"    {len(irsd)} scored SA2s")
        return {"vintage": "SEIFA 2021 (IRSD, SA2)", "_files": [FILE], "irsd": irsd}
