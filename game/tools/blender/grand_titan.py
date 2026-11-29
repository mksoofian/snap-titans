"""
GRAND TITAN game model (round 3): the teen cast's combined standing giant, from the Tripo segmented model.

  nice -n 10 /Applications/Blender.app/Contents/MacOS/Blender -b --python game/tools/blender/grand_titan.py

Source (read-only): art/concept/exo/grand-titan/tripo/grand_titan_parts_meshopt.glb (16 parts tripo_part_N, ~4.9 M
triangles, one 256-1024 px base colour texture per part, EXT_meshopt_compression). Blender cannot read meshopt, so a
small node script (the one from chimera_model.py) decodes it first into .work/round3/titan/parts.glb (reused when newer).

Tripo part index -> group (checked on part-coloured splats .work/round3/titan/id-*.png against
art/concept/exo/combo-full-v4.png; asserted below by side and height after alignment):
  0 left shin + boot + heel wheels (cut level at the ankle -> shinL / footL)   1 the same on the right   2 shield (round hex turtle shield, left)   3 shoulderR (green
  pauldron)   4 torso (cobalt/white chest)   5 left arm (upper + forearm + hand, behind the shield: cut at the elbow
  -> upperArmL / forearmL)   6 shoulderL (purple pauldron)   7 right crane arm (upper + forearm: cut at the elbow ->
  upperArmR / forearmR)   8 handR (crane claw)   9 wingR (gold/red blade)   10 hips (pelvis block + skirt)
  11 thighR   12 thighL   13 head (fox)   14 wingL   15 dragon (small Ladon head on the right upper arm)
Tripo frame: +y up, +x the front, +z the robot's RIGHT.

Output, the teen robot convention (behemoth_exo.model.json): one mesh per moving group named after the group, NO node
transforms (geometry in root space), metres, glTF +z forward (the giant faces +z), +x its own LEFT, soles at y = 0,
x = 0 on the hip block's mid-plane, z = 0 halfway between the two boots. One material, one 2048 JPEG atlas (the 16
base colour textures packed into cells, CELLS below). model.json: per group parent / pivot / bbox / centroid / tris,
the joints in words, sockets (eyes, dragon mouth, claw, shield face, wing tips, soles) for the game code.
Elbow cuts: the arm is cut by a plane across its long axis, each side keeps OVERLAP metres past the plane and the cut
is capped (dark gunmetal texel), so the elbow can fold ~60 degrees without a hole.
Report + decoded source: .work/round3/titan/ (grand_titan_report.json).
"""
import bpy, bmesh, json, math, os, subprocess
import numpy as np

ROOT = "/Volumes/Mac Soofian/CODING/GAMES/snap-titans"
SRC = f"{ROOT}/art/concept/exo/grand-titan/tripo/grand_titan_parts_meshopt.glb"
WORK = f"{ROOT}/.work/round3/titan"
DECODED = f"{WORK}/parts.glb"
OUT_DIR = f"{ROOT}/game/public/assets/play/teen"
OUT = f"{OUT_DIR}/grand-titan.glb"
OUT_JSON = f"{OUT_DIR}/grand-titan.model.json"
REPORT = f"{WORK}/grand_titan_report.json"
NODE = os.path.expanduser("~/.local/node/bin/node")
HEIGHT = 26.0          # metres, ear tips (single teen robots are 10.4-12 m; CHIMERA 15.6 m; Ridgeback 14.6 m)
ATLAS = 2048
OVERLAP = 0.35         # metres each side of an elbow cut
NAMES = {0: "shinL", 1: "shinR", 2: "shield", 3: "shoulderR", 4: "torso", 5: "armL", 6: "shoulderL", 7: "armR",
         8: "handR", 9: "wingR", 10: "hips", 11: "thighR", 12: "thighL", 13: "head", 14: "wingL", 15: "dragon"}
# triangle budget per Tripo part (total <= 80 000 with caps)
TRIS = {0: 6600, 1: 6600, 2: 6300, 3: 3800, 4: 7200, 5: 4000, 6: 3800, 7: 6000, 8: 5400, 9: 2200, 10: 3500,
        11: 2800, 12: 2800, 13: 5200, 14: 2200, 15: 2800}
