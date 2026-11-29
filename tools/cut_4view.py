#!/usr/bin/env python3
"""Cut a 2x2 four-view sheet into the four square views Tripo "Multi-views to 3D" takes.

usage: python3 -I tools/cut_4view.py <sheet.png> <out_dir> [--size 1024] [--margin 0.08] [--thresh 26] [--no-match]

Sheet layout (Snap Titans convention): top-left FRONT, top-right BACK, bottom-left LEFT side (nose to the
viewer's left), bottom-right RIGHT side (nose to the viewer's right). Writes front.png, left.png, right.png,
back.png (Tripo slot order) plus report.json with each view's box in sheet pixels.

Each view is rescaled so all four have the same height, front and back the same width, and left and right the
same length (report.json lists the factors; --no-match keeps the sheet's own scale). Every view sits on the same
ground line in its square. Standard library only:
sips converts PNG <-> BMP. No system Python packages needed.
"""
import json, os, struct, subprocess, sys, tempfile


def read_bmp(path):
    b = open(path, 'rb').read()
    off = struct.unpack_from('<I', b, 10)[0]
    w, h = struct.unpack_from('<ii', b, 18)
    bpp = struct.unpack_from('<H', b, 28)[0]
    if bpp not in (24, 32):
        raise SystemExit(f'unsupported BMP depth {bpp}')
    flip = h > 0
    h = abs(h)
    stride = ((w * bpp // 8) + 3) & ~3
    px = bpp // 8
    rows = []
    for y in range(h):
        sy = h - 1 - y if flip else y
        r = b[off + sy * stride: off + sy * stride + w * px]
        rows.append([(r[i * px + 2], r[i * px + 1], r[i * px]) for i in range(w)])
    return w, h, rows


def write_bmp(path, w, h, rows):
    stride = (w * 3 + 3) & ~3
    data = bytearray()
    for y in range(h - 1, -1, -1):
        line = bytearray()
        for (r, g, bl) in rows[y]:
            line += bytes((bl, g, r))
        line += b'\0' * (stride - w * 3)
        data += line
    hdr = b'BM' + struct.pack('<IHHI', 54 + len(data), 0, 0, 54)
    dib = struct.pack('<IiiHHIIiiII', 40, w, h, 1, 24, 0, len(data), 2835, 2835, 0, 0)
    open(path, 'wb').write(hdr + dib + data)


def median(vals):
    s = sorted(vals)
    return s[len(s) // 2]


def main():
    a = sys.argv[1:]
    if len(a) < 2:
        print(__doc__)
        sys.exit(1)
    sheet, out = a[0], a[1]
    opt = lambda k, d: type(d)(a[a.index(k) + 1]) if k in a else d
    size, margin, thresh = opt('--size', 1024), opt('--margin', 0.08), opt('--thresh', 26)
    match = '--no-match' not in a
    os.makedirs(out, exist_ok=True)
    tmp = tempfile.mkdtemp()
    bmp = os.path.join(tmp, 's.bmp')
    subprocess.run(['sips', '-s', 'format', 'bmp', sheet, '--out', bmp], check=True, capture_output=True)
    W, H, px = read_bmp(bmp)
    cw, ch = W // 2, H // 2
    cells = {'front': (0, 0), 'back': (1, 0), 'left': (0, 1), 'right': (1, 1)}
    boxes, bgs = {}, {}
    for name, (cx, cy) in cells.items():
        x0, y0 = cx * cw, cy * ch
        # background = median of a 6 px frame around the cell
        frame = [px[y][x] for y in range(y0, y0 + ch) for x in (x0 + 2, x0 + cw - 3)] + \
                [px[y][x] for y in (y0 + 2, y0 + ch - 3) for x in range(x0, x0 + cw)]
        bg = tuple(median([p[i] for p in frame]) for i in range(3))
        bgs[name] = bg
        cols, rowsc = [0] * cw, [0] * ch
        for y in range(ch):
            row = px[y0 + y]
            for x in range(cw):
                p = row[x0 + x]
                if max(abs(p[0] - bg[0]), abs(p[1] - bg[1]), abs(p[2] - bg[2])) > thresh:
                    cols[x] += 1
                    rowsc[y] += 1
        xs = [i for i, c in enumerate(cols) if c > 2]
        ys = [i for i, c in enumerate(rowsc) if c > 2]
        if not xs or not ys:
            raise SystemExit(f'{name}: nothing found in its cell')
        boxes[name] = {'x0': x0 + xs[0], 'x1': x0 + xs[-1] + 1, 'y0': y0 + ys[0], 'y1': y0 + ys[-1] + 1,
                       'touches_edge': xs[0] <= 1 or ys[0] <= 1 or xs[-1] >= cw - 2 or ys[-1] >= ch - 2}
    # Orthographic views must share one height, and front/back one width, left/right one length. Image models
    # drift by a few percent, so each view gets its own crop size: ky from its height, kx from its pair's width.
    hs = {n: bx['y1'] - bx['y0'] for n, bx in boxes.items()}
    ws = {n: bx['x1'] - bx['x0'] for n, bx in boxes.items()}
    href = min(hs.values())
    ky = {n: hs[n] / href for n in boxes}
    wn = {n: ws[n] / ky[n] for n in boxes}
    target = {'front': (wn['front'] + wn['back']) / 2, 'back': (wn['front'] + wn['back']) / 2,
              'left': (wn['left'] + wn['right']) / 2, 'right': (wn['left'] + wn['right']) / 2}
    kx = {n: ws[n] / target[n] for n in boxes}
    if not match:
        ky = {n: 1.0 for n in boxes}; kx = dict(ky); href = max(hs.values()); target = dict(ws)
    span = max(max(target.values()), href)
    side = span * (1 + 2 * margin)
    ground = (side + href) / 2  # same ground line in every square; the views are centred vertically
    report = {'sheet': sheet, 'size': [W, H], 'side_px': round(side), 'match': bool(match), 'views': {}}
    for name, b in boxes.items():
        bg = bgs[name]
        cw_i, ch_i = int(round(side * kx[name])), int(round(side * ky[name]))
        cx = (b['x0'] + b['x1']) // 2
        left, top = cx - cw_i // 2, b['y1'] - int(round(ground * ky[name]))
        rows = []
        for y in range(top, top + ch_i):
            line = []
            for x in range(left, left + cw_i):
                inside = 0 <= x < W and 0 <= y < H and (x // cw, y // ch) == cells[name]
                line.append(px[y][x] if inside else bg)
            rows.append(line)
        tb = os.path.join(tmp, name + '.bmp')
        write_bmp(tb, cw_i, ch_i, rows)
        dst = os.path.join(out, name + '.png')
        subprocess.run(['sips', '-s', 'format', 'png', '-z', str(size), str(size), tb, '--out', dst], check=True, capture_output=True)
        report['views'][name] = {**b, 'w': b['x1'] - b['x0'], 'h': b['y1'] - b['y0'], 'bg': bg,
                                 'scale_x': round(1 / kx[name], 4), 'scale_y': round(1 / ky[name], 4)}
    v = report['views']
    report['checks'] = {
        'height_spread_pct': round(100 * (max(x['h'] for x in v.values()) / min(x['h'] for x in v.values()) - 1), 2),
        'front_vs_back_width_pct': round(100 * (v['front']['w'] / v['back']['w'] - 1), 2),
        'left_vs_right_length_pct': round(100 * (v['left']['w'] / v['right']['w'] - 1), 2),
        'any_touches_edge': any(x['touches_edge'] for x in v.values()),
    }
    json.dump(report, open(os.path.join(out, 'report.json'), 'w'), indent=1)
    print(json.dumps(report['checks']))


if __name__ == '__main__':
    main()
