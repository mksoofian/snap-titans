"""mythic_modules: cut a Tripo vehicle model into the game's module GLB (game/docs/play-level1.md "Real 3D models").

  B="/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -noaudio"
  $B -P tools/blender/mythic_modules.py -- --id KITSUNE \
      --low art/concept/mythic/models/kitsune/tripo/kitsune_lowpoly.glb \
      --full art/concept/mythic/models/kitsune/tripo/kitsune_full.glb \
      --boxes art/concept/mythic/models/boxes.json \
      --out game/public/assets/play/kitsune.glb --report art/concept/mythic/models/kitsune/modules-report.json --manifest

Options: --src full|low (colour source, default full; low = the undecimated low-poly's own Tripo textures)
         --yaw auto|0|90|180|270 (turn about the up axis applied after import; auto picks the one that fills the boxes best)
         --max-tris 14000  --atlas 2048  --work <dir for the atlas and the debug .blend>  --no-blend

Steps: import + join the low-poly; find the nose (auto yaw) and put it in the VEHICLE frame (ground y 0, nose +Z, scaled
so its length = the vehicle box length); decimate to ~80 % of the budget; cut along every module box's six planes
(only near that box); give each face to an owner (inside: the smallest box that holds it; outside every box: the nearest
box); split the owners apart and cap every hole so each module is closed; one Smart-UV atlas for the whole machine; bake
base colour (Cycles EMIT, selected to active) from the full-detail model (or the low-poly) into ONE 2048 JPEG; separate
by owner; move each node into its PIECE frame; export; write a report; optionally update manifest.json (own entry only).
Blender is Z up: vehicle (x, y, z) = Blender (x, -y, z) swapped -> b = (vx, -vz, vy).
"""
import bpy, bmesh, json, sys, os, math, time, argparse
import numpy as np
from mathutils import Matrix, Vector

T0 = time.time()


def log(*a):
    print('[mythic_modules %5.1fs]' % (time.time() - T0), *a, flush=True)


argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument('--id', required=True)
ap.add_argument('--low', required=True)
ap.add_argument('--full', default='')
ap.add_argument('--boxes', required=True)
ap.add_argument('--out', required=True)
ap.add_argument('--report', required=True)
ap.add_argument('--work', default='')
ap.add_argument('--src', default='full', choices=['full', 'low'])
ap.add_argument('--yaw', default='auto')
ap.add_argument('--max-tris', type=int, default=14000)
ap.add_argument('--atlas', type=int, default=2048)
ap.add_argument('--manifest', action='store_true')
ap.add_argument('--no-blend', action='store_true')
ap.add_argument('--voxel', type=float, default=0.0, help='voxel remesh size in m before cutting (0 = off)')
# FIT TO BOX (owner rule of 28 Nov): every module ends inside its piece box + --fit-tol. Per module and axis: first
# squeeze about the box centre (never below --fit-min), then cut what still sticks out at box + --fit-cut and cap it.
ap.add_argument('--no-fit', action='store_true', help='skip the fit to the piece boxes (old 23 Nov behaviour)')
ap.add_argument('--fit-tol', type=float, default=0.10)
ap.add_argument('--fit-cut', type=float, default=0.05)
ap.add_argument('--fit-min', type=float, default=0.80)
ap.add_argument('--fit-mode', default='clamp', choices=['clamp', 'cut'],
                help='clamp (default): after the squeeze, press what still sticks out flat onto box + fit-cut (no holes, '
                     'keeps the open Tripo shells closed-looking); cut: slice it off at box + fit-cut and cap the hole')
ap.add_argument('--fit-pct', type=float, default=97.0,
                help='clamp mode: the squeeze is sized on this percentile of the vertices, so a few stray far faces '
                     '(hull bits given to the nearest box) do not shrink the whole module')
ap.add_argument('--squash', default='auto',
                help='whole-model squeeze/stretch before cutting: auto (search length 0.85..1, width 0.8..1.3, height 0.8..1.2 for the best '
                     'fill of the boxes) or "kl,kw,kh" fixed factors on the length-fit scale, or 1,1,1 for none')
A = ap.parse_args(argv)
MID = A.id.upper()
WORK = A.work or os.path.dirname(os.path.abspath(A.report))
os.makedirs(WORK, exist_ok=True)
os.makedirs(os.path.dirname(os.path.abspath(A.out)), exist_ok=True)