# atlas cells (x, y, size) px, bottom-left origin (Blender image space)
CELLS = {0: (0, 1280, 768), 1: (768, 1280, 768), 4: (1536, 1536, 512), 2: (1536, 1024, 512),
         9: (0, 1024, 256), 11: (256, 1024, 256), 12: (512, 1024, 256), 13: (768, 1024, 256), 14: (1024, 1024, 256),
         15: (1280, 1024, 256), 3: (0, 512, 512), 5: (512, 512, 512), 6: (1024, 512, 512), 7: (1536, 512, 512),
         8: (0, 0, 512), 10: (512, 0, 512)}
CAP_RGB = (0.10, 0.105, 0.12)          # spare cell (1024..2048, 0..512) filled with this; caps sample its centre
CAP_UV = (1536 / ATLAS, 256 / ATLAS)
PARENT = {"hips": None, "torso": "hips", "head": "torso", "shoulderL": "torso", "shoulderR": "torso",
          "upperArmL": "torso", "upperArmR": "torso", "forearmL": "upperArmL", "forearmR": "upperArmR",
          "shield": "forearmL", "handR": "forearmR", "dragon": "upperArmR", "wingL": "torso", "wingR": "torso",
          "thighL": "hips", "thighR": "hips", "shinL": "thighL", "shinR": "thighR", "footL": "shinL", "footR": "shinR"}
SRC_OF = {"upperArmL": 5, "forearmL": 5, "upperArmR": 7, "forearmR": 7, "shinL": 0, "footL": 0, "shinR": 1, "footR": 1}
ANKLE_OVERLAP = 0.9    # metres the shin shell reaches down past the ankle cut (it sleeves the boot top)
ANKLE_OVERLAP_FOOT = 0.2   # metres the boot reaches up past it (short: a long stub pokes out of the shin when it tilts)
WING_FAN = 4.5         # degrees each blade of a side opens away from the other (the picture's fan)
WING_LEAN = 14         # degrees the straightened blades lean back from vertical, seen from the side
ANKLE_Z = 3.4          # metres: the level ankle cut through each boot (above the wheels, under the shin vent)
JOINTS = {
    "hips": "centre of the pelvis block (root of the hierarchy; the walk bobs and sways it)",
    "torso": "waist: bottom of the chest, on the mid-plane",
    "head": "neck: centre of the bottom of the fox head",
    "shoulderL": "shoulder ball: top of the left arm under the purple pauldron (same point as upperArmL)",
    "shoulderR": "shoulder ball: top of the crane arm under the green pauldron (same point as upperArmR)",
    "upperArmL": "shoulder ball (top end of the arm's long axis)",
    "upperArmR": "shoulder ball (top end of the arm's long axis)",
    "forearmL": "elbow: the cut plane across the arm's long axis",
    "forearmR": "elbow: the cut plane across the arm's long axis",
    "shield": "grip: the left hand (bottom end of the left arm), where the shield is held",
    "handR": "wrist: top of the crane claw where it meets the forearm",
    "dragon": "base of the dragon head's neck on the upper arm",
    "wingL": "blade root: the top end of the blade on the back",
    "wingR": "blade root: the top end of the blade on the back",
    "thighL": "hip: top centre of the thigh", "thighR": "hip: top centre of the thigh",
    "shinL": "knee: inside the knee guard, 0.6 m above the bottom of the thigh",
    "shinR": "knee: inside the knee guard, 0.6 m above the bottom of the thigh",
    "footL": "ankle: 0.3 m under the level boot cut (ANKLE_Z), at the middle of the cut",
    "footR": "ankle: 0.3 m under the level boot cut (ANKLE_Z), at the middle of the cut",
}

DECODER = None  # read from chimera_model.py so the two stay one decoder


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
    o.data.vertices.foreach_set("co", co.ravel()); o.data.update()


