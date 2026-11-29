"""Identification renders for the segmented Tremor GLB (86 parts). One Blender run does everything.

nice -n 10 /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
    --python tools/blender/tremor_map.py -- <model.glb> <out_dir> [--stages stats,iso,ctx,overview] [--parts 0,5,9] [--force]

All numbers written use glTF axes: gltf (x, y, z) = blender (X, Z, -Y).
"""
import bpy, sys, os, json, math, random, colorsys, time
import numpy as np
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
glb, OUT = argv[0], argv[1]
stages = "stats,iso,ctx,overview"
only = None
force = "--force" in argv
if "--stages" in argv: stages = argv[argv.index("--stages") + 1]
if "--parts" in argv: only = [int(x) for x in argv[argv.index("--parts") + 1].split(",")]
stages = stages.split(",")
for d in ("ctx", "iso", "overview"):
    os.makedirs(os.path.join(OUT, d), exist_ok=True)
T0 = time.time()
def log(*a): print("[map %6.1fs]" % (time.time() - T0), *a, flush=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
sc = bpy.context.scene
parts = {}
for o in list(sc.objects):
    if o.type == "MESH" and o.name.startswith("tripo_part_"):
        parts[int(o.name.split("_")[-1].split(".")[0])] = o
    else:
        bpy.data.objects.remove(o)
N = len(parts)
log("imported", N, "parts")
assert N == 86, N
bpy.context.view_layer.update()

def b2g(v): return (float(v[0]), float(v[2]), float(-v[1]))
def g2b(v): return Vector((v[0], -v[2], v[1]))
def srgb2lin(c): return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
def hex2lin(h):
    r, g, b = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (srgb2lin(r), srgb2lin(g), srgb2lin(b), 1.0)

# ---------------- geometry stats ----------------
geo = {}      # i -> dict
vsub = {}     # i -> sample of vertices in blender coords (for framing)
rng = np.random.default_rng(12345)
parts_json = {p["name"]: p for p in json.load(open(os.path.join(os.path.dirname(glb), "parts.json")))["parts"]}
for i in range(N):
    o = parts[i]; me = o.data
    me.calc_loop_triangles()
    nT = len(me.loop_triangles); nv = len(me.vertices)
    co = np.empty(nv * 3, np.float64); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    mw = np.array(o.matrix_world)
    co = co @ mw[:3, :3].T + mw[:3, 3]
    vsub[i] = co[rng.choice(nv, min(nv, 20000), replace=False)]
    g = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)
    tv = np.empty(nT * 3, np.int32); me.loop_triangles.foreach_get("vertices", tv); tv = tv.reshape(-1, 3)
    tl = np.empty(nT * 3, np.int32); me.loop_triangles.foreach_get("loops", tl); tl = tl.reshape(-1, 3)
    p0, p1, p2 = g[tv[:, 0]], g[tv[:, 1]], g[tv[:, 2]]
    area = 0.5 * np.linalg.norm(np.cross(p1 - p0, p2 - p0), axis=1)
    cen = (p0 + p1 + p2) / 3
    A = float(area.sum())
    centroid = (area[:, None] * cen).sum(0) / max(A, 1e-12)
    geo[i] = dict(name=o.name, tris=nT, bbox_min=g.min(0), bbox_max=g.max(0), centroid=centroid, area=A, tv=tv, tl=tl)
    pj = parts_json.get(o.name)
    if pj:
        dmin = float(np.abs(np.array(pj["min"]) - g.min(0)).max()); dmax = float(np.abs(np.array(pj["max"]) - g.max(0)).max())
        geo[i]["xcheck"] = max(dmin, dmax)
        if pj["tris"] != nT or max(dmin, dmax) > 0.002:
            log("CROSS-CHECK MISMATCH", o.name, pj["tris"], nT, dmin, dmax)
allmin = np.min([geo[i]["bbox_min"] for i in range(N)], 0); allmax = np.max([geo[i]["bbox_max"] for i in range(N)], 0)
log("model bbox (gltf)", allmin.round(4), allmax.round(4), "total tris", sum(geo[i]["tris"] for i in range(N)))
log("max cross-check deviation vs parts.json", max(geo[i].get("xcheck", 0) for i in range(N)))

def r4(a): return [round(float(x), 4) for x in a]
STATS_PATH = os.path.join(OUT, "parts_stats.json")