boxes = json.load(open(A.boxes))
mach = boxes['machines'][MID]
VB = mach['bounds']
V_LEN = VB['max'][2] - VB['min'][2]
V_WID = VB['max'][0] - VB['min'][0]
V_HGT = VB['max'][1]

# vehicle <-> Blender
C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
Cn = np.array(C)


def m3(m):
    return np.array(m, dtype=float).reshape(3, 3)


# ---------------------------------------------------------------- owners (one per output node) with their OBBs in Blender coords
owners = []  # {node, key, piece_pos(v), piece_R(v), obbs:[(c_b, A_b cols, half)], vol}
for mod in mach['modules']:
    R = m3(mod['m'])
    P = np.array(mod['pos'], dtype=float)

    def obb(c, mm, s):
        cv = P + R @ np.array(c)
        Av = R @ m3(mm)
        return (Cn @ cv, Cn @ Av, np.array(s, dtype=float) / 2)

    if mod['mid']:
        w, h, L = mod['size']
        for suf, cz in (('_a', -L / 4), ('_b', L / 4)):
            owners.append(dict(node=mod['node'] + suf, key=mod['key'], pos=P, R=R,
                               obbs=[obb([0, 0, cz], [1, 0, 0, 0, 1, 0, 0, 0, 1], [w, h, L / 2])], vol=w * h * L / 2))
    else:
        obbs = [obb(sb['c'], sb['m'], sb['s']) for sb in mod['sub']]
        owners.append(dict(node=mod['node'], key=mod['key'], pos=P, R=R, obbs=obbs,
                           vol=sum(float(np.prod(o[2] * 2)) for o in obbs)))
log(MID, len(owners), 'owner nodes', 'vehicle box L x W x H = %.2f x %.2f x %.2f' % (V_LEN, V_WID, V_HGT))


def obb_dist(pts, o, pad=0.0):
    """signed-ish distance of points (N,3 Blender) to an OBB: <= 0 inside."""
    c, Ab, h = o
    loc = (pts - c) @ Ab  # local coords (columns of Ab are the box axes)
    q = np.abs(loc) - (h + pad)
    out = np.linalg.norm(np.maximum(q, 0), axis=1)
    inn = np.minimum(q.max(axis=1), 0)
    return out + inn


def owner_dist(pts, ow):
    return np.min(np.stack([obb_dist(pts, o) for o in ow['obbs']]), axis=0)


# ---------------------------------------------------------------- import
def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_join(path, name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == 'MESH']
    for o in new:
        o.select_set(False)
    # bake node transforms into the meshes
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.data = o.data.copy() if o.data.users > 1 else o.data
        o.data.transform(mw)
        o.matrix_world = Matrix.Identity(4)
    for o in new:
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    return ob


def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def verts_np(ob):
    n = len(ob.data.vertices)
    a = np.empty(n * 3)
    ob.data.vertices.foreach_get('co', a)
    return a.reshape(n, 3)


clear_scene()
low = import_join(A.low, 'low')
log('low-poly', tri_count(low), 'tris,', len(low.data.materials), 'materials')

# ---------------------------------------------------------------- orientation + scale -> vehicle frame
V0 = verts_np(low)
rng = np.random.default_rng(1)
samp = V0[rng.choice(len(V0), min(len(V0), 30000), replace=False)]