def tri_count(o):
    o.data.calc_loop_triangles(); return len(o.data.loop_triangles)


def gl(p):  # Blender (x left, -y forward, z up) -> glTF (x left, y up, z forward)
    return [round(float(p[0]), 4), round(float(p[2]), 4), round(float(-p[1]), 4)]


def end_mean(v, axis_z_top, frac=0.08):
    lo, hi = v[:, 2].min(), v[:, 2].max(); h = hi - lo
    sel = v[v[:, 2] > hi - frac * h] if axis_z_top else v[v[:, 2] < lo + frac * h]
    return sel.mean(0)


CAP_PARTS = (0, 1, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13)   # not the wings, shield or dragon (thin open sheets)


def compact(pts, c):
    r = np.linalg.norm(pts - c, axis=1)
    if r.max() > 3.5: return False
    q = pts - c; w, ev = np.linalg.eigh(q.T @ q / len(q))
    return math.sqrt(max(w[0], 0)) < 0.3   # rms distance off the best-fit plane


def chains(edges):
    """boundary edges grouped by shared vertices"""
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


def fan_caps(bm, edges, outward, min_edges=3, check=None):
    """Close each chain of open edges with a fan to its centroid (dark cap texel). Returns cap triangles."""
    uvl = bm.loops.layers.uv.active; n = 0
    for grp in chains(edges):
        if len(grp) < min_edges: continue
        pts = np.array([list(v.co) for e in grp for v in e.verts])
        c = pts.mean(0)
        if check is not None and not check(pts, c): continue
        cv = bm.verts.new(c.tolist())
        for e in grp:
            v1, v2 = e.verts
            # wind so the cap faces the outward direction (opposite the face already on the edge)
            lf = e.link_loops[0]
            if lf.vert == v1: v1, v2 = v2, v1
            try: f = bm.faces.new((v1, v2, cv))
            except ValueError: continue
            for lp in f.loops: lp[uvl].uv = CAP_UV
            n += 1
    bm.normal_update()
    return n