def base_image(o):
    mat = o.material_slots[0].material if o.material_slots else None
    if not mat or not mat.node_tree: return None, None
    nt = mat.node_tree
    pr = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if pr:
        stack = [l.from_node for l in pr.inputs["Base Color"].links]
        while stack:
            n = stack.pop()
            if n.type == "TEX_IMAGE" and n.image: return n.image, None
            for inp in n.inputs:
                stack += [l.from_node for l in inp.links]
        return None, tuple(pr.inputs["Base Color"].default_value[:3])
    return None, None

def color_class(rgb):
    r, g, b = [c / 255 for c in rgb]
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    h *= 360
    if v < 0.26: return "dark"
    if s < 0.22: return "steel"
    if s >= 0.35 and (h < 18 or h > 340): return "red"
    if s >= 0.35 and 30 <= h <= 65: return "gold"
    return "other"

def compute_stats():
    out = []
    for i in range(N):
        gd = geo[i]; o = parts[i]
        img, flat = base_image(o)
        mean = None; note = "texture"
        if img is not None:
            w, h = img.size
            old = img.colorspace_settings.name
            img.colorspace_settings.name = "Non-Color"
            px = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(h, w, 4)
            img.colorspace_settings.name = old
            me = o.data; uvl = me.uv_layers.active
            uv = np.empty(len(me.loops) * 2, np.float32); uvl.data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
            nT = gd["tris"]
            idx = np.random.default_rng(i).choice(nT, min(nT, 3000), replace=False)
            tl = gd["tl"][idx]
            uc = uv[tl].mean(1)
            xs = np.clip(np.floor((uc[:, 0] % 1.0) * w).astype(int), 0, w - 1)
            ys = np.clip(np.floor((uc[:, 1] % 1.0) * h).astype(int), 0, h - 1)
            mean = px[ys, xs, :3].mean(0) * 255
        elif flat is not None:
            mean = np.array([srgb2lin(0) for _ in range(3)]); mean = np.array([255 * (c ** (1 / 2.2)) for c in flat]); note = "material_factor"
        else:
            mean = np.array([128, 128, 128.]); note = "none"
        out.append(dict(name=gd["name"], tris=gd["tris"], bbox_min=r4(gd["bbox_min"]), bbox_max=r4(gd["bbox_max"]),
                        centroid=r4(gd["centroid"]), area=round(gd["area"], 5),
                        mean_color=[int(round(c)) for c in mean], color_class=color_class(mean), color_source=note,
                        xcheck_dev=round(gd.get("xcheck", 0), 5)))
    return out

def load_stats():
    return json.load(open(STATS_PATH))

def save_stats(st):
    json.dump(st, open(STATS_PATH, "w"), indent=1)

if "stats" in stages or not os.path.exists(STATS_PATH):
    stats = compute_stats(); save_stats(stats)
    from collections import Counter
    log("stats written", Counter(s["color_class"] for s in stats))
else:
    stats = load_stats()

# ---------------- render setup ----------------
sc.render.engine = "BLENDER_WORKBENCH"
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGB"
sc.render.resolution_percentage = 100
sc.display.render_aa = "8"
sc.view_settings.view_transform = "Standard"
sh = sc.display.shading
sh.show_shadows = False; sh.show_specular_highlight = False
sh.background_type = "WORLD"
world = bpy.data.worlds.new("w"); sc.world = world; world.color = (0.012, 0.012, 0.014)
cam_d = bpy.data.cameras.new("cam"); cam_d.type = "ORTHO"; cam_d.clip_start = 0.001; cam_d.clip_end = 50
cam = bpy.data.objects.new("cam", cam_d); sc.collection.objects.link(cam); sc.camera = cam

def set_cam(dir_g, pts_b, W, H, margin=1.08, fixed_span=None, center_b=None):
    """Orthographic camera looking at the points from direction dir_g (glTF axes, pointing target->camera)."""
    d = g2b(dir_g).normalized()
    f = -d
    upref = Vector((0, 0, 1)) if abs(d.z) < 0.98 else Vector((0, -1, 0))
    right = f.cross(upref).normalized(); up = right.cross(f).normalized()
    R = pts_b @ np.array(right); U = pts_b @ np.array(up)
    if center_b is not None:
        mr, mu = float(np.dot(center_b, right)), float(np.dot(center_b, up))
    else:
        mr, mu = (R.min() + R.max()) / 2, (U.min() + U.max()) / 2
    wR, hU = float(R.max() - R.min()), float(U.max() - U.min())
    if W >= H: span = max(wR * margin, hU * margin * W / H)
    else: span = max(wR * margin * H / W, hU * margin)
    if fixed_span: span = fixed_span
    loc = right * mr + up * mu + d * 5.0
    M = Matrix((right, up, -f)).transposed().to_4x4()
    cam.matrix_world = Matrix.Translation(loc) @ M
    cam_d.ortho_scale = span
    sc.render.resolution_x, sc.render.resolution_y = W, H
    return right, up, span

