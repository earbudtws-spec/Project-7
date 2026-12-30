import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { zipSync, strToU8 } from 'fflate';
import { unionMesh, exportSolids, newId, localBox } from './model.js';

const vert = (mesh, i) => Array.from(mesh.vertProperties.subarray(i * mesh.numProp, i * mesh.numProp + 3));
const num = v => +v.toFixed(5);

export function toSTL(nodes) {
  const mesh = unionMesh(nodes);
  if (!mesh) return null;
  const count = mesh.triVerts.length / 3;
  const view = new DataView(new ArrayBuffer(84 + count * 50));
  view.setUint32(80, count, true);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let t = 0; t < count; t++) {
    [a, b, c].forEach((v, k) => v.fromArray(vert(mesh, mesh.triVerts[t * 3 + k])));
    new THREE.Triangle(a, b, c).getNormal(n);
    [n, a, b, c].flatMap(v => v.toArray()).forEach((f, k) => view.setFloat32(84 + t * 50 + k * 4, f, true));
  }
  return new Uint8Array(view.buffer);
}

export function toOBJ(nodes) {
  const mesh = unionMesh(nodes);
  if (!mesh) return null;
  const lines = ['# FormForge (millimetres, Z up)'];
  for (let i = 0; i < mesh.vertProperties.length / mesh.numProp; i++) lines.push('v ' + vert(mesh, i).map(num).join(' '));
  for (let t = 0; t < mesh.triVerts.length; t += 3) lines.push(`f ${mesh.triVerts[t] + 1} ${mesh.triVerts[t + 1] + 1} ${mesh.triVerts[t + 2] + 1}`);
  return strToU8(lines.join('\n') + '\n');
}

// 3MF keeps one coloured object per top-level shape.
export function to3MF(nodes) {
  const items = exportSolids(nodes).filter(s => !s.broken);
  if (!items.length) return null;
  const colors = items.map(s => `<base name="c" displaycolor="${s.node.color.toUpperCase()}"/>`).join('');
  const objects = items.map(({ solid }, k) => {
    const mesh = solid.getMesh();
    let v = '', f = '';
    for (let i = 0; i < mesh.vertProperties.length / mesh.numProp; i++) {
      const [x, y, z] = vert(mesh, i).map(num);
      v += `<vertex x="${x}" y="${y}" z="${z}"/>`;
    }
    for (let t = 0; t < mesh.triVerts.length; t += 3) f += `<triangle v1="${mesh.triVerts[t]}" v2="${mesh.triVerts[t + 1]}" v3="${mesh.triVerts[t + 2]}"/>`;
    return `<object id="${k + 2}" type="model" pid="1" pindex="${k}"><mesh><vertices>${v}</vertices><triangles>${f}</triangles></mesh></object>`;
  }).join('');
  const build = items.map((_, k) => `<item objectid="${k + 2}"/>`).join('');
  const xml = '<?xml version="1.0" encoding="UTF-8"?>';
  return zipSync({
    '[Content_Types].xml': strToU8(`${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`),
    '_rels/.rels': strToU8(`${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`),
    '3D/3dmodel.model': strToU8(`${xml}<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">${colors}</basematerials>${objects}</resources><build>${build}</build></model>`),
  });
}

export function importMesh(name, buffer) {
  let positions;
  if (/\.stl$/i.test(name)) positions = new STLLoader().parse(buffer).attributes.position.array;
  else if (/\.obj$/i.test(name)) {
    const parts = [];
    new OBJLoader().parse(new TextDecoder().decode(buffer)).traverse(o => { if (o.isMesh) parts.push(...o.geometry.attributes.position.array); });
    positions = Float32Array.from(parts);
  } else throw new Error('Choose an STL or OBJ file');
  if (!positions.length) throw new Error('No triangles found in that file');
  if (positions.length > 900000) throw new Error('Mesh is too large (over 100,000 triangles)');
  const box = new THREE.Box3().setFromArray(positions), c = box.getCenter(new THREE.Vector3()).toArray();
  const ids = new Map(), v = [], i = [];
  for (let k = 0; k < positions.length; k += 3) {
    const p = [0, 1, 2].map(a => Math.round((positions[k + a] - c[a]) * 1e4) / 1e4);
    const key = p.join();
    if (!ids.has(key)) { ids.set(key, v.length / 3); v.push(...p); }
    i.push(ids.get(key));
  }
  const node = { id: newId(), type: 'mesh', name: name.replace(/\.\w+$/, ''), p: { v, i }, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], color: '#8d8d99', hole: false };
  node.pos[2] = -localBox(node).min.z;
  return node;
}
