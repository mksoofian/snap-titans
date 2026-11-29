"""
TEEN CHIMERA game model (round 4): the teen cast's combined BEAST form, from the Tripo segmented model of the owner's
picture art/concept/exo/chimera/chimera-teen-v1.png.

  nice -n 10 /Applications/Blender.app/Contents/MacOS/Blender -b --python game/tools/blender/chimera_teen.py

Source (read-only): art/concept/exo/chimera/tripo/chimera_teen_parts_meshopt.glb (27 parts tripo_part_N, ~4.8 M
triangles, one 64-1024 px base colour texture per part, EXT_meshopt_compression). Blender cannot read meshopt: the node
decoder from chimera_model.py writes .work/round4/chimera-teen/parts.glb first (reused when newer).

Output: game/public/assets/play/teen/chimera-teen.glb (+ chimera-teen.json), the convention of chimera-model.glb
(src/play/chimera/model.ts): metres, glTF +Z forward, +Y up, +X the beast's LEFT, soles at y = 0, x = 0 on the mirror
plane, z = 0 at the middle of the body's length (shell + chest + fox head). One glTF node per part, its translation = the
part's JOINT (geometry relative to it). Height = 15.6 m like chimera-model.glb.

Tripo part -> part (checked on part renders .work/round4/chimera-teen/parts-alone.png, views-*.png; asserted below):
   0 shell + core + both front thighs + left pauldron (one welded mesh: CUT here into shield / body / thigh)
   1 left front boot (dropped: legLF = mirror of legRF)     14 right front boot -> legRF (+ the right front thigh of 0)
   3 right hind boot  11 right hind thigh -> legRH (mirrored into legLH; legRH itself is not exported: the game mirrors legLH)
          4 left hind boot, 9 left hind thigh (dropped: legLH = mirror)
   2 crane arm (rear mast top + boom + front drops + dragon head) -> crane
   5 left wing (dropped: wingL = mirror of wingR)  6 right wing (blades + engine pod) -> wingR      26 sliver (dropped)
   7 right half of the tail fan, 15 the rest of it + its green base plate -> fan (nine booms)
   21 22 23 three loose booms floating on the left, 16 a second dragon tail on the left with a boom glued on (dropped:
   the picture has ONE Ladon tail and nine booms; Tripo's nine are all in 7 + 15)
   8 chest, 13 right pauldron, 18 belly bracket, 19 tail hub, 25 belly plate, 12 20 24 crane mast base -> body
   10 fox head -> head        17 Ladon tail + dragon head (right rear) -> dragonTail
The picture shows the beast's RIGHT flank, so the right side is the reference: left legs and the left wing are mirrors.
"""
import bpy, bmesh, json, math, os, subprocess, heapq
import numpy as np

ROOT = "/Volumes/Mac Soofian/CODING/GAMES/snap-titans"
SRC = f"{ROOT}/art/concept/exo/chimera/tripo/chimera_teen_parts_meshopt.glb"
WORK = f"{ROOT}/.work/round4/chimera-teen"
DECODED = f"{WORK}/parts.glb"
OUT_DIR = f"{ROOT}/game/public/assets/play/teen"
OUT = f"{OUT_DIR}/chimera-teen.glb"
OUT_JSON = f"{OUT_DIR}/chimera-teen.json"
OLD = f"{ROOT}/game/public/assets/play/chimera-model.glb"
NODE = os.path.expanduser("~/.local/node/bin/node")
HEIGHT = 15.6          # metres, like chimera-model.glb (its fan top)
ATLAS = 2048
CAP_RGB = (0.10, 0.105, 0.12)
CAP_CELL = (1024, 0, 1024, 512)        # x, y, w, h: filled with CAP_RGB; caps sample its centre
CAP_UV = ((CAP_CELL[0] + CAP_CELL[2] / 2) / ATLAS, (CAP_CELL[1] + CAP_CELL[3] / 2) / ATLAS)
# atlas cells (x, y, size) px, bottom-left origin, per Tripo part kept
CELLS = {0: (0, 1024, 1024), 2: (1024, 1536, 512), 3: (1536, 1536, 512), 6: (1024, 1024, 512), 7: (1536, 1024, 512),
         8: (0, 512, 512), 13: (512, 512, 512), 14: (1024, 512, 512), 15: (1536, 512, 512),
         10: (0, 256, 256), 11: (256, 256, 256), 12: (512, 256, 256), 17: (768, 256, 256),
         18: (0, 0, 256), 19: (256, 0, 256), 20: (512, 0, 128), 24: (640, 0, 128), 25: (512, 128, 64)}
DROP = (1, 4, 5, 9, 16, 21, 22, 23, 26)
# decimation targets per Tripo part (before cutting / mirroring); legs and the wing are drawn twice (mirror)
TRIS = {0: 17200, 2: 6000, 3: 3400, 6: 2600, 7: 4000, 8: 3200, 10: 3400, 11: 1400, 12: 1000, 13: 1400, 14: 3400,
        15: 4000, 17: 2400, 18: 700, 19: 1300, 20: 900, 24: 400, 25: 150}