def corners_b(lo, hi):
    return np.array([[x, -z, y] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])

ALL_CORNERS = corners_b(allmin, allmax)

def shade(mode):
    if mode == "ctx":
        sh.light = "STUDIO"; sh.color_type = "OBJECT"; sh.show_cavity = True; sh.cavity_type = "BOTH"; sh.show_object_outline = True
    elif mode == "iso":
        sh.light = "STUDIO"; sh.color_type = "TEXTURE"; sh.show_cavity = True; sh.cavity_type = "BOTH"; sh.show_object_outline = True
    elif mode == "flat":
        sh.light = "FLAT"; sh.color_type = "OBJECT"; sh.show_cavity = False; sh.show_object_outline = True
    elif mode == "tex":
        sh.light = "STUDIO"; sh.color_type = "TEXTURE"; sh.show_cavity = False; sh.show_object_outline = True

def shoot(path):
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)

def raw_pixels(path):
    im = bpy.data.images.load(path)
    im.colorspace_settings.name = "Non-Color"
    w, h = im.size
    a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[:, :, :3]

def orange_count(path):
    a = raw_pixels(path)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    m = (r > 0.45) & (g > 0.2 * r) & (g < 0.68 * r) & (b < 0.3 * r)
    return int(m.sum())

# ---------------- iso ----------------
def default_dir(c, bmax):
    sx = 1.0 if c[0] >= 0 else -1.0
    sz = 1.0 if c[2] >= 0 else -1.0
    below = bmax[1] < 0.08
    return Vector((sx, -0.8 if below else 0.8, sz)).normalized()

def set_visible(ids):
    s = set(ids)
    for i, o in parts.items():
        o.hide_render = i not in s; o.hide_viewport = i not in s

if "iso" in stages:
    shade("iso")
    sh.show_cavity = True
    for i in (only if only is not None else range(N)):
        path = os.path.join(OUT, "iso", "part_%02d.png" % i)
        if os.path.exists(path) and not force: continue
        set_visible([i])
        st = stats[i]
        d = default_dir(st["centroid"], st["bbox_max"])
        set_cam(d, vsub[i], 512, 512, margin=1.15)
        shoot(path)
    log("iso done")

# ---------------- ctx ----------------
GREY = hex2lin("#B8B8B8"); ORANGE = hex2lin("#FF6A00")
for o in parts.values(): o.color = GREY

def ctx_render(i, d, path, hide=(), zoom=False):
    set_visible([k for k in range(N) if k not in hide])
    for k, o in parts.items(): o.color = ORANGE if k == i else GREY
    if zoom:
        pc = corners_b(geo[i]["bbox_min"], geo[i]["bbox_max"])
        set_cam(d, pc, 512, 512, margin=2.2, center_b=pc.mean(0))
    else:
        set_cam(d, ALL_CORNERS, 512, 512, margin=1.08)
    shoot(path)
    return orange_count(path)

def occluders(i, d):
    """parts in front of part i (along camera direction) whose screen footprint overlaps part i's."""
    db = g2b(d).normalized(); f = -db
    upref = Vector((0, 0, 1)) if abs(db.z) < 0.98 else Vector((0, -1, 0))
    right = f.cross(upref).normalized(); up = right.cross(f).normalized()
    def foot(k):
        pc = corners_b(geo[k]["bbox_min"], geo[k]["bbox_max"])
        return pc @ np.array(right), pc @ np.array(up), pc @ np.array(db)
    r0, u0, d0 = foot(i)
    depth_i = float(np.dot(g2b(geo[i]["centroid"]), db))
    res = []
    for k in range(N):
        if k == i: continue
        r, u, dd = foot(k)
        if r.max() < r0.min() or r.min() > r0.max() or u.max() < u0.min() or u.min() > u0.max(): continue
        if float(np.dot(g2b(geo[k]["centroid"]), db)) > depth_i: res.append(k)
    return res

