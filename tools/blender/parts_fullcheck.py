"""parts_fullcheck: count loose shells of the FULL Tripo model (merge by distance, separate loose, in C).
  Blender -b --python tools/blender/parts_fullcheck.py -- <id>"""
import bpy, sys, os
sys.path.insert(0, os.path.dirname(__file__))
import parts_lib as L
mid = sys.argv[sys.argv.index("--") + 1]
o = L.import_model(mid, "full")
nt = sum(len(p.vertices) - 2 for p in o.data.polygons)
print("FULL", mid, "tris", nt, "materials", [m.name for m in o.data.materials])
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.mesh.remove_doubles(threshold=1e-5); bpy.ops.mesh.separate(type="LOOSE"); bpy.ops.object.mode_set(mode="OBJECT")
obs = sorted([x for x in bpy.context.scene.objects if x.type == "MESH"], key=lambda x: -len(x.data.polygons))
print("FULL", mid, "shells", len(obs), "largest faces", [len(x.data.polygons) for x in obs[:12]])
