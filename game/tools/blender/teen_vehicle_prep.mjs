// Teen vehicle prep (called by teen_vehicles.py; node, no Blender).
//   node teen_vehicle_prep.mjs <meshoptimizer dir> <in meshopt glb> <out glb> <target tris>
// Decodes the Tripo EXT_meshopt_compression GLB (Blender cannot read it), pre-simplifies the ~4.8 M triangle welded
// mesh to <target tris> with meshoptimizer (UV seams kept: seam vertices only collapse along the seam), drops the
// normal / ORM / normal-map data and writes a plain GLB: POSITION + TEXCOORD_0 + uint32 indices + the base colour JPEG.
// Keeps Blender's memory low on the 8 GB Mac (the full mesh is ~1.5 GB inside Blender).
import fs from 'fs';

const [dir, inp, out, targetStr] = process.argv.slice(2);
const target = parseInt(targetStr, 10);
const { MeshoptDecoder } = await import(`file://${dir}/meshopt_decoder.module.js`);
const { MeshoptSimplifier } = await import(`file://${dir}/meshopt_simplifier.module.js`);
await MeshoptDecoder.ready; await MeshoptSimplifier.ready;

const b = fs.readFileSync(inp);
let off = 12, j, bin;
while (off < b.length) {
  const len = b.readUInt32LE(off), type = b.readUInt32LE(off + 4);
  const chunk = b.subarray(off + 8, off + 8 + len);
  if (type === 0x4E4F534A) j = JSON.parse(chunk.toString()); else if (!bin) bin = chunk;
  off += 8 + len;
}
const view = (i) => {
  const bv = j.bufferViews[i];
  const ext = bv.extensions && bv.extensions.EXT_meshopt_compression;
  if (ext) {
    const src = bin.subarray(ext.byteOffset || 0, (ext.byteOffset || 0) + ext.byteLength);
    const data = new Uint8Array(ext.count * ext.byteStride);
    MeshoptDecoder.decodeGltfBuffer(data, ext.count, ext.byteStride, src, ext.mode, ext.filter);
    return { data, stride: ext.byteStride };
  }
  return { data: new Uint8Array(bin.buffer, bin.byteOffset + (bv.byteOffset || 0), bv.byteLength), stride: bv.byteStride };
};
const prim = j.meshes[0].primitives[0];
const acc = (k) => j.accessors[k];
function floats(ai, n) {
  const a = acc(ai); if (a.componentType !== 5126) throw new Error('expected float accessor ' + ai);
  const { data, stride } = view(a.bufferView);
  const st = stride || n * 4, base = a.byteOffset || 0;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const r = new Float32Array(a.count * n);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < n; c++) r[i * n + c] = dv.getFloat32(base + i * st + c * 4, true);
  return r;
}
const pos = floats(prim.attributes.POSITION, 3);
const uv = floats(prim.attributes.TEXCOORD_0, 2);
const ia = acc(prim.indices);
const iv = view(ia.bufferView);
let idx;
if (ia.componentType === 5125) idx = new Uint32Array(iv.data.buffer.slice(iv.data.byteOffset + (ia.byteOffset || 0), iv.data.byteOffset + (ia.byteOffset || 0) + ia.count * 4));
else if (ia.componentType === 5123) idx = Uint32Array.from(new Uint16Array(iv.data.buffer, iv.data.byteOffset + (ia.byteOffset || 0), ia.count));
else throw new Error('index type');
const nv = pos.length / 3, nt0 = idx.length / 3;

let [sidx, err] = target * 3 < idx.length ? MeshoptSimplifier.simplify(idx, pos, 3, target * 3, 0.05) : [idx, 0];
// compact
const remap = new Int32Array(nv).fill(-1); let k = 0;
for (let i = 0; i < sidx.length; i++) { const v = sidx[i]; if (remap[v] < 0) remap[v] = k++; }
const P = new Float32Array(k * 3), U = new Float32Array(k * 2), I = new Uint32Array(sidx.length);
for (let v = 0; v < nv; v++) { const r = remap[v]; if (r < 0) continue; P.set(pos.subarray(v * 3, v * 3 + 3), r * 3); U.set(uv.subarray(v * 2, v * 2 + 2), r * 2); }
for (let i = 0; i < sidx.length; i++) I[i] = remap[sidx[i]];
const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < k; i++) for (let c = 0; c < 3; c++) { const x = P[i * 3 + c]; if (x < mn[c]) mn[c] = x; if (x > mx[c]) mx[c] = x; }

// base colour image
const mat = j.materials[prim.material];
const img = j.images[j.textures[mat.pbrMetallicRoughness.baseColorTexture.index].source];
const imgBytes = view(img.bufferView).data;

const pad = (n) => (n + 3) & ~3;
const chunks = []; let size = 0; const views = [];
for (const [data, target] of [[P, 34962], [U, 34962], [I, 34963], [imgBytes, undefined]]) {
  const u8 = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const v = { buffer: 0, byteOffset: size, byteLength: u8.length }; if (target) v.target = target;
  views.push(v); chunks.push(u8); size = pad(size + u8.length);
}
const nj = {
  asset: { version: '2.0', generator: 'snap-titans teen_vehicle_prep' },
  scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'tripo', mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] }],
  materials: [{ name: 'tripo', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 } }],
  textures: [{ source: 0 }], images: [{ bufferView: 3, mimeType: img.mimeType || 'image/jpeg' }],
  accessors: [
    { bufferView: 0, componentType: 5126, count: k, type: 'VEC3', min: mn, max: mx },
    { bufferView: 1, componentType: 5126, count: k, type: 'VEC2' },
    { bufferView: 2, componentType: 5125, count: I.length, type: 'SCALAR' },
  ],
  bufferViews: views, buffers: [{ byteLength: size }],
};
const nb = Buffer.alloc(size); let o = 0; for (const p of chunks) { nb.set(p, o); o = pad(o + p.length); }
let js = Buffer.from(JSON.stringify(nj)); const jp = pad(js.length); js = Buffer.concat([js, Buffer.alloc(jp - js.length, 0x20)]);
const head = Buffer.alloc(12); head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + jp + 8 + size, 8);
const ch = (len, t) => { const h = Buffer.alloc(8); h.writeUInt32LE(len, 0); h.writeUInt32LE(t, 4); return h; };
fs.writeFileSync(out, Buffer.concat([head, ch(jp, 0x4E4F534A), js, ch(size, 0x004E4942), nb]));
console.log(JSON.stringify({ PREP: out, src_tris: nt0, src_verts: nv, tris: I.length / 3, verts: k, error: err, min: mn, max: mx }));
