"""Minimal reader for uncompressed 32-bit float GeoTIFFs (what USGS exportImage returns). No libraries needed."""
import struct


def read_f32_tiff(path):
    data = open(path, 'rb').read()
    le = data[:2] == b'II'
    E = '<' if le else '>'
    (ifd,) = struct.unpack(E + 'I', data[4:8])
    (n,) = struct.unpack(E + 'H', data[ifd:ifd + 2])
    tags = {}
    sizes = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8, 16: 8}
    fmts = {1: 'B', 2: 'c', 3: 'H', 4: 'I', 11: 'f', 12: 'd', 16: 'Q'}
    for i in range(n):
        off = ifd + 2 + i * 12
        tag, typ, cnt = struct.unpack(E + 'HHI', data[off:off + 8])
        size = sizes.get(typ, 1) * cnt
        raw = data[off + 8:off + 12] if size <= 4 else data[struct.unpack(E + 'I', data[off + 8:off + 12])[0]:][:size]
        if typ in fmts and typ != 2:
            tags[tag] = struct.unpack(E + fmts[typ] * cnt, raw[:sizes[typ] * cnt])
    w, h = tags[256][0], tags[257][0]
    if tags.get(259, (1,))[0] != 1:
        raise ValueError('compressed TIFF not supported')
    if 322 in tags:  # tiled
        tw, th = tags[322][0], tags[323][0]
        offs, counts = tags[324], tags[325]
        grid = [[None] * w for _ in range(h)]
        across = (w + tw - 1) // tw
        for t, (o, c) in enumerate(zip(offs, counts)):
            ty, tx = divmod(t, across)
            vals = struct.unpack(E + 'f' * (c // 4), data[o:o + c])
            for r in range(th):
                for col in range(tw):
                    y, x = ty * th + r, tx * tw + col
                    if y < h and x < w:
                        grid[y][x] = vals[r * tw + col]
        return grid
    offs, counts = tags[273], tags[279]
    buf = b''.join(data[o:o + c] for o, c in zip(offs, counts))
    vals = struct.unpack(E + 'f' * (w * h), buf[:w * h * 4])
    return [list(vals[r * w:(r + 1) * w]) for r in range(h)]
