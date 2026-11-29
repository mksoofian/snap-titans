"""
parts_lib: shared helpers for the whole-parts cut (parts_analyse.py, parts_cut.py).
Frames: everything here works in the GAME vehicle frame (glTF: x = width, y = up, z = forward, metres), the frame of
boxes.json (origin on the ground under the footprint centre). A Tripo model is brought into it exactly like
game/tools/blender/whole_vehicle.py does (ground at y = 0, XZ bbox centred, one uniform scale from whole_vehicle.json).
"""
import bpy, json, os
import numpy as np

ROOT = "/Users/homehub/Documents/Games/Unreal01/snap-titans"
SRC = f"{ROOT}/art/concept/mythic/models"
SCRATCH = f"{ROOT}/.work/round2/parts"
BOXES = f"{SCRATCH}/boxes.json"  # regenerated from the current data.ts (tools/mythic_boxes.ts bundled to scratch)
WHOLE = f"{ROOT}/game/tools/blender/whole_vehicle.json"
UP = {"kitsune": "KITSUNE", "behemoth": "BEHEMOTH", "ladon": "LADON", "phoenix": "PHOENIX", "aspidochelone": "ASPIDOCHELONE"}


def load_boxes(mid):
    return json.load(open(BOXES))["machines"][UP[mid]]


def import_model(mid, which="lowpoly"):
    """Import the Tripo GLB, join, bake transforms. Returns the object (Blender frame, raw Tripo units)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    fn = f"{SRC}/{mid}/tripo/{mid}_lowpoly.glb" if which == "lowpoly" else f"{SRC}/{mid}/tripo/{mid}.glb"
    bpy.ops.import_scene.gltf(filepath=fn)
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes: o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1: bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for e in [e for e in bpy.context.scene.objects if e.type != "MESH"]: bpy.data.objects.remove(e)
    return o


def to_game_frame(o, mid):
    """Move the object's mesh into the game vehicle frame at the whole-vehicle scale.
    Blender (x, y, z) -> game (x, z, -y). The object keeps identity transform; its mesh coords become game coords
    stored as Blender coords (gx, gy, gz) directly, so all later maths is in game axes."""
    s = json.load(open(WHOLE))[mid]["scale"]
    me = o.data
    n = len(me.vertices)
    co = np.empty(n * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    lo, hi = co.min(0), co.max(0)
    cx, cy = (hi[0] + lo[0]) / 2, (hi[1] + lo[1]) / 2
    g = np.empty_like(co)
    g[:, 0] = (co[:, 0] - cx) * s
    g[:, 1] = (co[:, 2] - lo[2]) * s
    g[:, 2] = -(co[:, 1] - cy) * s
    me.vertices.foreach_set("co", g.ravel())
    # the swap of axes (x, z, -y) is a proper rotation, so face winding and normals stay valid
    me.update()
    return s


def mesh_arrays(o):
    me = o.data
    me.calc_loop_triangles()
    n = len(me.vertices)
    co = np.empty(n * 3); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
    nt = len(me.loop_triangles)
    tv = np.empty(nt * 3, dtype=np.int64); me.loop_triangles.foreach_get("vertices", tv); tv = tv.reshape(-1, 3)
    tp = np.empty(nt, dtype=np.int64); me.loop_triangles.foreach_get("polygon_index", tp)
    return co, tv, tp


def components(co, faces_v, weld=1e-4):
    """Connected components over welded positions (glTF splits vertices at UV seams). faces_v: list of vertex index
    arrays per face (any length). Returns (comp label per face, number of comps)."""
    q = np.round(co / weld).astype(np.int64)
    _, wid = np.unique(q, axis=0, return_inverse=True)
    wid = wid.ravel()
    parent = np.arange(wid.max() + 1)

    def find(a):
        r = a
        while parent[r] != r: r = parent[r]
        while parent[a] != r: parent[a], a = r, parent[a]
        return r
    for fv in faces_v:
        w = wid[fv]
        r0 = find(w[0])
        for x in w[1:]:
            r = find(x)
            if r != r0: parent[r] = r0
    roots = np.array([find(x) for x in range(len(parent))])
    _, lab = np.unique(roots, return_inverse=True)
    flab = np.array([lab[wid[fv[0]]] for fv in faces_v])
    _, flab = np.unique(flab, return_inverse=True)
    return flab, flab.max() + 1


def module_frames(box):
    """piece frame -> vehicle frame: v = R p + pos. R from the row-major m."""
    R = np.array(box["m"], dtype=float).reshape(3, 3)
    return R, np.array(box["pos"], dtype=float)


def in_box(pts, box, pad=0.0, sub_all=True):
    """points (vehicle frame) inside the module's boxes (main + sub boxes), with padding."""
    R, t = module_frames(box)
    p = (pts - t) @ R  # vehicle -> piece: R^T (v - t)
    inside = np.zeros(len(pts), dtype=bool)
    subs = box["sub"] if sub_all else box["sub"][:1]
    for s in subs:
        Rs = np.array(s["m"], dtype=float).reshape(3, 3)
        q = (p - np.array(s["c"])) @ Rs
        h = np.array(s["s"]) / 2 + pad
        inside |= np.all(np.abs(q) <= h, axis=1)
    return inside


def box_distance(pts, box):
    """distance outside the main box (0 inside), vehicle frame points."""
    R, t = module_frames(box)
    p = (pts - t) @ R
    best = None
    for s in box["sub"]:
        Rs = np.array(s["m"], dtype=float).reshape(3, 3)
        q = (p - np.array(s["c"])) @ Rs
        h = np.array(s["s"]) / 2
        d = np.linalg.norm(np.maximum(np.abs(q) - h, 0), axis=1)
        best = d if best is None else np.minimum(best, d)
    return best