CAND = []
for ey in (0.8, 0.25, -0.8):
    for ex, ez in ((1, 1), (1, -1), (-1, 1), (-1, -1), (1, 0), (-1, 0), (0, 1), (0, -1)):
        CAND.append((ex, ey, ez))
CAND += [(0.001, 1, 0.001), (0.001, -1, 0.001)]
MIN_PX = 300

if "ctx" in stages:
    shade("ctx")
    for n_done, i in enumerate(only if only is not None else range(N)):
        path = os.path.join(OUT, "ctx", "part_%02d.png" % i)
        s = stats[i]
        if os.path.exists(path) and not force and "ctx_mode" in s: continue
        d0 = default_dir(s["centroid"], s["bbox_max"])
        d0t = tuple(round(x, 3) for x in d0)
        mode = "default"; used = d0; hidden = []
        cnt = ctx_render(i, d0, path)
        if cnt < MIN_PX:
            ranked = [(cnt, d0t)]
            for c in CAND:
                dv = Vector(c).normalized()
                ranked.append((ctx_render(i, dv, path), tuple(round(x, 3) for x in dv)))
            ranked.sort(reverse=True)
            best_cnt, best_d = ranked[0]
            if best_cnt >= MIN_PX:
                mode = "alt_view"; used = Vector(best_d)
            else:
                # hide parts in front of it
                best = (-1, None, None)
                for cnt_, dd in ranked[:4]:
                    dv = Vector(dd)
                    hid = occluders(i, dv)
                    c2 = ctx_render(i, dv, path, hide=hid)
                    if c2 > best[0]: best = (c2, dv, hid)
                best_cnt, used, hidden = best
                mode = "hide_front"
                if best_cnt < MIN_PX:
                    best_cnt = ctx_render(i, used, path, hide=hidden, zoom=True)
                    mode = "zoom_hide_front"
            cnt = ctx_render(i, used, path, hide=hidden, zoom=(mode == "zoom_hide_front"))
        s["ctx_mode"] = mode
        s["ctx_dir"] = [round(float(x), 3) for x in used]
        s["ctx_orange_px"] = cnt
        s["ctx_hidden"] = hidden
        log("ctx", i, mode, cnt)
        if n_done % 10 == 0: save_stats(stats)
    save_stats(stats)
    log("ctx done")

# ---------------- overview ----------------
def palette():
    cols = []
    for i in range(N):
        h = (i * 0.61803398875) % 1.0
        v = (0.97, 0.72, 0.85)[i % 3]
        s = (0.90, 0.60, 0.95, 0.72)[(i // 3) % 4]
        r, g, b = colorsys.hsv_to_rgb(h, s, v)
        cols.append("#%02X%02X%02X" % (round(r * 255), round(g * 255), round(b * 255)))
    return cols

if "overview" in stages:
    pal = palette()
    legend = {parts[i].name: pal[i] for i in range(N)}
    json.dump(legend, open(os.path.join(OUT, "overview", "legend.json"), "w"), indent=1)
    rgbs = np.array([[int(h[k:k + 2], 16) for k in (1, 3, 5)] for h in pal], float)
    dm = np.linalg.norm(rgbs[:, None] - rgbs[None], axis=2); np.fill_diagonal(dm, 999)
    log("palette min pair dist", dm.min(), "min neighbour dist", min(dm[i, i + 1] for i in range(N - 1)))
    for i, o in parts.items(): o.color = hex2lin(pal[i])
    set_visible(range(N))
    views = {"front": (0, 0.0, 1), "back": (0, 0.0, -1), "left": (1, 0, 0), "right": (-1, 0, 0),
             "top": (0, 1, 0), "bottom": (0, -1, 0), "threeq_front_left": (1, 0.55, 1), "threeq_rear_right": (-1, 0.55, -1)}
    shade("flat")
    for name, d in views.items():
        set_cam(Vector(d).normalized(), ALL_CORNERS, 1400, 1000, margin=1.06)
        shoot(os.path.join(OUT, "overview", name + ".png"))
    shade("tex")
    for name, d in (("tex_plus_x", (1, 0.3, 0.05)), ("tex_minus_x", (-1, 0.3, 0.05))):
        set_cam(Vector(d).normalized(), ALL_CORNERS, 1400, 1000, margin=1.06)
        shoot(os.path.join(OUT, "overview", name + ".png"))
    log("overview done")
log("ALL DONE")