def straighten_wing(o, lean_deg):
    """Tripo's wing blades sag and curl like ribbons; the approved picture has rigid straight blades. Each wing part
    is one mesh holding two blades joined at the root. In the wing's own frame (a = long axis down from the root,
    e_w = width / fan direction, e_t = thickness) each vertex gets its fan angle w / t; two clusters on it = the two
    blades. Per blade, a cubic spine (w, h)(t) is fitted to bin centroids and every vertex is moved by the spine's
    deviation from the blade's root-to-tip chord (a shear: width, thickness, UVs and the painted zig-zag stay put),
    so the blade becomes straight along its chord. Near the root (where the blades are joined) the per-blade fit
    hands over to one fit of the whole wing. Then the wing turns about its root so the blades lean back lean_deg from
    vertical (seen from the side) instead of trailing far behind."""
    v = verts(o)
    root = v[v[:, 2] > v[:, 2].max() - 0.05 * np.ptp(v[:, 2])].mean(0)
    q = v - root; w_, ev = np.linalg.eigh(q.T @ q / len(q))
    a = ev[:, 2] * (1 if ev[2, 2] < 0 else -1)                 # long axis, pointing down
    e_w, e_t = ev[:, 1], ev[:, 0]
    t, w, h = q @ a, q @ e_w, q @ e_t
    L = t.max()
    phi = w / np.maximum(t, 0.5)
    c = np.percentile(phi[t > 0.3 * L], [20, 80])
    for _ in range(20):
        lab = np.abs(phi - c[0]) > np.abs(phi - c[1])
        m = t > 0.3 * L
        c = np.array([phi[m & ~lab].mean(), phi[m & lab].mean()])
    def fit(sel):
        tt = t[sel]; bins = np.arange(tt.min(), tt.max() + 0.5, 0.5)
        idx = np.digitize(tt, bins); pts = []
        for b in np.unique(idx):
            k = idx == b
            if k.sum() >= 3: pts.append((tt[k].mean(), w[sel][k].mean(), h[sel][k].mean()))
        P = np.array(pts)
        cw, ch = np.polyfit(P[:, 0], P[:, 1], 3), np.polyfit(P[:, 0], P[:, 2], 3)
        t0, t1 = P[0, 0], P[-1, 0]
        def dev(x):
            x = np.clip(x, t0, t1); u = (x - t0) / max(t1 - t0, 1e-6)
            sw, sh = np.polyval(cw, x), np.polyval(ch, x)
            return (sw - (np.polyval(cw, t0) + u * (np.polyval(cw, t1) - np.polyval(cw, t0))),
                    sh - (np.polyval(ch, t0) + u * (np.polyval(ch, t1) - np.polyval(ch, t0))))
        return dev
    all_dev = fit(np.ones(len(t), bool))
    dw, dh = all_dev(t)
    ramp = np.clip((t - 0.08 * L) / (0.17 * L), 0, 1); ramp = ramp * ramp * (3 - 2 * ramp)
    before = []
    for k in (False, True):
        sel = lab == k
        bdw, bdh = fit(sel)(t[sel])
        dw[sel] = ramp[sel] * bdw + (1 - ramp[sel]) * dw[sel]
        dh[sel] = ramp[sel] * bdh + (1 - ramp[sel]) * dh[sel]
        before.append(round(float(np.max(np.hypot(bdw, bdh))), 2))
    v2 = v - np.outer(dw, e_w) - np.outer(dh, e_t)
    # fan: the two straight blades open WING_FAN degrees each, the outer one out, the inner one in (about the
    # thickness axis through the root), weighted by the same root ramp so the joined root stays whole
    side = 1 if root[0] > 0 else -1
    tips = [v2[sel][t[sel] > 0.8 * t[sel].max()].mean(0) for sel in (~lab, lab)]
    outer = 0 if abs(tips[0][0]) > abs(tips[1][0]) else 1
    for k, sel in enumerate((~lab, lab)):
        want = 1 if k == outer else -1           # +1 = tip away from the body
        for sgn in (1, -1):
            ang = math.radians(WING_FAN) * sgn
            K = np.array([[0, -e_t[2], e_t[1]], [e_t[2], 0, -e_t[0]], [-e_t[1], e_t[0], 0]])
            Rm = np.eye(3) + math.sin(ang) * K + (1 - math.cos(ang)) * K @ K
            tip2 = (tips[k] - root) @ Rm.T + root
            if (abs(tip2[0]) - abs(tips[k][0])) * want > 0: break
        p = v2[sel] - root
        rot = p @ Rm.T
        wgt = ramp[sel][:, None]
        v2[sel] = root + p + (rot - p) * wgt
    # lean: the chord (root -> mean of the lowest 5 %) seen from the side (Blender y = back, -z = down)
    tip = v2[v2[:, 2] < v2[:, 2].min() + 0.05 * np.ptp(v2[:, 2])].mean(0)
    d = tip - root; cur = math.atan2(d[1], -d[2]); turn = cur - math.radians(lean_deg)
    cs, sn = math.cos(-turn), math.sin(-turn)
    Rx = np.array([[1, 0, 0], [0, cs, -sn], [0, sn, cs]])
    # Rx about +x turns +y toward +z: a negative turn brings a back-leaning tip forward (y down) toward vertical
    v3 = (v2 - root) @ Rx.T + root
    chk = v3[v3[:, 2] < v3[:, 2].min() + 0.05 * np.ptp(v3[:, 2])].mean(0) - root
    set_verts(o, v3)
    return {"blade_verts": [int((~lab).sum()), int(lab.sum())], "max_sag_removed_m": before,
            "lean_before_deg": round(math.degrees(cur), 1), "lean_after_deg": round(math.degrees(math.atan2(chk[1], -chk[2])), 1),
            "length_m": round(float(L), 2)}


