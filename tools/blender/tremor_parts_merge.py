"""Merge the mapper's proposal with the checker's review into mapping_merged.json (plain python, no Blender)."""
import json, os, sys
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "art/models/tremor/tripo/map")
prop = json.load(open(os.path.join(D, "mapping_proposed.json")))
rev = json.load(open(os.path.join(D, "mapping_review.json")))
out = json.loads(json.dumps(prop))
for c in out["cuts"]: c["source"] = "proposed"
by = {a["part"]: a for a in out["assignments"]}
applied = []
for d in rev["disagreements"]:
    if d["certainty"] in ("sure", "likely"):
        a = by[d["part"]]
        assert a["group"] == d["proposed"], (a, d)
        a["disputed"] = True; a["alt"] = d["better"]; a["alt_certainty"] = d["certainty"]; a["alt_reason"] = d["reason"]
        applied.append(d["part"])
for c in rev["missed_cuts"]:
    c = dict(c); c["source"] = "checker"; out["cuts"].append(c)
out["merge_notes"] = {"disputed_applied": applied,
    "unsure_not_applied": [d["part"] for d in rev["disagreements"] if d["certainty"] not in ("sure", "likely")],
    "checker_bad_cuts_not_applied": [b["part"] for b in rev.get("bad_cuts", [])],
    "cut_semantics": "below_group = side with coordinate < pos along axis (glTF axes); above_group = side > pos. Several cuts on one part are applied in listed order; when a later cut separates groups with the same base name (L/R), the piece keeps its earlier base and takes the new side suffix, otherwise it takes the new base and keeps its earlier L/R suffix."}
json.dump(out, open(os.path.join(D, "mapping_merged.json"), "w"), indent=1)
print("disputed", applied, "cuts", [(c["part"], c["axis"], c["pos"], c["source"]) for c in out["cuts"]])
