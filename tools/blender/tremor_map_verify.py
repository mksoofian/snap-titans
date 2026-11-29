import bpy, sys, os, glob, json
import numpy as np
M = sys.argv[sys.argv.index("--") + 1]
bad = []; rows = []
def stat(p):
    im = bpy.data.images.load(p); im.colorspace_settings.name = "Non-Color"
    w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(h, w, 4)[..., :3]
    bpy.data.images.remove(im)
    return w, h, a
exp = {"ctx": (512, 512, 86), "iso": (512, 512, 86)}
for d in ("ctx", "iso"):
    fs = sorted(glob.glob(f"{M}/{d}/part_*.png")); print(d, len(fs))
    for p in fs:
        w, h, a = stat(p); sd = float(a.std()); nb = float((np.abs(a - a[0, 0]).max(-1) > 0.06).mean())
        if (w, h) != (512, 512) or sd < 0.02 or nb < 0.01: bad.append((p, w, h, sd, nb))
        if d == "ctx":
            r, g, b = a[..., 0], a[..., 1], a[..., 2]
            n = int(((r > 0.45) & (g > 0.2 * r) & (g < 0.68 * r) & (b < 0.3 * r)).sum())
            if n < 300: bad.append((p, "orange", n))
fs = sorted(glob.glob(f"{M}/overview/*.png")); print("overview", len(fs))
for p in fs:
    w, h, a = stat(p); sd = float(a.std()); nb = float((np.abs(a - a[0, 0]).max(-1) > 0.06).mean())
    print(os.path.basename(p), w, h, round(sd, 3), round(nb, 3))
    if (w, h) != (1400, 1000) or sd < 0.05: bad.append((p, w, h, sd))
fs = sorted(glob.glob(f"{M}/sheets/*.png")); print("sheets", len(fs))
for p in fs:
    w, h, a = stat(p); sd = float(a.std()); print(os.path.basename(p), w, h, round(sd, 3))
    if w > 2000 or h > 1700 or sd < 0.03: bad.append((p, w, h, sd))
print("BAD", bad)