def split_arm(o, f, name_up, name_lo, rep, plane=None, ov=None, ov_lo=None):
    """Cut a whole limb at the elbow (fraction f along its top->bottom axis; or plane = (point, unit normal pointing
    to the lower piece)); each side keeps OVERLAP past the cut, cut loops are capped."""
    v = verts(o)
    top, bot = end_mean(v, True), end_mean(v, False)
    if plane is None:
        a = bot - top; L = np.linalg.norm(a); a = a / L
        E = top + f * L * a
    else:
        E, a = np.array(plane[0], dtype=float), np.array(plane[1], dtype=float)
    out = {}
    OV = OVERLAP if ov is None else ov            # how far the UPPER piece reaches past the cut
    OVL = OV if ov_lo is None else ov_lo          # how far the LOWER piece reaches back past it
    o.name = o.name + "_src"; o.data.name = o.data.name + "_src"   # free the names for the pieces
    for name, keep in ((name_up, lambda d: d < OV), (name_lo, lambda d: d > -OVL)):
        c = o.copy(); c.data = o.data.copy(); bpy.context.scene.collection.objects.link(c)
        c.name = name; c.data.name = name
        bm = bmesh.new(); bm.from_mesh(c.data)
        dele = [fc for fc in bm.faces if not keep(float(np.dot(np.array(fc.calc_center_median()) - E, a)))]
        bmesh.ops.delete(bm, geom=dele, context="FACES")
        cut = OV if name == name_up else -OVL
        edges = [e for e in bm.edges if e.is_boundary and
                 all(abs(float(np.dot(np.array(vv.co) - E, a)) - cut) < 0.8 for vv in e.verts)]
        before = len(bm.faces)
        ncap = fan_caps(bm, edges, a if name == name_up else -a)
        bm.to_mesh(c.data); bm.free(); c.data.update()
        out[name] = c
        rep[name] = {"cap_tris": ncap, "cut_edges": len(edges), "faces_before_cap": before}
    bpy.data.objects.remove(o)
    return out, top, bot, E


