"""A small, standard-library GeoTIFF reader for single-band class rasters (e.g. DEA Land Cover from a WCS).

Supports classic TIFF (little- or big-endian; not BigTIFF), one sample per pixel of 8 or 16 bits (unsigned or signed),
strips or tiles, compression none (1), LZW (5) and Deflate (8, 32946), predictor none (1) or horizontal
differencing (2). GeoTIFF georeferencing comes from ModelPixelScale + ModelTiepoint; GDAL's nodata tag is read too.
"""

from __future__ import annotations

import struct
import zlib
from dataclasses import dataclass

# Tag ids
WIDTH, LENGTH, BITS, COMPRESSION, PHOTOMETRIC = 256, 257, 258, 259, 262
STRIP_OFFSETS, SAMPLES, ROWS_PER_STRIP, STRIP_BYTES = 273, 277, 278, 279
PLANAR, PREDICTOR = 284, 317
TILE_WIDTH, TILE_LENGTH, TILE_OFFSETS, TILE_BYTES = 322, 323, 324, 325
SAMPLE_FORMAT = 339
PIXEL_SCALE, TIEPOINT, GDAL_NODATA = 33550, 33922, 42113

# TIFF field type → (struct code, size)
TYPES = {1: ("B", 1), 2: ("c", 1), 3: ("H", 2), 4: ("I", 4), 5: ("II", 8), 6: ("b", 1), 7: ("B", 1),
         8: ("h", 2), 9: ("i", 4), 11: ("f", 4), 12: ("d", 8), 16: ("Q", 8)}

CLEAR, EOI = 256, 257


def lzw_decode(data: bytes) -> bytes:
    """TIFF LZW (MSB-first codes, 9–12 bits, 'early change' as in libtiff)."""
    out = bytearray()
    table: list[bytes] = [bytes([i]) for i in range(256)] + [b"", b""]
    width, pos, nbits = 9, 0, len(data) * 8
    prev: bytes | None = None
    padded = data + b"\0\0\0\0"
    while pos + width <= nbits:
        byte, shift = pos >> 3, pos & 7
        chunk = int.from_bytes(padded[byte:byte + 4], "big")
        code = (chunk >> (32 - shift - width)) & ((1 << width) - 1)
        pos += width
        if code == EOI:
            break
        if code == CLEAR:
            del table[258:]
            width, prev = 9, None
            continue
        if code < len(table):
            entry = table[code]
            if prev is not None:
                table.append(prev + entry[:1])
        elif prev is not None and code == len(table):
            entry = prev + prev[:1]
            table.append(entry)
        else:
            raise ValueError(f"LZW: bad code {code} (table size {len(table)})")
        out += entry
        prev = entry
        if len(table) >= (1 << width) - 1 and width < 12:
            width += 1
    return bytes(out)


def decompress(data: bytes, compression: int) -> bytes:
    if compression == 1:
        return data
    if compression == 5:
        return lzw_decode(data)
    if compression in (8, 32946):
        return zlib.decompress(data)
    raise ValueError(f"unsupported TIFF compression {compression} (supported: none, LZW, Deflate)")


@dataclass
class Raster:
    width: int
    height: int
    bits: int
    data: list[int]  # row-major, width × height
    pixel_scale: tuple[float, float] | None  # (dx, dy) in CRS units, dy positive (rows go down = south)
    tiepoint: tuple[float, float] | None  # CRS (x, y) of the top-left corner of pixel (0, 0)
    nodata: int | None
    compression: int

    def value(self, col: int, row: int) -> int:
        return self.data[row * self.width + col]

    def pixel_centre(self, col: int, row: int) -> tuple[float, float]:
        (dx, dy), (x0, y0) = self.pixel_scale, self.tiepoint
        return x0 + (col + 0.5) * dx, y0 - (row + 0.5) * dy


