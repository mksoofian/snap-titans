#!/usr/bin/env python3
"""Build a 2x2 four-view sheet from cells of several sheets (all the same pixel size).

usage: python3 -I tools/swap_view.py <base.png> <out.png> front=<sheet.png> [back=...] [left=...] [right=...]

Every cell not named is taken from <base.png>. Layout (Snap Titans convention): top-left FRONT, top-right BACK,
bottom-left LEFT, bottom-right RIGHT. Cells are copied pixel for pixel, no rescale: cut_4view.py matches the
view sizes afterwards. Standard library only (sips converts PNG <-> BMP).
"""
import os, struct, subprocess, sys, tempfile


def read_bmp(path):
    b = open(path, 'rb').read()
    off = struct.unpack_from('<I', b, 10)[0]
    w, h = struct.unpack_from('<ii', b, 18)
    bpp = struct.unpack_from('<H', b, 28)[0]
    if bpp not in (24, 32):
        raise SystemExit(f'unsupported BMP depth {bpp}')
    flip = h > 0
    h = abs(h)
    px = bpp // 8
    stride = ((w * px) + 3) & ~3
    rows = []
    for y in range(h):
        sy = h - 1 - y if flip else y
        r = b[off + sy * stride: off + sy * stride + w * px]
        rows.append(bytearray(b''.join(r[i * px:i * px + 3] for i in range(w))) if px == 4 else bytearray(r))
    return w, h, rows  # rows of BGR bytes, top to bottom


def write_bmp(path, w, h, rows):
    stride = (w * 3 + 3) & ~3
    pad = b'\0' * (stride - w * 3)
    data = b''.join(bytes(rows[y]) + pad for y in range(h - 1, -1, -1))
    hdr = b'BM' + struct.pack('<IHHI', 54 + len(data), 0, 0, 54)
    dib = struct.pack('<IiiHHIIiiII', 40, w, h, 1, 24, 0, len(data), 2835, 2835, 0, 0)
    open(path, 'wb').write(hdr + dib + data)


def load(png, tmp, tag):
    bmp = os.path.join(tmp, tag + '.bmp')
    subprocess.run(['sips', '-s', 'format', 'bmp', png, '--out', bmp], check=True, capture_output=True)
    return read_bmp(bmp)


def main():
    a = sys.argv[1:]
    if len(a) < 3:
        print(__doc__)
        sys.exit(1)
    base, out = a[0], a[1]
    cells = {'front': (0, 0), 'back': (1, 0), 'left': (0, 1), 'right': (1, 1)}
    tmp = tempfile.mkdtemp()
    W, H, rows = load(base, tmp, 'base')
    cw, ch = W // 2, H // 2
    for i, spec in enumerate(a[2:]):
        name, src = spec.split('=', 1)
        if name not in cells:
            raise SystemExit(f'unknown view {name}')
        w2, h2, r2 = load(src, tmp, f's{i}')
        if (w2, h2) != (W, H):
            raise SystemExit(f'{src} is {w2}x{h2}, base is {W}x{H}')
        cx, cy = cells[name]
        for y in range(cy * ch, cy * ch + ch):
            rows[y][cx * cw * 3:(cx * cw + cw) * 3] = r2[y][cx * cw * 3:(cx * cw + cw) * 3]
        print(f'{name} <- {src}')
    ob = os.path.join(tmp, 'out.bmp')
    write_bmp(ob, W, H, rows)
    subprocess.run(['sips', '-s', 'format', 'png', ob, '--out', out], check=True, capture_output=True)
    print('wrote', out)


if __name__ == '__main__':
    main()
