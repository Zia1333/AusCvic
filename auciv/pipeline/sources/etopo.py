import csv

from ..core.source import Source, SourceInfo

# ETOPO1 (1 arc-minute) via NOAA ERDDAP, sampled every 5th point (~9 km). The window covers the
# whole map rectangle (lower 48 plus the margin into Canada, Mexico and the oceans).
STRIDE = 5
LAT, LON = (22, 56), (-131, -60)


def erddap_url(lat: tuple[int, int], lon: tuple[int, int], stride: int = STRIDE) -> str:
    """ERDDAP griddap CSV query for etopo180 over a lat/lon window (latitude low → high: the axis ascends)."""
    return (
        "https://coastwatch.pfeg.noaa.gov/erddap/griddap/etopo180.csv"
        f"?altitude%5B({lat[0]}):{stride}:({lat[1]})%5D%5B({lon[0]}):{stride}:({lon[1]})%5D"
    )


def window_file(lat: tuple[int, int], lon: tuple[int, int], stride: int = STRIDE) -> str:
    return f"etopo_lat{lat[0]}_{lat[1]}_lon{lon[0]}_{lon[1]}_stride{stride}.csv"


URL = erddap_url(LAT, LON)
FILE = window_file(LAT, LON)


class Etopo(Source):
    info = SourceInfo(
        id="etopo",
        title="ETOPO1 global relief model",
        publisher="NOAA National Centers for Environmental Information (via ERDDAP)",
        homepage="https://www.ncei.noaa.gov/products/etopo-global-relief-model",
        license="Public domain (U.S. Government work)",
        description="Land elevation and ocean depth, sampled every ~9 km. Each hex's relief (flat, hills, mountains, "
        "peaks) comes from the mean and roughness (standard deviation) of the land samples inside it.",
        used_for=["Relief (hills, mountains)", "Hill-shading", "Ocean depth"],
    )
    URL, FILE, VINTAGE = URL, FILE, "ETOPO1, 1 arc-minute, sampled every ~9 km"

    def fetch(self, force=False):
        self.download(self.URL, self.FILE, force=force)

    def process(self):
        lat, lon, alt = [], [], []
        with open(self.raw_dir / self.FILE, newline="") as f:
            rows = csv.reader(f)
            next(rows), next(rows)  # header + units
            for la, lo, al in rows:
                if al == "NaN":
                    continue
                lat.append(round(float(la), 4))
                lon.append(round(float(lo), 4))
                alt.append(int(float(al)))
        return {
            "vintage": self.VINTAGE,
            "_files": [self.FILE],
            "lat": lat,
            "lon": lon,
            "alt": alt,
        }


# Australia: the same ERDDAP dataset and stride, windowed to the AU map rectangle. The Australian Albers box
# (112°E–154°E, 9°S–44.5°S) plus the 200 km margin reaches about 101.8°E–164.9°E and 4.8°S–47.9°S at its corners.
AU_LAT, AU_LON = (-49, -4), (101, 165)


class EtopoAU(Etopo):
    info = SourceInfo(
        id="etopo_au",
        title="ETOPO1 global relief model (Australian window)",
        publisher=Etopo.info.publisher,
        homepage=Etopo.info.homepage,
        license=Etopo.info.license,
        description="Land elevation and ocean depth around Australia, sampled every ~9 km (every 5th point of the "
        "1 arc-minute grid, the same dataset and stride as the US map). Each hex's relief (flat, hills, mountains) "
        "comes from the mean and roughness (standard deviation) of the land samples inside it. Australia's highest "
        "point, Kosciuszko, is 2,228 m.",
        used_for=Etopo.info.used_for,
    )
    URL, FILE = erddap_url(AU_LAT, AU_LON), window_file(AU_LAT, AU_LON)
    VINTAGE = "ETOPO1, 1 arc-minute, sampled every ~9 km (Australian window)"