def main():
    decode()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=DECODED)
    parts = {}
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH": continue
        idx = int(o.name.rsplit("_", 1)[1])
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
        parts[idx] = o
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts.values(): o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for e in [e for e in bpy.context.scene.objects if e.type != "MESH"]: bpy.data.objects.remove(e)
    assert sorted(parts) == list(range(16)), sorted(parts)

    # ---- frame: Tripo +x front -> Blender -y; Tripo +z (robot right) -> Blender -x. Imported Blender = (tx, -tz, ty).
    R = np.array([[0, 1, 0], [-1, 0, 0], [0, 0, 1]], dtype=float)   # (Bx, By, Bz) -> (By, -Bx, Bz)
    for o in parts.values(): set_verts(o, verts(o) @ R.T)
    zlo = min(verts(o)[:, 2].min() for o in parts.values()); zhi = max(verts(o)[:, 2].max() for o in parts.values())
    S = HEIGHT / (zhi - zlo)
    hv = verts(parts[10]); cx = (hv[:, 0].min() + hv[:, 0].max()) / 2
    sole_y = [end_mean(verts(parts[i]), False, 0.03)[1] for i in (0, 1)]
    cy = sum(sole_y) / 2
    shift = np.array([-cx, -cy, -zlo])
    for o in parts.values(): set_verts(o, (verts(o) + shift) * S)

    cen = {i: verts(o).mean(0) for i, o in parts.items()}
    assert cen[0][0] > 0 and cen[1][0] < 0, "shins: L on +x"
    assert cen[2][0] > 0, "shield: left"
    assert cen[7][0] < 0 and cen[8][0] < 0 and cen[15][0] < 0, "crane arm: right"
    assert cen[13][2] > cen[4][2] > cen[10][2] > cen[12][2] > cen[0][2], "head > torso > hips > thigh > shin"
    assert cen[9][1] > 0 and cen[14][1] > 0, "wings behind"
    assert cen[6][0] > 0 and cen[3][0] < 0 and cen[5][0] > 0, "shoulders / left arm"

    # ---- atlas
    atlas = np.zeros((ATLAS, ATLAS, 4), dtype=np.float32); atlas[..., 3] = 1
    atlas[0:512, 1024:2048, :3] = CAP_RGB
    for i, o in parts.items():
        mat = o.data.materials[0]; img = None
        for nd in mat.node_tree.nodes:
            if nd.type == "BSDF_PRINCIPLED" and nd.inputs["Base Color"].links:
                img = nd.inputs["Base Color"].links[0].from_node.image
        x0, y0, n = CELLS[i]
        im = img.copy(); im.scale(n, n)
        px = np.empty(n * n * 4, dtype=np.float32); im.pixels.foreach_get(px)
        atlas[y0:y0 + n, x0:x0 + n] = px.reshape(n, n, 4)
        bpy.data.images.remove(im)
        uv = o.data.uv_layers.active.data
        a = np.empty(len(uv) * 2, dtype=np.float32); uv.foreach_get("uv", a); a = a.reshape(-1, 2)
        a = np.clip(a, 0.5 / n, 1 - 0.5 / n)
        a[:, 0] = (x0 + a[:, 0] * n) / ATLAS; a[:, 1] = (y0 + a[:, 1] * n) / ATLAS
        uv.foreach_set("uv", a.ravel())
    aimg = bpy.data.images.new("grand_titan_atlas", ATLAS, ATLAS)
    aimg.pixels.foreach_set(atlas.ravel()); aimg.file_format = "JPEG"
    del atlas
    mat = bpy.data.materials.new("grand_titan"); mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.8; bsdf.inputs["Metallic"].default_value = 0.0
    tn = mat.node_tree.nodes.new("ShaderNodeTexImage"); tn.image = aimg
    mat.node_tree.links.new(tn.outputs["Color"], bsdf.inputs["Base Color"])

    # ---- decimate per part
    rep = {"scale_from_tripo": round(S, 5), "parts": {}, "cuts": {}}
    for i, o in parts.items():
        o.data.materials.clear(); o.data.materials.append(mat)
        # weld the UV-seam splits (UVs live on loops, so seams survive): cut loops close and normals run smooth
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
        open_edges = sum(1 for e in bm.edges if e.is_boundary)
        bm.to_mesh(o.data); bm.free(); o.data.update()
        t0 = tri_count(o)
        if t0 > TRIS[i]:
            bpy.context.view_layer.objects.active = o
            d = o.modifiers.new("dec", "DECIMATE"); d.ratio = TRIS[i] / t0
            bpy.ops.object.modifier_apply(modifier="dec")
        holes = 0
        if i in CAP_PARTS:  # plug compact, flat openings where Tripo's split left a part open at a joint
            bm = bmesh.new(); bm.from_mesh(o.data)
            holes = fan_caps(bm, [e for e in bm.edges if e.is_boundary], None, 6, compact)
            bm.to_mesh(bm_mesh := o.data); bm.free(); o.data.update()
        rep["parts"][f"tripo_part_{i}"] = {"group": NAMES[i], "src_tris": t0, "tris": tri_count(o),
                                           "open_edges_src": open_edges, "hole_cap_tris": holes}
        o.name = NAMES[i]; o.data.name = NAMES[i]

    # ---- wings: straight rigid blades (see straighten_wing)
    rep["wings"] = {NAMES[i]: straighten_wing(parts[i], WING_LEAN) for i in (9, 14)}
    print("WINGS", json.dumps(rep["wings"]))

    # ---- elbows
    objs = {NAMES[i]: o for i, o in parts.items() if i not in (5, 7)}
    armL, topL, botL, EL = split_arm(parts[5], 0.46, "upperArmL", "forearmL", rep["cuts"])
    armR, topR, botR, ER = split_arm(parts[7], 0.50, "upperArmR", "forearmR", rep["cuts"])
    objs.update(armL); objs.update(armR)
    # ankles: a level cut through each boot so the soles can stay flat while the shin swings
    ankle = {}
    for s in "LR":
        sv = verts(objs["shin" + s]); band = sv[np.abs(sv[:, 2] - ANKLE_Z) < 0.5]
        kx = end_mean(verts(objs["thigh" + s]), False, 0.1)[0]   # under the knee (the band also holds the stack pipes)
        E = np.array([kx, (band[:, 1].min() + band[:, 1].max()) / 2, ANKLE_Z])
        pieces, _, _, _ = split_arm(objs.pop("shin" + s), 0, "shin" + s, "foot" + s, rep["cuts"], plane=(E, (0, 0, -1)), ov=ANKLE_OVERLAP, ov_lo=ANKLE_OVERLAP_FOOT)
        objs.update(pieces); ankle[s] = E - np.array([0, 0, 0.3])

    for name, o in objs.items():
        if o.data.has_custom_normals:
            bpy.context.view_layer.objects.active = o
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        o.data.set_sharp_from_angle(angle=math.radians(40))

    # ---- pivots (Blender frame), sockets
    V = {n: verts(o) for n, o in objs.items()}
    def bottom(n, frac=0.1): return end_mean(V[n], False, frac)
    def top(n, frac=0.1): return end_mean(V[n], True, frac)
    hv = V["hips"]; tv = V["torso"]
    piv = {}
    piv["hips"] = (hv.min(0) + hv.max(0)) / 2
    w = bottom("torso", 0.08); piv["torso"] = np.array([0.0, tv[:, 1].mean(), w[2]])
    piv["head"] = bottom("head", 0.1)
    piv["upperArmL"] = topL.copy(); piv["upperArmR"] = topR.copy()
    piv["shoulderL"] = topL.copy(); piv["shoulderR"] = topR.copy()
    piv["forearmL"] = EL; piv["forearmR"] = ER
    piv["shield"] = botL.copy()
    piv["handR"] = top("handR", 0.1)
    dv = V["dragon"]; ua = V["upperArmR"]
    # dragon base: dragon vertices nearest the arm surface
    sub = ua[::max(1, len(ua) // 3000)]
    dd = np.min(np.linalg.norm(dv[:, None, :] - sub[None, :, :], axis=2), axis=1)
    piv["dragon"] = dv[dd < np.percentile(dd, 8)].mean(0)
    piv["wingL"] = top("wingL", 0.06); piv["wingR"] = top("wingR", 0.06)
    for s in "LR":
        piv["foot" + s] = ankle[s]
        piv["thigh" + s] = top("thigh" + s, 0.1)
        kb = bottom("thigh" + s, 0.1); kb[2] = V["thigh" + s][:, 2].min() + 0.6
        piv["shin" + s] = kb
    hd = V["head"]; hlo, hhi = hd.min(0), hd.max(0)
    band = hd[(hd[:, 2] > hlo[2] + 0.45 * (hhi[2] - hlo[2])) & (hd[:, 2] < hlo[2] + 0.62 * (hhi[2] - hlo[2]))]
    eye_y = band[:, 1].min()
    sockets = {
        "eyes": gl([0.0, eye_y + 0.15, band[band[:, 1] < eye_y + 0.4][:, 2].mean()]),
        "dragonMouth": gl(dv[dv[:, 1] < dv[:, 1].min() + 0.25].mean(0)),
        "claw": gl(V["handR"][V["handR"][:, 2] < V["handR"][:, 2].min() + 0.6].mean(0)),
        "shieldFace": gl(np.array([V["shield"][:, 0].max(), V["shield"][:, 1].mean(), V["shield"][:, 2].mean()])),
        "wingTipL": gl(bottom("wingL", 0.04)), "wingTipR": gl(bottom("wingR", 0.04)),
        "soleL": gl(np.array([V["footL"][:, 0].mean(), (V["footL"][:, 1].min() + V["footL"][:, 1].max()) / 2, 0.0])),
        "soleR": gl(np.array([V["footR"][:, 0].mean(), (V["footR"][:, 1].min() + V["footR"][:, 1].max()) / 2, 0.0])),
    }
    sole = {s: {"min": gl([V["foot" + s][:, 0].min(), V["foot" + s][:, 1].max(), 0])[::2],
                "max": gl([V["foot" + s][:, 0].max(), V["foot" + s][:, 1].min(), 0])[::2]} for s in "LR"}

    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=False, export_yup=True,
                              export_image_format="JPEG", export_image_quality=86, export_animations=False,
                              export_materials="EXPORT", export_texcoords=True, export_normals=True,
                              export_tangents=False, export_attributes=False, export_extras=False)

    groups = {}
    inv = {}
    for i, n in NAMES.items(): inv.setdefault(n, []).append(f"tripo_part_{i}")
    for n, o in objs.items():
        v = V[n]
        src = inv.get(n) or [f"tripo_part_{SRC_OF[n]}"]
        groups[n] = {"tris": tri_count(o), "verts": len(o.data.vertices), "parent": PARENT[n], "pivot": gl(piv[n]),
                     "bbox_min": gl([v[:, 0].min(), v[:, 1].max(), v[:, 2].min()]),
                     "bbox_max": gl([v[:, 0].max(), v[:, 1].min(), v[:, 2].max()]),
                     "centroid": gl(v.mean(0)), "parts": src}
    order = ["hips", "torso", "head", "shoulderL", "shoulderR", "upperArmL", "upperArmR", "forearmL", "forearmR",
             "shield", "handR", "dragon", "wingL", "wingR", "thighL", "thighR", "shinL", "shinR", "footL", "footR"]
    groups = {k: groups[k] for k in order}
    allv = np.vstack(list(V.values()))
    model = {
        "id": "grand-titan", "file": "grand-titan.glb", "bytes": os.path.getsize(OUT), "units": "metres",
        "axes": "glTF: +x = the giant's LEFT, +y up, +z forward (the giant faces +z)",
        "origin": "ground (soles at y = 0), x = hip block mid-plane, z = halfway between the two boots",
        "scale_from_tripo": round(S, 5), "height_m": round(float(allv[:, 2].max()), 3),
        "height_from": "fox ear tips (the model's highest point)",
        "bounds_min": gl([allv[:, 0].min(), allv[:, 1].max(), allv[:, 2].min()]),
        "bounds_max": gl([allv[:, 0].max(), allv[:, 1].min(), allv[:, 2].max()]),
        "total_tris": sum(g["tris"] for g in groups.values()), "meshes": len(groups),
        "material": {"name": "grand_titan", "atlas": {"size": [ATLAS, ATLAS], "format": "JPEG", "quality": 86},
                     "cells": {f"tripo_part_{i}": c for i, c in CELLS.items()}, "cap_uv": CAP_UV},
        "normals": "angle:40",
        "pivot_note": "pivot = the joint each group turns about (game metres, root space at rest). Rotate a group "
                      "about its pivot and carry its children (see parent).",
        "groups": groups, "joints": JOINTS, "sockets": sockets, "soles": sole,
        "wings": rep["wings"],
        "cuts": {k: dict(v, overlap_m=ANKLE_OVERLAP if k.startswith("shin") else ANKLE_OVERLAP_FOOT if k.startswith("foot") else OVERLAP) for k, v in rep["cuts"].items()},
        "source": {"parts": "art/concept/exo/grand-titan/tripo/grand_titan_parts_meshopt.glb",
                   "approved_picture": "art/concept/exo/combo-full-v4.png"},
        "scripts": {"run": "game/tools/blender/grand_titan.py"},
    }
    with open(OUT_JSON, "w") as f: json.dump(model, f, indent=1)
    rep.update({"bytes": model["bytes"], "tris": model["total_tris"], "height_m": model["height_m"]})
    with open(REPORT, "w") as f: json.dump(rep, f, indent=1)
    print("GRAND_TITAN", json.dumps({k: model[k] for k in ("bytes", "total_tris", "height_m", "bounds_min", "bounds_max")}))
    for n, g in groups.items(): print("GROUP", n, g["tris"], g["pivot"], g["parent"])
    names = sorted(o.name for o in bpy.context.scene.objects if o.type == "MESH")
    assert names == sorted(groups), names
    print("CUTS", json.dumps(rep["cuts"]))
    print("OPEN", {k: (v["open_edges_src"], v["hole_cap_tris"], v["tris"]) for k, v in rep["parts"].items()})


main()