def _read_ifd(b: bytes, end: str, off: int) -> dict[int, tuple]:
    (n,) = struct.unpack_from(end + "H", b, off)
    tags = {}
    for k in range(n):
        tag, typ, count, raw = struct.unpack_from(end + "HHI4s", b, off + 2 + 12 * k)
        if typ not in TYPES:
            continue
        code, size = TYPES[typ]
        total = size * count
        src = raw if total <= 4 else b[struct.unpack(end + "I", raw)[0]:][:total]
        if typ == 2:
            tags[tag] = (src[:count].rstrip(b"\0").decode("latin-1"),)
        elif typ == 5:
            v = struct.unpack(end + "I" * (2 * count), src[:total])
            tags[tag] = tuple(v[i] / v[i + 1] for i in range(0, len(v), 2))
        else:
            tags[tag] = struct.unpack(end + code * count, src[:total])
    return tags


def read_tiff(b: bytes) -> Raster:
    """Decode the first image of a TIFF file (bytes)."""
    if b[:2] == b"II":
        end = "<"
    elif b[:2] == b"MM":
        end = ">"
    else:
        raise ValueError("not a TIFF file")
    magic, ifd = struct.unpack_from(end + "HI", b, 2)
    if magic != 42:
        raise ValueError(f"unsupported TIFF variant (magic {magic}; BigTIFF is 43)")
    t = _read_ifd(b, end, ifd)
    width, height = t[WIDTH][0], t[LENGTH][0]
    bits = t.get(BITS, (1,))[0]
    samples = t.get(SAMPLES, (1,))[0]
    comp = t.get(COMPRESSION, (1,))[0]
    pred = t.get(PREDICTOR, (1,))[0]
    fmt = t.get(SAMPLE_FORMAT, (1,))[0]
    if samples != 1 or bits not in (8, 16) or fmt not in (1, 2):
        raise ValueError(f"only single-band 8/16-bit integer rasters are supported (samples {samples}, bits {bits}, format {fmt})")
    if pred not in (1, 2):
        raise ValueError(f"unsupported predictor {pred}")
    nbytes = bits // 8
    unpack = (lambda raw: list(raw)) if nbytes == 1 else (
        lambda raw: list(struct.unpack(f"{end}{len(raw) // 2}H", raw[: len(raw) // 2 * 2])))
    mask = (1 << bits) - 1

    def undo_predictor(vals: list[int], w: int) -> list[int]:
        if pred == 2:
            for r0 in range(0, len(vals), w):
                for i in range(r0 + 1, min(r0 + w, len(vals))):
                    vals[i] = (vals[i] + vals[i - 1]) & mask
        return vals

    data = [0] * (width * height)
    if TILE_OFFSETS in t:
        tw, th = t[TILE_WIDTH][0], t[TILE_LENGTH][0]
        across = (width + tw - 1) // tw
        for k, (o, n) in enumerate(zip(t[TILE_OFFSETS], t[TILE_BYTES])):
            vals = undo_predictor(unpack(decompress(b[o:o + n], comp)), tw)
            c0, r0 = (k % across) * tw, (k // across) * th
            for r in range(min(th, height - r0)):
                w = min(tw, width - c0)
                data[(r0 + r) * width + c0:(r0 + r) * width + c0 + w] = vals[r * tw:r * tw + w]
    else:
        rps = t.get(ROWS_PER_STRIP, (height,))[0]
        for k, (o, n) in enumerate(zip(t[STRIP_OFFSETS], t[STRIP_BYTES])):
            vals = undo_predictor(unpack(decompress(b[o:o + n], comp)), width)
            r0 = k * rps
            rows = min(rps, height - r0)
            data[r0 * width:(r0 + rows) * width] = vals[: rows * width]
    if fmt == 2:  # two's-complement signed samples (DEA serves empty tiles as int16)
        half = 1 << (bits - 1)
        data = [v - (1 << bits) if v >= half else v for v in data]
    scale = t.get(PIXEL_SCALE)
    tie = t.get(TIEPOINT)
    nodata = t.get(GDAL_NODATA)
    nd = None
    if nodata:
        try:
            nd = int(float(nodata[0]))
        except ValueError:
            nd = None
    return Raster(
        width=width, height=height, bits=bits, data=data,
        pixel_scale=(scale[0], scale[1]) if scale else None,
        # Tiepoint (i, j, k, x, y, z): raster point (i, j) is CRS (x, y). GDAL writes (0, 0) → top-left corner.
        tiepoint=(tie[3] - tie[0] * scale[0], tie[4] + tie[1] * scale[1]) if tie and scale else None,
        nodata=nd, compression=comp,
    )


def write_tiff(width: int, height: int, values: list[int], *, compression: int = 1, tile: int | None = None,
               pixel_scale=None, tiepoint=None, nodata: int | None = None, predictor: int = 1,
               big_endian: bool = False) -> bytes:
    """Write a minimal 8-bit single-band TIFF (for tests). compression 1 (none) or 8 (Deflate); LZW is not written."""
    end = ">" if big_endian else "<"
    blocks, layout = [], {}
    if tile:
        across, down = (width + tile - 1) // tile, (height + tile - 1) // tile
        for tr in range(down):
            for tc in range(across):
                blk = [0] * (tile * tile)
                for r in range(tile):
                    for c in range(tile):
                        y, x = tr * tile + r, tc * tile + c
                        if y < height and x < width:
                            blk[r * tile + c] = values[y * width + x]
                blocks.append((blk, tile))
    else:
        blocks.append((list(values), width))

    def encode(blk, w):
        if predictor == 2:
            blk = [(v - blk[i - 1]) & 255 if i % w else v for i, v in enumerate(blk)]
        raw = bytes(blk)
        return zlib.compress(raw) if compression == 8 else raw

    payloads = [encode(blk, w) for blk, w in blocks]
    entries = [(WIDTH, 3, [width]), (LENGTH, 3, [height]), (BITS, 3, [8]), (COMPRESSION, 3, [compression]),
               (PHOTOMETRIC, 3, [1]), (SAMPLES, 3, [1]), (PREDICTOR, 3, [predictor])]
    if tile:
        entries += [(TILE_WIDTH, 3, [tile]), (TILE_LENGTH, 3, [tile])]
    if pixel_scale:
        entries.append((PIXEL_SCALE, 12, [pixel_scale[0], pixel_scale[1], 0.0]))
    if tiepoint:
        entries.append((TIEPOINT, 12, [0.0, 0.0, 0.0, tiepoint[0], tiepoint[1], 0.0]))
    if nodata is not None:
        entries.append((GDAL_NODATA, 2, list(f"{nodata}\0".encode())))
    off_tag, cnt_tag = (TILE_OFFSETS, TILE_BYTES) if tile else (STRIP_OFFSETS, STRIP_BYTES)
    if not tile:
        entries.append((ROWS_PER_STRIP, 3, [height]))
    entries += [(off_tag, 4, [0] * len(payloads)), (cnt_tag, 4, [len(p) for p in payloads])]
    entries.sort()
    # Layout: header (8) | IFD | out-of-line values | image data
    ifd_size = 2 + 12 * len(entries) + 4
    extra = bytearray()
    extra_base = 8 + ifd_size
    data_base = None
    codes = {3: "H", 4: "I", 12: "d", 2: "B"}
    sizes = {3: 2, 4: 4, 12: 8, 2: 1}

    def pack_values(typ, vals):
        return struct.pack(end + codes[typ] * len(vals), *vals)

    # First pass to size the extra area (offsets are fixed-size, so sizes don't change).
    extra_len = sum(len(v) * sizes[t] for _, t, v in entries if len(v) * sizes[t] > 4)
    data_base = extra_base + extra_len
    offsets, pos = [], data_base
    for p in payloads:
        offsets.append(pos)
        pos += len(p)
    ifd = bytearray(struct.pack(end + "H", len(entries)))
    for tag, typ, vals in entries:
        if tag == off_tag:
            vals = offsets
        raw = pack_values(typ, vals)
        if len(raw) <= 4:
            ifd += struct.pack(end + "HHI", tag, typ, len(vals)) + raw.ljust(4, b"\0")
        else:
            ifd += struct.pack(end + "HHII", tag, typ, len(vals), extra_base + len(extra))
            extra += raw
    ifd += struct.pack(end + "I", 0)
    head = (b"MM" if big_endian else b"II") + struct.pack(end + "HI", 42, 8)
    return bytes(head + ifd + extra + b"".join(payloads))