# cuts of part 0 (game frame in Blender: +x beast left, -y forward, +z up; metres)
SHELL_Z = 8.4                      # the shell (and its grey rim band) is everything of part 0 above this ...
PAULDRON = (1.8, 5.8, -8.5, -2.6, 10.4)   # ... except the shoulder blocks |x| in [a, b], y in [c, d], z < e (body)
THIGH = (2.3, 5.8, -8.5, -2.6)     # front thigh box |x| in [a, b], y in [c, d] ...
THIGH_Z = 7.7                      # ... below this plane (under the pauldron)
OVERLAP = 0.35                     # metres the thigh keeps above its cut (sleeves under the body)
GAME_PARTS = ["body", "crane", "legLF", "legRF", "legLH", "shield", "fan", "rotor"]   # model.ts MODEL_PARTS

DECODER = None  # read from chimera_model.py so the decoders stay one


def decode():
    if os.path.exists(DECODED) and os.path.getmtime(DECODED) > os.path.getmtime(SRC):
        return
    os.makedirs(WORK, exist_ok=True)
    src = open(f"{ROOT}/game/tools/blender/chimera_model.py").read()
    js = f"{WORK}/decode-meshopt.mjs"
    with open(js, "w") as f: f.write(src.split('DECODER = r"""')[1].split('"""')[0])
    dec = f"file://{ROOT}/game/node_modules/meshoptimizer/meshopt_decoder.module.js"
    subprocess.run([NODE, "--max-old-space-size=3000", js, dec, SRC, DECODED], check=True)


def verts(o):
    co = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)


def set_verts(o, co):
    o.data.vertices.foreach_set("co", np.ascontiguousarray(co).ravel()); o.data.update()


def tri_count(o):
    o.data.calc_loop_triangles(); return len(o.data.loop_triangles)


def gl(p):  # Blender (x left, -y forward, z up) -> glTF (x left, y up, z forward)
    return [round(float(p[0]), 4), round(float(p[2]), 4), round(float(-p[1]), 4)]


def face_centres(o):
    c = np.empty(len(o.data.polygons) * 3); o.data.polygons.foreach_get("center", c); return c.reshape(-1, 3)


def dup(o, name):
    c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c)
    c.name = name; c.data.name = name; return c


def keep_faces(o, keep):
    """delete the faces where keep (bool per polygon) is False"""
    bm = bmesh.new(); bm.from_mesh(o.data); bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(~keep)[0]], context="FACES")
    bm.to_mesh(o.data); bm.free(); o.data.update()
    drop_loose(o)


def drop_loose(o):
    """vertices / edges without a face (Tripo leaves some; glTF drops them, but they would skew pivots and bounds)"""
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context="EDGES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(o.data); bm.free(); o.data.update()


def join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name; o.data.name = name
    return o


def decimate(o, target):
    t0 = tri_count(o)
    if t0 > target:
        bpy.context.view_layer.objects.active = o
        d = o.modifiers.new("dec", "DECIMATE"); d.ratio = target / t0
        bpy.ops.object.modifier_apply(modifier="dec")
    return t0


def weld(o, dist):
    bm = bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(o.data); bm.free(); o.data.update()


def chains(edges):
    es = set(edges); out = []
    while es:
        e0 = es.pop(); grp = [e0]; stack = [e0]
        while stack:
            e = stack.pop()
            for v in e.verts:
                for f in v.link_edges:
                    if f in es: es.remove(f); grp.append(f); stack.append(f)
        out.append(grp)
    return out


def fan_caps(o, min_edges=6, check=None, sel=None):
    """close each chain of open edges with a fan to its centroid (dark cap texel); returns cap triangles"""
    bm = bmesh.new(); bm.from_mesh(o.data)
    uvl = bm.loops.layers.uv.active; n = 0; holes = 0
    edges = [e for e in bm.edges if e.is_boundary and (sel is None or sel(e))]
    for grp in chains(edges):
        if len(grp) < min_edges: continue
        pts = np.array([list(v.co) for e in grp for v in e.verts]); c = pts.mean(0)
        if check is not None and not check(pts, c): continue
        cv = bm.verts.new(c.tolist()); holes += 1
        for e in grp:
            v1, v2 = e.verts
            if e.link_loops[0].vert == v1: v1, v2 = v2, v1
            try: f = bm.faces.new((v1, v2, cv))
            except ValueError: continue
            for lp in f.loops: lp[uvl].uv = CAP_UV
            n += 1
    bm.normal_update(); bm.to_mesh(o.data); bm.free(); o.data.update()
    return {"cap_tris": n, "holes_capped": holes}


def fill_plane(o, z0, up):
    """Close the open edges lying on the cut plane z = z0 with flat scanline fills (concave loops stay flat, no
    pleats): one fill per chain, an open chain (the cut runs off the plane at a box side) is closed by a straight edge
    between its ends. Caps face up (up = 1) or down (-1) and sample the dark cap texel."""
    bm = bmesh.new(); bm.from_mesh(o.data); uvl = bm.loops.layers.uv.active
    on = [e for e in bm.edges if e.is_boundary and all(abs(v.co.z - z0) < 2e-3 for v in e.verts)]
    tris = 0; loops = 0
    for grp in chains(on):
        if len(grp) < 3: continue
        deg = {}
        for e in grp:
            for v in e.verts: deg[v] = deg.get(v, 0) + 1
        ends = [v for v, d in deg.items() if d == 1]
        es = list(grp)
        if len(ends) == 2:
            try: es.append(bm.edges.new(ends))
            except ValueError: pass
        elif ends: continue
        try: res = bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=es, normal=(0, 0, up))
        except Exception: continue
        faces = [g for g in res["geom"] if isinstance(g, bmesh.types.BMFace)]
        for f in faces:
            f.normal_update()
            if f.normal.z * up < 0: f.normal_flip()
            for lp in f.loops: lp[uvl].uv = CAP_UV
        tris += len(faces); loops += 1
    bm.normal_update(); bm.to_mesh(o.data); bm.free(); o.data.update()
    return {"cap_tris": tris, "loops_filled": loops}


