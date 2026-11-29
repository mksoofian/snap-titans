"""
parts_analyse: measure a Tripo model's loose shells in the game vehicle frame (whole-vehicle scale) and say which
module box holds each shell's centre.
  Blender -b --python tools/blender/parts_analyse.py -- <id> [lowpoly|full]
Writes .work/round2/parts/analyse-<id>-<which>.json and prints a summary.
"""
import bpy, sys, json, os
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import parts_lib as L

argv = sys.argv[sys.argv.index("--") + 1:]
mid = argv[0]; which = argv[1] if len(argv) > 1 else "lowpoly"
o = L.import_model(mid, which)
L.to_game_frame(o, mid)
co, tv, tp = L.mesh_arrays(o)
lab, nc = L.components(co, list(tv))
boxes = L.load_boxes(mid)["modules"]
area = np.linalg.norm(np.cross(co[tv[:, 1]] - co[tv[:, 0]], co[tv[:, 2]] - co[tv[:, 0]]), axis=1) / 2
out = []
for c in range(nc):
    f = np.where(lab == c)[0]
    vs = np.unique(tv[f].ravel())
    p = co[vs]
    lo, hi = p.min(0), p.max(0)
    cen = (area[f, None] * co[tv[f]].mean(1)).sum(0) / max(area[f].sum(), 1e-9)
    hold = [b["node"] for b in boxes if L.in_box(cen[None], b)[0]]
    frac = {b["node"]: float(L.in_box(p, b, 0.05).mean()) for b in boxes}
    best = max(frac, key=frac.get)
    out.append({"c": c, "tris": int(len(f)), "area": float(area[f].sum()), "lo": lo.round(2).tolist(), "hi": hi.round(2).tolist(),
                "cen": cen.round(2).tolist(), "centre_in": hold, "most_in": best, "most_frac": round(frac[best], 2)})
out.sort(key=lambda r: -r["tris"])
tot = len(tv)
print(f"ANALYSE {mid} {which}: {tot} tris, {len(co)} verts, {nc} shells")
print("  size", (co.max(0) - co.min(0)).round(2).tolist())
for r in out[:40]:
    print(f"  shell {r['c']:4d} tris {r['tris']:6d} ({100*r['tris']/tot:5.1f}%) lo {r['lo']} hi {r['hi']} centre {r['centre_in']} most {r['most_in']} {r['most_frac']}")
small = [r for r in out if r["tris"] < 50]
print(f"  shells under 50 tris: {len(small)} ({sum(r['tris'] for r in small)} tris)")
json.dump({"id": mid, "which": which, "tris": tot, "shells": out}, open(f"{L.SCRATCH}/analyse-{mid}-{which}.json", "w"), indent=0)