def placement(yaw_deg, pts, k=(1.0, 1.0, 1.0)):
    """matrix (Blender) that turns the model by yaw about Z, grounds it, centres x/y and scales the length to V_LEN.
    k = (length, width, height) factors on that scale (the squash). Ground stays at 0, centre stays centred.
    Nose convention: glTF +Z (Tripo's front view) is Blender -Y; vehicle +Z is Blender -Y too."""
    Rz = Matrix.Rotation(math.radians(yaw_deg), 4, 'Z')
    p = pts @ np.array(Rz.to_3x3()).T
    mn, mx = p.min(0), p.max(0)
    s = V_LEN / (mx[1] - mn[1])
    ctr = Vector(((mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, mn[2]))
    sv = (s * k[1], s * k[0], s * k[2])  # Blender x = width, y = length, z = height
    M = Matrix.Diagonal((*sv, 1)) @ Matrix.Translation(-ctr) @ Rz
    ext = (mx - mn) * np.array(sv)
    return M, s, ext


def inside_frac(M, tol):
    """share of the sample points that lie inside some owner box + tol"""
    p = samp @ np.array(M.to_3x3()).T + np.array(M.translation)
    d = np.min(np.stack([owner_dist(p, ow) for ow in owners]), axis=0)
    return float((d <= tol).mean())


def fit_score(M):
    p = samp @ np.array(M.to_3x3()).T + np.array(M.translation)
    d = np.min(np.stack([owner_dist(p, ow) for ow in owners]), axis=0)
    inside = float((d <= 0.05 * V_LEN / 10).mean())
    # how many owners get geometry (each box should hold something)
    filled = 0
    for ow in owners:
        filled += float((owner_dist(p, ow) <= 0).sum() > 5)
    return inside + 0.5 * filled / len(owners), inside, filled


yaws = [0, 90, 180, 270] if A.yaw == 'auto' else [float(A.yaw)]
cands = []
for y in yaws:
    M, s, ext = placement(y, V0)
    sc, inside, filled = fit_score(M)
    cands.append(dict(yaw=y, score=round(sc, 4), inside=round(inside, 4), boxes_with_geometry=int(filled), scale=s,
                      ext=[round(float(e), 3) for e in ext]))
    log('yaw %3d: score %.3f inside %.3f boxes filled %d/%d  ext W %.2f L %.2f H %.2f' % (y, sc, inside, filled, len(owners), *ext))
best = max(cands, key=lambda c: c['score'])
# squash: shrink or widen the whole model a little (length 0.85..1, width 0.8..1.3, height 0.8..1.2 on the length fit)
# when that puts clearly more of it inside the module boxes; every 1 % of change must buy 0.4 % more inside points.
SQ = (1.0, 1.0, 1.0)
squash_info = None
if not A.no_fit:
    if A.squash == 'auto':
        base_in = inside_frac(placement(best['yaw'], V0)[0], A.fit_tol)
        grid = []
        for kl in (1.0, 0.95, 0.9, 0.85):
            for kw in (1.3, 1.2, 1.1, 1.0, 0.9, 0.8):
                for kh in (1.2, 1.1, 1.0, 0.9, 0.8):
                    kw2, kh2 = kl * kw, kl * kh
                    if min(kw2, kh2) < 0.72:
                        continue
                    fin = inside_frac(placement(best['yaw'], V0, (kl, kw2, kh2))[0], A.fit_tol)
                    cost = abs(1 - kl) + abs(1 - kw2) + abs(1 - kh2)
                    grid.append(dict(k=[kl, round(kw2, 3), round(kh2, 3)], inside=round(fin, 4),
                                     score=round(fin - 0.4 * cost, 4)))
        g = max(grid, key=lambda r: r['score'])
        SQ = tuple(g['k'])
        squash_info = dict(base_inside=round(base_in, 4), chosen=g, top=sorted(grid, key=lambda r: -r['score'])[:5])
    else:
        SQ = tuple(float(x) for x in A.squash.split(','))
        squash_info = dict(chosen=dict(k=list(SQ)))
    log('squash (length, width, height) =', SQ, squash_info.get('base_inside'), '->', squash_info['chosen'].get('inside'))
M_ALIGN, SCALE, EXT = placement(best['yaw'], V0, SQ)
low.data.transform(M_ALIGN)
low.data.update()
log('chosen yaw', best['yaw'], 'scale %.4f' % SCALE)
fit = dict(yaw_deg=best['yaw'], candidates=cands, scale=SCALE,
           model_m=dict(width=float(EXT[0]), length=float(EXT[1]), height=float(EXT[2])),
           box_m=dict(width=V_WID, length=V_LEN, height=V_HGT),
           width_off_pct=round(100 * (EXT[0] / V_WID - 1), 1), height_off_pct=round(100 * (EXT[2] / V_HGT - 1), 1),
           squash=squash_info)
log('fit: width %+.1f %%, height %+.1f %% vs the vehicle box' % (fit['width_off_pct'], fit['height_off_pct']))

# ---------------------------------------------------------------- colour source
src_obj = None
if A.src == 'low' or not A.full:
    src_obj = low.copy()
    src_obj.data = low.data.copy()
    src_obj.name = 'colour_src'
    bpy.context.scene.collection.objects.link(src_obj)
    src_kind = 'low-poly (undecimated) Tripo textures'
else:
    src_obj = import_join(A.full, 'colour_src')
    # the full-detail model shares Tripo's space with the low-poly: same alignment
    src_obj.data.transform(M_ALIGN)
    src_obj.data.update()
    src_kind = 'full-detail model'
log('colour source:', src_kind, tri_count(src_obj), 'tris')


def emission_from_base(mat):
    """rewire a glTF material so its surface is Emission(base colour) (bake EMIT reads it)."""
    if not mat or not mat.use_nodes:
        return
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    out = next((n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if not bsdf or not out:
        return
    em = nt.nodes.new('ShaderNodeEmission')
    bc = bsdf.inputs['Base Color']
    if bc.links:
        nt.links.new(bc.links[0].from_socket, em.inputs['Color'])
    else:
        em.inputs['Color'].default_value = bc.default_value
    em.inputs['Strength'].default_value = 1.0
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])


for m in src_obj.data.materials:
    emission_from_base(m)

# ---------------------------------------------------------------- decimate, cut, cap (repeat with a lower target if over budget)
pre_tris = tri_count(low)
# Tripo meshes are many open, overlapping shells: a voxel remesh makes one closed skin first, so every planar cut gives
# a simple loop to cap. The old per-part UVs cannot share one atlas anyway; colour is baked onto a new atlas below.
if A.voxel > 0:  # optional: only for a model made of many open shells (it can lose thin parts; look at the stills)
    voxel = A.voxel
    md = low.modifiers.new('vox', 'REMESH')
    md.mode = 'VOXEL'
    md.voxel_size = voxel
    md.adaptivity = 0
    md.use_remove_disconnected = False
    md.use_smooth_shade = False
    bpy.context.view_layer.objects.active = low
    bpy.ops.object.modifier_apply(modifier='vox')
    log('voxel remesh %.3f m -> %d tris' % (voxel, tri_count(low)))
    # drop the remesh's tiny floating islands (under 0.025 % of the faces): they eat the triangle budget
    bmi = bmesh.new()
    bmi.from_mesh(low.data)
    seen, drop = set(), []
    lim = max(24, len(bmi.faces) // 4000)
    for f in bmi.faces:
        if f in seen:
            continue
        isl, stack = [], [f]
        seen.add(f)
        while stack:
            g = stack.pop()
            isl.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h not in seen:
                        seen.add(h)
                        stack.append(h)
        if len(isl) < lim:
            drop += isl
    bmesh.ops.delete(bmi, geom=drop, context='FACES')
    bmesh.ops.delete(bmi, geom=[v for v in bmi.verts if not v.link_faces], context='VERTS')
    bmi.to_mesh(low.data)
    bmi.free()
    log('dropped %d faces in small islands' % len(drop))
base_mesh = low.data.copy()


def decimate_to(target):
    low.data = base_mesh.copy()
    for _ in range(4):  # collapse can stall on one pass; repeat until under the target
        n = tri_count(low)
        if n <= target * 1.02:
            break
        md = low.modifiers.new('dec', 'DECIMATE')
        md.ratio = target / n
        md.use_collapse_triangulate = True
        bpy.context.view_layer.objects.active = low
        bpy.ops.object.modifier_apply(modifier='dec')


FIT = {}  # owner index -> dict(obb=(c, Ab, h), s=[3], lim=[3 or None], overflow_before, area_before, area_cut)


def main_obb(ow):
    return max(ow['obbs'], key=lambda o: float(np.prod(o[2])))


def overflow_axes(pts, o):
    """per box axis: how far the points stick out of the OBB o (m, >= 0)"""
    c, Ab, h = o
    loc = (pts - c) @ Ab
    return np.maximum(np.abs(loc).max(axis=0) - h, 0) if len(pts) else np.zeros(3)


def overflow_owner(pts, ow):
    """largest distance any point lies outside every box of the owner (m)"""
    if not len(pts):
        return 0.0
    return float(max(0.0, owner_dist(pts, ow).max()))


def fit_cut(bm, lay):
    """per owner: pick the squeeze per axis (>= fit_min) about the box centre, then cut away what would still stick
    out past box + fit_cut after the squeeze. The squeeze itself is applied after the bake (scale_owner)."""
    FIT.clear()
    tol, cutp, smin = A.fit_tol, A.fit_cut, A.fit_min
    for oi, ow in enumerate(owners):
        faces = [f for f in bm.faces if f[lay] == oi]
        if not faces:
            FIT[oi] = dict(obb=main_obb(ow), s=[1, 1, 1], lim=[None] * 3, overflow_before=0.0, area_before=0.0, area_cut=0.0)
            continue
        vs = list({v for f in faces for v in f.verts})
        P = np.array([v.co for v in vs])
        a0 = sum(f.calc_area() for f in faces)
        ob_before = overflow_owner(P, ow)
        o = main_obb(ow)
        c, Ab, h = o
        s = np.ones(3)
        lim = [None, None, None]
        if len(ow['obbs']) == 1 and A.fit_mode == 'clamp':
            m = np.percentile(np.abs((P - c) @ Ab), A.fit_pct, axis=0)
            for ax in range(3):
                if m[ax] - h[ax] > tol:
                    s[ax] = max(smin, (h[ax] + tol * 0.9) / m[ax])
        elif len(ow['obbs']) == 1:
            m = np.abs((P - c) @ Ab).max(axis=0)
            for ax in range(3):
                if m[ax] - h[ax] > tol:
                    s[ax] = max(smin, (h[ax] + tol * 0.9) / m[ax])
                    if m[ax] * s[ax] > h[ax] + tol:
                        lim[ax] = (h[ax] + cutp) / s[ax]
            for ax in range(3):
                if lim[ax] is None:
                    continue
                n = Ab[:, ax]
                for sgn in (-1, 1):
                    fs = [f for f in bm.faces if f[lay] == oi]
                    geom = list({e for f in fs for e in f.edges} | {v for f in fs for v in f.verts}) + fs
                    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(c + sgn * lim[ax] * n), plane_no=Vector(n), dist=1e-5)
                    fs = [f for f in bm.faces if f[lay] == oi]
                    kill = [f for f in fs if sgn * float((np.array(f.calc_center_median()) - c) @ n) > lim[ax]]
                    if kill:
                        bmesh.ops.delete(bm, geom=kill, context='FACES')
        elif A.fit_mode == 'cut':  # several sub-boxes (kit.tail): no squeeze, drop faces whose centre is past every sub-box + fit_cut
            fs = [f for f in bm.faces if f[lay] == oi]
            cen = np.array([f.calc_center_median() for f in fs])
            d = owner_dist(cen, ow)
            kill = [f for f, dd in zip(fs, d) if dd > cutp]
            if kill:
                bmesh.ops.delete(bm, geom=kill, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        a1 = sum(f.calc_area() for f in bm.faces if f[lay] == oi)
        FIT[oi] = dict(obb=o, s=[float(x) for x in s], lim=[None if x is None else float(x) for x in lim],
                       overflow_before=ob_before, area_before=a0, area_cut=a0 - a1)
    log('fit: ' + ', '.join('%s s=%s cut %.0f%%' % (owners[i]['node'], '/'.join('%.2f' % x for x in F['s']),
                                                     100 * F['area_cut'] / max(F['area_before'], 1e-9)) for i, F in FIT.items()))


def clamp_owner(pts, ow, pad):
    """press every point that lies outside all of the owner's boxes onto the nearest box grown by pad"""
    best = None
    for (c, Ab, h) in ow['obbs']:
        loc = (pts - c) @ Ab
        cl = np.clip(loc, -(h + pad), h + pad)
        q = c + cl @ Ab.T
        d = np.linalg.norm(q - pts, axis=1)
        if best is None:
            best, bd = q, d
        else:
            k = d < bd
            best[k], bd[k] = q[k], d[k]
    return best, bd > 1e-9


def scale_owner(pts, oi):
    """apply the fit squeeze (about the owner's main box centre, along its axes) to points in the vehicle (Blender) frame"""
    F = FIT.get(oi)
    if not F or F['s'] == [1, 1, 1]:
        return pts
    c, Ab, h = F['obb']
    loc = (pts - c) @ Ab
    return c + (loc * np.array(F['s'])) @ Ab.T


def cut_and_cap():
    bm = bmesh.new()
    bm.from_mesh(low.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    pad = 0.02 * V_LEN
    for ow in owners:
        for (c, Ab, h) in ow['obbs']:
            for ax in range(3):
                n = Ab[:, ax]
                for sgn in (-1, 1):
                    co = c + sgn * h[ax] * n
                    # only faces near this box (a vertex inside it padded by 2 % of the vehicle length)
                    bm.verts.index_update()
                    vco = np.array([v.co for v in bm.verts])
                    vin = np.all(np.abs((vco - c) @ Ab) <= h + pad, axis=1)
                    cand = [f for f in bm.faces if any(vin[v.index] for v in f.verts)]
                    if not cand:
                        continue
                    geom = list(set([e for f in cand for e in f.edges] + [v for f in cand for v in f.verts])) + cand
                    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(co), plane_no=Vector(n), dist=1e-5)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.faces.ensure_lookup_table()
    cent = np.array([f.calc_center_median() for f in bm.faces])
    D = np.stack([owner_dist(cent, ow) for ow in owners], axis=1)  # (F, owners)
    vols = np.array([ow['vol'] for ow in owners])
    inside = D <= 1e-5
    own = np.where(inside.any(1), np.argmin(np.where(inside, vols[None, :], np.inf), axis=1), np.argmin(D, axis=1))
    leftover = float((~inside.any(1)).mean())
    # split owners apart and cap each one closed
    lay = bm.faces.layers.int.new('owner')
    for f, o in zip(bm.faces, own):
        f[lay] = int(o)
    if not A.no_fit:
        fit_cut(bm, lay)
    split =[e for e in bm.edges if len(e.link_faces) >= 2 and len({f[lay] for f in e.link_faces}) > 1]
    bmesh.ops.split_edges(bm, edges=split)
    b0 = sum(1 for e in bm.edges if e.is_boundary)
    boundary = [e for e in bm.edges if e.is_boundary]
    res = bmesh.ops.holes_fill(bm, edges=boundary, sides=0)
    newf = set(res['faces'])
    rest = [e for e in bm.edges if e.is_boundary]
    log('boundary edges: %d before capping, %d after holes_fill' % (b0, len(rest)))
    for f in newf:
        nb = [g[lay] for e in f.edges for g in e.link_faces if g not in newf]
        f[lay] = max(set(nb), key=nb.count) if nb else 0
    tri = bmesh.ops.triangulate(bm, faces=list(newf), quad_method='BEAUTY', ngon_method='BEAUTY')
    bm.to_mesh(low.data)
    bm.free()
    low.data.update()
    return leftover, len(tri['faces']), len(newf)


target = int(A.max_tris * 0.8)
for attempt in range(4):
    decimate_to(target)
    dec_tris = tri_count(low)
    leftover_frac, cap_tris, holes = cut_and_cap()
    total = tri_count(low)
    log('target %d: decimated %d, cut + %d caps (%d cap tris) -> %d tris, %.1f %% of faces outside every box (to the nearest)'
        % (target, dec_tris, holes, cap_tris, total, 100 * leftover_frac))
    if total <= A.max_tris:
        break
    target = int(target * A.max_tris / total * 0.95)

# ---------------------------------------------------------------- one atlas UV + bake
for m in list(low.data.materials):
    pass
low.data.materials.clear()
mat = bpy.data.materials.new(MID.lower() + '_atlas')
mat.use_nodes = True
nt = mat.node_tree
bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
bsdf.inputs['Roughness'].default_value = 0.75
bsdf.inputs['Metallic'].default_value = 0.0
img = bpy.data.images.new(MID.lower() + '_atlas', A.atlas, A.atlas, alpha=False, float_buffer=False)
img.generated_color = (0.35, 0.36, 0.38, 1)
tex = nt.nodes.new('ShaderNodeTexImage')
tex.image = img
nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
nt.nodes.active = tex
low.data.materials.append(mat)

uv = low.data.uv_layers.new(name='atlas')
low.data.uv_layers.active = uv
uv.active_render = True
bpy.ops.object.select_all(action='DESELECT')
low.select_set(True)
bpy.context.view_layer.objects.active = low
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.004, area_weight=0.0, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')
# drop every other UV layer (the old Tripo ones)
for u in [u for u in low.data.uv_layers if u.name != 'atlas']:
    low.data.uv_layers.remove(u)
log('atlas UV done')

sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = 1
sc.render.bake.use_selected_to_active = True
sc.render.bake.use_cage = False
reach = 0.02 * V_LEN
sc.render.bake.cage_extrusion = reach
sc.render.bake.max_ray_distance = reach * 4
sc.render.bake.margin = 6
bpy.ops.object.select_all(action='DESELECT')
src_obj.select_set(True)
low.select_set(True)
bpy.context.view_layer.objects.active = low
tb = time.time()
bpy.ops.object.bake(type='EMIT', use_selected_to_active=True, cage_extrusion=reach, max_ray_distance=reach * 4, margin=6)
log('bake %.1fs' % (time.time() - tb))
# missed rays (big caps from the fit cut lie deep inside the hull) bake black: give every pure-black texel the
# machine's median colour so a cap reads as armour, not as a hole
_px = np.array(img.pixels[:]).reshape(-1, 4)
_blk = _px[:, :3].max(axis=1) < 0.004
_black_frac_raw = float(_blk.mean())
if (~_blk).any():
    _px[_blk, :3] = np.median(_px[~_blk, :3], axis=0) * 0.8
    img.pixels[:] = _px.ravel()
    img.update()
atlas_path = os.path.join(WORK, MID.lower() + '_atlas.jpg')
img.filepath_raw = atlas_path
img.file_format = 'JPEG'
sc.render.image_settings.quality = 90
img.save_render(atlas_path, scene=sc) if hasattr(img, 'save_render') else img.save()
img.filepath = atlas_path
img.source = 'FILE'
img.reload()
log('atlas', atlas_path)

# colour check: share of near-black texels inside the islands (missed rays bake black)
px = np.array(img.pixels[:]).reshape(A.atlas, A.atlas, 4)[..., :3]
mxp = px.max(axis=2)
covered = mxp > 0  # bake clears to black; the islands + margin are what was written
near_black = float(((mxp < 0.03) & covered).sum() / max(1, covered.sum()))
atlas_used = float(covered.mean())

bpy.data.objects.remove(src_obj, do_unlink=True)

# ---------------------------------------------------------------- separate by owner -> piece frame nodes
own_attr = low.data.attributes['owner']
fown = np.empty(len(low.data.polygons), dtype=np.int32)
own_attr.data.foreach_get('value', fown)
report_mods = []
out_objs = []
for oi, ow in enumerate(owners):
    sel = fown == oi
    me = low.data.copy()
    bmo = bmesh.new()
    bmo.from_mesh(me)
    bmo.faces.ensure_lookup_table()
    lay2 = bmo.faces.layers.int.get('owner')
    bmesh.ops.delete(bmo, geom=[f for f in bmo.faces if f[lay2] != oi], context='FACES')
    bmesh.ops.delete(bmo, geom=[v for v in bmo.verts if not v.link_faces], context='VERTS')
    # fit squeeze (the cut was done before the bake, so caps got colour); then measure what still sticks out
    fit_rep = None
    if not A.no_fit and len(bmo.verts):
        bmo.verts.ensure_lookup_table()
        Pv = np.array([v.co for v in bmo.verts])
        Ps = scale_owner(Pv, oi)
        n_clamped = 0
        if A.fit_mode == 'clamp':
            Ps, moved = clamp_owner(Ps, ow, A.fit_cut)
            n_clamped = int(moved.sum())
            # surface share pressed flat: faces with a clamped vertex
            mv = set(np.nonzero(moved)[0].tolist())
            bmo.verts.index_update()
            af = [(f.calc_area(), any(v.index in mv for v in f.verts)) for f in bmo.faces]
            tot = sum(a for a, _ in af)
            FIT.setdefault(oi, {})['area_before'] = tot
            FIT[oi]['area_cut'] = sum(a for a, k in af if k)
        for v, p in zip(bmo.verts, Ps):
            v.co = Vector(p)
        F = FIT.get(oi, {})
        o = F.get('obb', main_obb(ow))
        fit_rep = dict(overflow_before_m=round(F.get('overflow_before', 0.0), 3),
                       overflow_after_m=round(overflow_owner(Ps, ow), 3),
                       overflow_after_axes_m=[round(float(x), 3) for x in overflow_axes(Ps, o)],
                       scale=[round(x, 3) for x in F.get('s', [1, 1, 1])],
                       cut_at_unsqueezed_half_m=[None if x is None else round(x, 3) for x in F.get('lim', [None] * 3)],
                       mode=A.fit_mode, vertices_pressed=n_clamped,
                       area_cut_frac=round(F.get('area_cut', 0.0) / max(F.get('area_before', 0.0), 1e-9), 3))
    # vehicle (Blender) -> piece frame (Blender axes): p_v = R^T (v - pos); b = C p
    Rb = C @ Matrix(ow['R'].tolist()).transposed() @ C.transposed()
    Pb = C @ Vector(ow['pos'].tolist())
    bmesh.ops.translate(bmo, verts=bmo.verts[:], vec=-Pb)
    bmesh.ops.rotate(bmo, verts=bmo.verts[:], cent=Vector((0, 0, 0)), matrix=Rb)
    nonman = sum(1 for e in bmo.edges if not e.is_manifold)
    bnd = sum(1 for e in bmo.edges if e.is_boundary)
    bmo.to_mesh(me)
    bmo.free()
    if 'owner' in me.attributes:
        me.attributes.remove(me.attributes['owner'])
    ob = bpy.data.objects.new(ow['node'], me)
    sc.collection.objects.link(ob)
    out_objs.append(ob)
    v = verts_np(ob) if len(me.vertices) else np.zeros((1, 3))
    pv = v @ Cn  # Blender -> vehicle-axes (piece frame): p = C^T b
    mn, mx = pv.min(0), pv.max(0)
    piece_size = None
    for mod in mach['modules']:
        if mod['key'] == ow['key']:
            piece_size = mod['size']
    bx = np.array(piece_size, dtype=float)
    if ow['node'].endswith(('_a', '_b')):
        bx = bx * np.array([1, 1, 0.5])
    ext = mx - mn
    report_mods.append(dict(node=ow['node'], key=ow['key'], tris=sum(len(p.vertices) - 2 for p in me.polygons),
                            bounds_min=[round(float(x), 3) for x in mn], bounds_max=[round(float(x), 3) for x in mx],
                            box_size=[round(float(x), 3) for x in bx],
                            fill_per_axis=[round(float(e / b), 3) for e, b in zip(ext, bx)],
                            fill_volume=round(float(np.prod(np.minimum(ext, bx)) / np.prod(bx)), 3),
                            boundary_edges=bnd, non_manifold_edges=nonman, fit=fit_rep))
bpy.data.objects.remove(low, do_unlink=True)

# ---------------------------------------------------------------- export
bpy.ops.object.select_all(action='DESELECT')
for ob in out_objs:
    if len(ob.data.polygons):
        ob.select_set(True)
bpy.context.view_layer.objects.active = out_objs[0]
bpy.ops.export_scene.gltf(filepath=os.path.abspath(A.out), export_format='GLB', use_selection=True, export_yup=True,
                          export_apply=False, export_image_format='JPEG', export_jpeg_quality=90,
                          export_materials='EXPORT', export_normals=True, export_texcoords=True, export_animations=False)
log('exported', A.out, os.path.getsize(A.out) // 1024, 'KB')
if not A.no_blend:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(WORK, MID.lower() + '_modules.blend'), compress=True)

total_tris = sum(m['tris'] for m in report_mods)
report = dict(id=MID, low=os.path.abspath(A.low), full=os.path.abspath(A.full) if A.full else None, colour_source=src_kind,
              out=os.path.abspath(A.out), atlas=atlas_path, atlas_px=A.atlas, total_tris=total_tris, max_tris=A.max_tris,
              tris_before_decimate=pre_tris, leftover_face_frac=round(leftover_frac, 4), cap_triangles=cap_tris,
              atlas_near_black_frac=round(near_black, 4), atlas_black_filled_frac=round(_black_frac_raw, 4), atlas_used_frac=round(atlas_used, 4), fit=fit, modules=report_mods,
              empty_nodes=[m['node'] for m in report_mods if m['tris'] == 0],
              open_modules=[m['node'] for m in report_mods if m['boundary_edges']],
              fit_to_box=None if A.no_fit else dict(
                  tol_m=A.fit_tol, cut_m=A.fit_cut, min_scale=A.fit_min,
                  max_overflow_after_m=max([m['fit']['overflow_after_m'] for m in report_mods if m['fit']] or [0]),
                  max_overflow_before_m=max([m['fit']['overflow_before_m'] for m in report_mods if m['fit']] or [0]),
                  over_tol=[m['node'] for m in report_mods if m['fit'] and m['fit']['overflow_after_m'] > A.fit_tol + 1e-3]),
              seconds=round(time.time() - T0, 1))
json.dump(report, open(A.report, 'w'), indent=1)
log('report', A.report, 'total tris', total_tris)

if A.manifest:
    mpath = os.path.join(os.path.dirname(os.path.abspath(A.out)), 'manifest.json')
    try:
        man = json.load(open(mpath))
    except Exception:
        man = {}
    man.setdefault('machines', {})[MID] = {'file': os.path.basename(A.out)}
    json.dump(man, open(mpath, 'w'), indent=2)
    log('manifest entry', MID, '->', mpath)