def add_lid(o, pts, z):
    """a flat dark lid over the body under the shell: the convex hull of the shell rim's footprint, 2 % in, as a fan
    (convex, so clean); it closes whatever the plane fills miss (the shoulders / neck, where the cut leaves the plane)"""
    P = pts[np.lexsort((pts[:, 1], pts[:, 0]))]
    def cross(o_, a, b): return (a[0] - o_[0]) * (b[1] - o_[1]) - (a[1] - o_[1]) * (b[0] - o_[0])
    lo, hi = [], []
    for p in P:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    for p in P[::-1]:
        while len(hi) >= 2 and cross(hi[-2], hi[-1], p) <= 0: hi.pop()
        hi.append(p)
    H = np.array(lo[:-1] + hi[:-1]); c = H.mean(0); H = c + (H - c) * 0.98
    bm = bmesh.new(); bm.from_mesh(o.data); uvl = bm.loops.layers.uv.active
    cv = bm.verts.new((c[0], c[1], z)); ring = [bm.verts.new((p[0], p[1], z)) for p in H]
    n = 0
    for k in range(len(ring)):
        f = bm.faces.new((cv, ring[k], ring[(k + 1) % len(ring)]))
        f.normal_update()
        if f.normal.z < 0: f.normal_flip()
        for lp in f.loops: lp[uvl].uv = CAP_UV
        n += 1
    bm.normal_update(); bm.to_mesh(o.data); bm.free(); o.data.update()
    return {"cap_tris": n, "hull_points": len(H), "z": round(z, 3)}


def compact(rmax, flat):
    def f(pts, c):
        r = np.linalg.norm(pts - c, axis=1)
        if r.max() > rmax: return False
        q = pts - c; w, ev = np.linalg.eigh(q.T @ q / len(q))
        return math.sqrt(max(w[0], 0)) < flat
    return f


def mirror(o, name):
    """mirror across x = 0 (the beast's mid-plane): geometry flipped, faces reversed, UVs (texels) shared"""
    c = dup(o, name)
    v = verts(c); v[:, 0] *= -1; set_verts(c, v)
    bm = bmesh.new(); bm.from_mesh(c.data); bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(c.data); bm.free(); c.data.update()
    return c


def vertex_rgb(o, atlas):
    """atlas colour under each vertex (first loop's UV)"""
    me = o.data; nl = len(me.loops)
    uv = np.empty(nl * 2, dtype=np.float32); me.uv_layers.active.data.foreach_get("uv", uv); uv = uv.reshape(-1, 2)
    lv = np.empty(nl, dtype=np.int64); me.loops.foreach_get("vertex_index", lv)
    vuv = np.zeros((len(me.vertices), 2), dtype=np.float32); vuv[lv] = uv
    px = np.clip((vuv * ATLAS).astype(int), 0, ATLAS - 1)
    return atlas[px[:, 1], px[:, 0], :3]


def edges_of(o):
    e = np.empty(len(o.data.edges) * 2, dtype=np.int64); o.data.edges.foreach_get("vertices", e); return e.reshape(-1, 2)


def straighten_booms(o, atlas, root_frac=0.14, ramp_len=0.2):
    """Tripo bends the nine thin tail booms like bananas; the picture has straight rods. Booms are found from their
    white tips (one connected white patch per tip). Every non-green vertex is given to the nearest tip along the
    mesh (multi-source Dijkstra over the edges), the booms' common root B is the least-squares meeting point of the tip
    axes. Per boom, a cubic spine of its cross-section centres along the root->tip chord is fitted and every vertex is
    sheared by the spine's deviation from the chord (width, thickness, UVs and bands stay), weighted 0 near the root
    (where the booms join the green base) rising to 1 by root_frac + ramp_len of the length. Returns B and a report."""
    v = verts(o); rgb = vertex_rgb(o, atlas); E = edges_of(o)
    r, g, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    white = (rgb.min(1) > 0.45) & (rgb.max(1) - rgb.min(1) < 0.2)
    green = (g > r * 1.15) & (g > b * 1.05)
    nb = [[] for _ in range(len(v))]
    for a, c in E:
        d = float(np.linalg.norm(v[a] - v[c])); nb[a].append((c, d)); nb[c].append((a, d))
    # white patches (tips)
    lab = -np.ones(len(v), int); tips = []
    for s in np.nonzero(white)[0]:
        if lab[s] >= 0: continue
        st = [s]; lab[s] = len(tips); grp = [s]
        while st:
            a = st.pop()
            for c, _ in nb[a]:
                if white[c] and lab[c] < 0: lab[c] = len(tips); st.append(c); grp.append(c)
        tips.append(grp)
    print("TIP_PATCHES", sorted((len(t) for t in tips), reverse=True)[:20])
    tips = [t for t in tips if len(t) >= 8]
    # Dijkstra from all tips through non-green vertices
    dist = np.full(len(v), np.inf); own = -np.ones(len(v), int); pq = []
    for k, t in enumerate(tips):
        for a in t: dist[a] = 0; own[a] = k; pq.append((0.0, int(a)))
    heapq.heapify(pq)
    while pq:
        d, a = heapq.heappop(pq)
        if d > dist[a]: continue
        for c, w in nb[a]:
            if green[c]: continue
            if d + w < dist[c]: dist[c] = d + w; own[c] = own[a]; heapq.heappush(pq, (d + w, c))
    # tip axes (vertices within 3 m of the tip along the mesh) -> common root B
    axes = []
    for k, t in enumerate(tips):
        sel = (own == k) & (dist < 3.0)
        P = v[sel]; c = P.mean(0); w_, ev = np.linalg.eigh(np.cov((P - c).T)); d = ev[:, 2]
        tipc = v[t].mean(0)
        if np.dot(tipc - c, d) < 0: d = -d
        axes.append((tipc, d))
    A = np.zeros((3, 3)); bb = np.zeros(3)
    for c, d in axes:
        Pm = np.eye(3) - np.outer(d, d); A += Pm; bb += Pm @ c
    B = np.linalg.solve(A, bb)
    out = v.copy(); rep = []
    for k, t in enumerate(tips):
        sel = own == k
        if sel.sum() < 30: continue
        P = v[sel]; tipc = P[np.argsort(-np.linalg.norm(P - B, axis=1))[:max(3, len(P) // 40)]].mean(0)
        rr = np.linalg.norm(P - B, axis=1)
        root = P[rr < np.percentile(rr, 5)].mean(0)
        u = tipc - root; L = np.linalg.norm(u); u /= L
        tt = (P - root) @ u
        bins = np.linspace(tt.min(), tt.max(), 12); idx = np.digitize(tt, bins); pts = []
        for j in np.unique(idx):
            m = idx == j
            if m.sum() >= 4: pts.append(np.concatenate([[tt[m].mean()], P[m].mean(0)]))
        S = np.array(pts)
        if len(S) < 5: continue
        cf = [np.polyfit(S[:, 0], S[:, 1 + i], 3) for i in range(3)]
        def spine(x): return np.stack([np.polyval(cf[i], x) for i in range(3)], -1)
        t0, t1 = S[0, 0], S[-1, 0]
        x = np.clip(tt, t0, t1); s = (x - t0) / max(t1 - t0, 1e-6)
        lin = spine(np.array([t0]))[0] + s[:, None] * (spine(np.array([t1]))[0] - spine(np.array([t0]))[0])
        dev = spine(x) - lin
        dev -= np.outer(dev @ u, u)          # only across the chord
        f = np.clip((tt / L - root_frac) / ramp_len, 0, 1); f = f * f * (3 - 2 * f)
        out[sel] = P - dev * f[:, None]
        rep.append({"verts": int(sel.sum()), "length_m": round(float(L), 2), "max_bend_removed_m": round(float(np.max(np.linalg.norm(dev * f[:, None], axis=1))), 2)})
    set_verts(o, out)
    return B, {"tips_found": len(tips), "booms": rep, "root_B": B.round(3).tolist()}


HUES = {"red": (0.96, 0.03), "gold": (0.09, 0.16), "green": (0.25, 0.45), "blue": (0.6, 0.68), "purple": (0.7, 0.83)}


def hsv(a):
    mx = a.max(-1); mn = a.min(-1); d = mx - mn + 1e-6
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) / 6
    return h, d / (mx + 1e-6), mx


def colour_stats(atlas):
    """mean saturation / value per main hue: the atlas texels vs the picture (which the grade is checked against)"""
    im = bpy.data.images.load(f"{ROOT}/art/concept/exo/chimera/chimera-teen-v1.png")
    pic = np.array(im.pixels[:], dtype=np.float32).reshape(im.size[1], im.size[0], 4)[..., :3]; bpy.data.images.remove(im)
    out = {}
    for src, a in (("picture", pic), ("atlas", atlas[:, :, :3])):
        h, s, v = hsv(a.reshape(-1, 3)); m0 = (s > 0.3) & (v > 0.15)
        for k, (h0, h1) in HUES.items():
            m = m0 & (((h >= h0) & (h <= h1)) if h0 < h1 else ((h >= h0) | (h <= h1)))
            out.setdefault(k, {})[src] = [round(float(s[m].mean()), 3), round(float(v[m].mean()), 3), int(m.sum())]
    return out


def grade(atlas):
    """The picture's purple shell is lighter and softer than Tripo's (picture s 0.47 / v 0.62, atlas s 0.73 / v 0.50):
    purple texels get value x1.22 and saturation x0.8 (smooth in hue). Other hues already match the picture (their
    saturation is higher than the picture's; the game adds x1.25 on top), so they are left alone."""
    a = atlas[..., :3]; h, s, v = hsv(a)
    w = np.clip(1 - np.abs(h - 0.765) / 0.075, 0, 1) * np.clip((s - 0.15) / 0.15, 0, 1)
    v2 = np.minimum(1, v * (1 + 0.22 * w)); s2 = s * (1 - 0.2 * w)
    # rebuild rgb with the new s / v and the same hue: rgb = v2 * (1 - s2 * (1 - (rgb - min) / (max - min)))
    mn = a.min(-1); d = (v - mn)
    frac = np.where(d[..., None] > 1e-6, (a - mn[..., None]) / np.maximum(d, 1e-6)[..., None], 1.0)
    out = v2[..., None] * (1 - s2[..., None] * (1 - frac))
    m = w > 0
    atlas[..., :3][m] = out[m]
    return {"purple_texels": int(m.sum()), "value_x": 1.22, "sat_x": 0.8}


def main():
    decode()
    os.makedirs(WORK, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=DECODED)
    parts = {}
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH": continue
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
        parts[int(o.name.rsplit("_", 1)[1])] = o
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts.values(): o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for e in [e for e in bpy.context.scene.objects if e.type != "MESH"]: bpy.data.objects.remove(e)
    assert sorted(parts) == list(range(27)), sorted(parts)
    for i in DROP:
        bpy.data.objects.remove(parts.pop(i))

    # ---- frame. Imported Tripo (Blender): +x front, +y the beast's left, +z up (no yaw: the boot pairs sit level).
    # Game frame (Blender): +x left, -y forward -> new = (y, -x, z). Uniform scale to HEIGHT, lowest point on z = 0,
    # x = 0 on the mid-plane (midway between the right boots and their Tripo left twins), y = 0 mid body length.
    zlo = min(verts(o)[:, 2].min() for o in parts.values()); zhi = max(verts(o)[:, 2].max() for o in parts.values())
    S = HEIGHT / (zhi - zlo)
    bodyv = np.vstack([verts(parts[i]) for i in (0, 8, 10)])
    cx = (bodyv[:, 0].min() + bodyv[:, 0].max()) / 2
    mid = 0.0011    # Tripo y of the mid-plane: boot pairs (-0.283..-0.130 | 0.118..0.280) and (-0.245..-0.084 | 0.072..0.251)
    del bodyv
    for o in parts.values():
        t = verts(o); set_verts(o, np.stack([(t[:, 1] - mid) * S, -(t[:, 0] - cx) * S, (t[:, 2] - zlo) * S], 1))
    cen = {i: verts(o).mean(0) for i, o in parts.items()}
    assert cen[14][0] < 0 and cen[14][1] < 0, "14 right front boot"
    assert cen[3][0] < 0 and cen[3][1] > 0 and cen[11][0] < 0 and cen[11][1] > 0, "3 / 11 right hind"
    assert cen[6][0] < -3 and cen[6][2] > 6, "6 right wing"
    assert cen[17][0] < 0 and cen[17][1] > 4, "17 right rear dragon tail"
    assert cen[10][1] < -5 and cen[10][2] > 7, "10 fox head front"
    assert cen[2][2] > 11, "2 crane on top"
    rep = {"scale_from_tripo": round(S, 5), "parts": {}, "cuts": {}}

    # ---- atlas (base colour of every kept part in its cell; black gutters filled from the islands; cap cell)
    atlas = np.zeros((ATLAS, ATLAS, 4), dtype=np.float32); atlas[..., 3] = 1
    x0, y0, w, h = CAP_CELL; atlas[y0:y0 + h, x0:x0 + w, :3] = CAP_RGB
    gutter = {}
    for i, o in parts.items():
        img = None
        for nd in o.data.materials[0].node_tree.nodes:
            if nd.type == "BSDF_PRINCIPLED" and nd.inputs["Base Color"].links:
                img = nd.inputs["Base Color"].links[0].from_node.image
        x0, y0, n = CELLS[i]
        im = img.copy(); im.scale(n, n)
        px = np.empty(n * n * 4, dtype=np.float32); im.pixels.foreach_get(px); px = px.reshape(n, n, 4)
        bpy.data.images.remove(im)
        empty = px[..., :3].max(-1) < 0.012
        gutter[i] = round(float(empty.mean()), 3)
        # Tripo's bake leaves a 1-3 px dark rim round each island (dark seams on the model): dark texels touching the
        # background join the gutter and are refilled from inside the island
        dark = px[..., :3].max(-1) < 0.09
        for _ in range(3):
            near = np.zeros_like(empty)
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)): near |= np.roll(empty, (dy, dx), (0, 1))
            empty = empty | (dark & near)
        for _ in range(96):          # dilate the islands into the black background (mip levels stay clean)
            if not empty.any(): break
            acc = np.zeros((n, n, 3), np.float32); cnt = np.zeros((n, n), np.float32)
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                sh = np.roll(px[..., :3], (dy, dx), (0, 1)); se = np.roll(~empty, (dy, dx), (0, 1))
                acc += sh * se[..., None]; cnt += se
            fill = empty & (cnt > 0)
            px[fill, :3] = acc[fill] / cnt[fill][:, None]; empty = empty & ~fill
        if empty.any(): px[empty, :3] = px[~empty, :3].mean(0)   # far gutter: the cell's mean colour
        atlas[y0:y0 + n, x0:x0 + n] = px
        uv = o.data.uv_layers.active.data
        a = np.empty(len(uv) * 2, dtype=np.float32); uv.foreach_get("uv", a); a = a.reshape(-1, 2)
        a = np.clip(a, 0.5 / n, 1 - 0.5 / n)
        a[:, 0] = (x0 + a[:, 0] * n) / ATLAS; a[:, 1] = (y0 + a[:, 1] * n) / ATLAS
        uv.foreach_set("uv", a.ravel())
    rep["texture_black_fraction"] = gutter
    rep["colour"] = colour_stats(atlas)
    print("COLOUR", json.dumps(rep["colour"]))
    rep["grade"] = grade(atlas)
    rep["colour_after_grade"] = {k: v["atlas"] for k, v in colour_stats(atlas).items()}
    print("GRADED", json.dumps(rep["colour_after_grade"]))
    aimg = bpy.data.images.new("chimera_teen_atlas", ATLAS, ATLAS)
    aimg.pixels.foreach_set(atlas.ravel()); aimg.file_format = "JPEG"
    mat = bpy.data.materials.new("chimera_teen"); mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.8; bsdf.inputs["Metallic"].default_value = 0.0
    tn = mat.node_tree.nodes.new("ShaderNodeTexImage"); tn.image = aimg
    mat.node_tree.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])

    # ---- weld UV-seam splits, decimate each kept Tripo part
    for i, o in parts.items():
        o.data.materials.clear(); o.data.materials.append(mat)
        weld(o, 0.002)
        t0 = decimate(o, TRIS[i])
        rep["parts"][f"tripo_part_{i}"] = {"src_tris": t0, "tris": tri_count(o)}
        o.name = f"p{i}"; o.data.name = f"p{i}"

    # ---- part 0: right front thigh out, left front thigh away (mirrored later), shell off the top
    p0 = parts[0]
    # exact cut planes first (the face tests below are then exact; the cut loops are planar, so the caps are flat)
    bm = bmesh.new(); bm.from_mesh(p0.data)
    for z in (THIGH_Z, THIGH_Z + OVERLAP, SHELL_Z):
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-4, plane_co=(0, 0, z), plane_no=(0, 0, 1))
    bm.to_mesh(p0.data); bm.free(); p0.data.update()
    fc = face_centres(p0)
    ax = np.abs(fc[:, 0])
    in_thigh = (ax > THIGH[0]) & (ax < THIGH[1]) & (fc[:, 1] > THIGH[2]) & (fc[:, 1] < THIGH[3])
    thighR = dup(p0, "thighRF")
    keep_faces(thighR, in_thigh & (fc[:, 0] < 0) & (fc[:, 2] < THIGH_Z + OVERLAP))
    in_paul = (ax > PAULDRON[0]) & (ax < PAULDRON[1]) & (fc[:, 1] > PAULDRON[2]) & (fc[:, 1] < PAULDRON[3]) & (fc[:, 2] < PAULDRON[4])
    is_shell = (fc[:, 2] > SHELL_Z) & ~in_paul
    shield = dup(p0, "shield"); keep_faces(shield, is_shell)
    keep_faces(p0, ~is_shell & ~(in_thigh & (fc[:, 2] < THIGH_Z)))
    rep["cuts"]["thighRF"] = {"plane": fill_plane(thighR, THIGH_Z + OVERLAP, 1),
                              "rest": fan_caps(thighR, 6, sel=lambda e: all(vv.co.z > THIGH_Z - 0.6 for vv in e.verts))}
    rim = np.array([v.co[:] for v in shield.data.vertices if abs(v.co.z - SHELL_Z) < 2e-3])
    rep["cuts"]["shield_rim"] = {"plane": fill_plane(shield, SHELL_Z, -1), "rest": fan_caps(shield, 6, check=compact(3.0, 0.5))}
    rep["cuts"]["body_lid"] = add_lid(p0, rim[:, :2], SHELL_Z - 0.03)
    rep["cuts"]["body_top"] = {"plane": fill_plane(p0, SHELL_Z, 1), "thigh_stub": fill_plane(p0, THIGH_Z, -1),
                               "rest": fan_caps(p0, 6, check=compact(3.0, 0.5))}

    # ---- plug compact open joints Tripo left on the separate parts
    for i in (2, 3, 8, 10, 11, 13, 14, 17, 19):
        rep["parts"][f"tripo_part_{i}"]["holes"] = fan_caps(parts[i], 6, check=compact(3.0, 0.35))

    # ---- legs: right side from the source, left side = mirror
    legRF = join([parts.pop(14), thighR], "legRF")
    legRH = join([parts.pop(3), parts.pop(11)], "legRH")
    legLF = mirror(legRF, "legLF"); legLH = mirror(legRH, "legLH")
    wingR = parts.pop(6); wingR.name = wingR.data.name = "wingR"
    wingL = mirror(wingR, "wingL")
    crane = parts.pop(2); crane.name = crane.data.name = "crane"
    head = parts.pop(10); head.name = head.data.name = "head"
    tail = parts.pop(17); tail.name = tail.data.name = "dragonTail"
    fan = join([parts.pop(7), parts.pop(15)], "fan")
    weld(fan, 0.01)
    B, rep["booms"] = straighten_booms(fan, atlas)
    print("BOOMS", json.dumps(rep["booms"]))
    body = join([parts.pop(k) for k in (0, 8, 13, 18, 19, 25, 12, 20, 24)], "body")
    assert not parts, parts
    # rotor: chimera-model.glb's spinning rotor has no counterpart on this beast (the wings are wingL / wingR). The
    # loader needs the name: a 3-vertex sliver hidden inside the body at the shoulders, flagged in the json.
    me = bpy.data.meshes.new("rotor")
    me.from_pydata([(0, 0, 0), (0.05, 0, 0), (0, 0.05, 0)], [], [(0, 1, 2)])
    me.uv_layers.new(); me.uv_layers.active.data.foreach_set("uv", np.array(CAP_UV * 3, dtype=np.float32))
    rotor = bpy.data.objects.new("rotor", me); bpy.context.scene.collection.objects.link(rotor); me.materials.append(mat)
    set_verts(rotor, verts(rotor) + np.array([0, -1.0, 9.5]))
    objs = {o.name: o for o in (body, shield, crane, fan, rotor, legLF, legRF, legLH, legRH, head, wingL, wingR, tail)}
    for n, o in objs.items():
        if n != "rotor": drop_loose(o)
    for o in objs.values():
        if o.data.has_custom_normals:
            bpy.context.view_layer.objects.active = o; bpy.ops.mesh.customdata_custom_splitnormals_clear()
        o.data.set_sharp_from_angle(angle=math.radians(40))

    # ---- pivots (Blender frame)
    V = {n: verts(o) for n, o in objs.items()}
    def band(n, axis, top, frac):
        v = V[n]; lo, hi = v[:, axis].min(), v[:, axis].max(); s = frac * (hi - lo)
        return v[v[:, axis] > hi - s] if top else v[v[:, axis] < lo + s]
    piv = {"body": np.zeros(3)}
    for s, src in (("R", "legRF"), ("L", "legLF")):
        t = V[src][(V[src][:, 2] > THIGH_Z - 0.4) & (V[src][:, 2] < THIGH_Z + OVERLAP)]
        piv["leg" + s + "F"] = np.array([t[:, 0].mean(), t[:, 1].mean(), THIGH_Z])
    for s in "RL":
        t = band("leg" + s + "H", 2, True, 0.1); piv["leg" + s + "H"] = t.mean(0)
    sv = V["shield"]
    piv["shield"] = np.array([sv[:, 0].min(), (sv[:, 1].min() + sv[:, 1].max()) / 2, sv[:, 2].min()])
    cv = V["crane"]; rear = cv[cv[:, 1] > cv[:, 1].mean()]
    piv["crane"] = rear[rear[:, 2] < np.percentile(rear[:, 2], 6)].mean(0)
    piv["fan"] = B
    piv["rotor"] = V["rotor"].mean(0)
    hv = V["head"]; low = band("head", 2, False, 0.12); piv["head"] = np.array([0.0, low[:, 1].mean() + 0.4 * np.ptp(low[:, 1]), low[:, 2].mean()])
    for s in "RL":
        w = V["wing" + s]; ax_ = np.abs(w[:, 0]); piv["wing" + s] = w[ax_ < ax_.min() + 0.06 * np.ptp(ax_)].mean(0)
    hub = verts(body); hub = hub[(np.abs(hub[:, 0]) < 3) & (hub[:, 1] > 5)]
    tv = V["dragonTail"]; sub = hub[::max(1, len(hub) // 2500)]
    dd = np.min(np.linalg.norm(tv[:, None, :] - sub[None, :, :], axis=2), axis=1)
    piv["dragonTail"] = tv[dd < np.percentile(dd, 6)].mean(0)
    # mirrored pivots are exact mirrors
    for a, b in (("legLF", "legRF"), ("legLH", "legRH"), ("wingL", "wingR")):
        piv[a] = piv[b] * np.array([-1, 1, 1])
    for n, o in objs.items():
        p = piv[n]; set_verts(o, V[n] - p); o.location = p.tolist()

    ROLE = {
        "body": ("body", "torso core + fox chest + both pauldrons + belly + tail hub + crane mast base", "origin (0,0,0)"),
        "shield": ("shield", "the purple hex shell (Aspidochelone), the carapace", "hinge on its right rim, at the rim's mid length and lowest point (lid opens with the +X side rising)"),
        "crane": ("crane", "green crane arm (Ladon): rear mast top, boom over the back, front drops + dragon head", "base of the rear mast (lowest point of the arm's rear half)"),
        "fan": ("fan", "nine blue tail booms (Kitsune) on their green base plate", "root B: least-squares meeting point of the nine boom axes"),
        "rotor": ("rotor", "PLACEHOLDER 1 triangle hidden in the body: the new beast has no rotor (see game_todo)", "inside the shoulders"),
        "legLF": ("legLF", "left front leg: thigh + horn guard + boot (mirror of legRF)", "hip: centre of the thigh's cut under the pauldron"),
        "legRF": ("legRF", "right front leg: thigh + horn guard + boot", "hip: centre of the thigh's cut under the pauldron"),
        "legLH": ("legLH", "left hind leg: thigh + boot (mirror of legRH)", "hip: centre of the top of the thigh"),
        "legRH": ("(not in file: the game mirrors legLH)", "right hind leg: thigh + boot (the source; legLH is its mirror)", "hip: centre of the top of the thigh"),
        "head": ("extra", "fox head (Kitsune) with ears; no separate jaw in the source", "neck: bottom of the head, a little behind its middle"),
        "wingL": ("extra", "left wing: gold/red blades + engine pod (Phoenix) (mirror of wingR)", "root: the wing's innermost points at the shoulder"),
        "wingR": ("extra", "right wing: gold/red blades + engine pod (Phoenix)", "root: the wing's innermost points at the shoulder"),
        "dragonTail": ("extra", "green Ladon tail with the second dragon head (right rear)", "root: where it meets the tail hub"),
    }
    order = ["body", "shield", "crane", "fan", "rotor", "legLF", "legRF", "legLH", "legRH", "head", "wingL", "wingR", "dragonTail"]
    groups = {}
    for n in order:
        o = objs[n]; v = verts(o) + piv[n]
        groups[n] = {"game_part": ROLE[n][0], "what": ROLE[n][1], "joint": ROLE[n][2], "tris": tri_count(o), "verts": len(o.data.vertices),
                     "pivot": gl(piv[n]), "bbox_min": gl([v[:, 0].min(), v[:, 1].max(), v[:, 2].min()]),
                     "bbox_max": gl([v[:, 0].max(), v[:, 1].min(), v[:, 2].max()])}
    groups["legRH"]["in_file"] = False
    allv = np.vstack([verts(objs[n]) + piv[n] for n in order])
    # legRH is NOT exported: docs/play.md + model.ts draw the right hind leg as legLH mirrored, and any other named
    # node rides the body as a static extra (a legRH node would be a second, frozen right hind leg). legLH IS the exact
    # mirror of the source right hind leg, so the game's mirrored legLH is that leg.
    bpy.data.objects.remove(objs.pop("legRH"))
    order.remove("legRH")
    # ---- export
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_yup=True,
                              export_image_format="JPEG", export_image_quality=86, export_animations=False,
                              export_materials="EXPORT", export_texcoords=True, export_normals=True,
                              export_tangents=False, export_attributes=False, export_extras=False)
    model = {
        "id": "chimera-teen", "file": "chimera-teen.glb", "bytes": os.path.getsize(OUT), "units": "metres",
        "axes": "glTF: +x = the beast's LEFT, +y up, +z forward (faces +z), as chimera-model.glb",
        "origin": "ground (soles at y = 0), x = 0 on the mid-plane, z = 0 at the middle of the body length (shell+chest+head)",
        "scale_from_tripo": round(S, 5), "height_m": round(float(allv[:, 2].max()), 3),
        "bounds_min": gl([allv[:, 0].min(), allv[:, 1].max(), allv[:, 2].min()]),
        "bounds_max": gl([allv[:, 0].max(), allv[:, 1].min(), allv[:, 2].max()]),
        "total_tris": sum(g["tris"] for n, g in groups.items() if n in order), "meshes": len(order),
        "tris_on_screen": sum(g["tris"] for n, g in groups.items() if n in order) + groups["legLH"]["tris"],
        "required": GAME_PARTS, "extra": [n for n in order if n not in GAME_PARTS],
        "legRH": "not a node in the file: the game mirrors legLH (which is the mirror of the source right hind leg, so "
                 "the result IS that leg); its pivot / bbox are in parts.legRH for reference",
        "material": {"name": "chimera_teen", "atlas": {"size": [ATLAS, ATLAS], "format": "JPEG", "quality": 86},
                     "cells": {f"tripo_part_{i}": c for i, c in CELLS.items()}, "cap_uv": CAP_UV},
        "normals": "angle:40",
        "pivot_note": "pivot = glTF node translation = the joint the part turns about (geometry relative to it).",
        "parts": groups,
        "mapping": {"body": "core + chest + pauldrons (+ belly, hub, mast base)", "shield": "purple hex shell",
                    "crane": "green crane arm", "fan": "nine tail booms", "rotor": "none (placeholder)",
                    "legLF/legRF/legLH": "whole legs (thigh + boot) as the game expects one piece per leg"},
        "game_todo": [
            "rotor: chimera-model.glb's spinning rotor does not exist on this beast. 'rotor' is a 1-triangle placeholder "
            "inside the body so the loader accepts the file; the wings are the extras wingL / wingR (flap them about "
            "their pivots: raising = +angle about glTF +Z for wingL, -angle for wingR, as in the pose test), not spin them.",
            "legs: all four are real and separate on screen (legLF, legRF, legLH in the file; RH = legLH mirrored, as the "
            "convention says). Left legs are mirrors of the right ones (the picture's side), so the beast is symmetric.",
            "shield: it is the whole dorsal shell now (not a left flank plate); its pivot is the right rim hinge, so a "
            "flare must turn it so the +X (left) side rises = a POSITIVE rotation about glTF +Z (the pose test lifts it 30 deg "
            "that way); the current carapace flare (wingAxis, -side * angle) has to be checked against that. A lifted "
            "shell shows a flat dark lid on the body.",
            "head: the head is a separate extra now (it rides the body); turning it about its neck pivot is safe to ~25 deg.",
            "fan: it sits on the right of the rear (as Tripo modelled the picture's fan); salvo / topCentre still work.",
            "dragonTail: Ladon's tail + second dragon head, rear right; free to sway about its root.",
        ],
        "not_in_source": ["rotor", "jaw (the fox head is one closed piece)", "separate thigh / shin / foot per leg (legs are one piece each: the game swings whole legs)"],
        "dropped_from_tripo": {"1,4,9": "left legs (replaced by mirrors of the right)", "5,26": "left wing (mirror of the right)",
                               "16": "a second dragon tail on the left with a boom glued on (picture: one Ladon tail)",
                               "21,22,23": "three loose booms floating on the left (the nine are in 7 + 15)"},
        "booms": rep["booms"], "cuts": rep["cuts"], "tripo_parts": rep["parts"],
        "texture_black_fraction": rep["texture_black_fraction"],
        "source": {"parts": "art/concept/exo/chimera/tripo/chimera_teen_parts_meshopt.glb",
                   "picture": "art/concept/exo/chimera/chimera-teen-v1.png"},
        "scripts": {"run": "game/tools/blender/chimera_teen.py"},
    }
    with open(OUT_JSON, "w") as f: json.dump(model, f, indent=1)
    print("CHIMERA_TEEN", json.dumps({k: model[k] for k in ("bytes", "total_tris", "height_m", "bounds_min", "bounds_max")}))
    for n, g in groups.items(): print("PART", n, g["tris"], g["pivot"], g["bbox_min"], g["bbox_max"])
    print("CUTS", json.dumps(rep["cuts"]))


main()
