// Geometry engine. No DOM access, so it runs in Node tests too.
import Module from 'manifold-3d';
import * as THREE from 'three';
import opentype from 'opentype.js';

let M, CS, font;
export async function init(wasmUrl, fontBuffer) {
  const wasm = await Module(wasmUrl ? { locateFile: () => wasmUrl } : {});
  console.log('wasm loaded');
  wasm.setup();
  console.log('wasm set up');
  M = wasm.Manifold; CS = wasm.CrossSection; Mesh = wasm.Mesh;
  font = opentype.parse(fontBuffer);
}
let Mesh;

export const SHAPES = {
  box:        { label: 'Box', color: '#e5484d', p: { w: 20, d: 20, h: 20, radius: 0 } },
  cylinder:   { label: 'Cylinder', color: '#f76b15', p: { dia: 20, h: 20, sides: 48 } },
  sphere:     { label: 'Sphere', color: '#0090ff', p: { dia: 20, sides: 48 } },
  cone:       { label: 'Cone', color: '#8e4ec6', p: { dia: 20, top: 0, h: 20, sides: 48 } },
  pyramid:    { label: 'Pyramid', color: '#ffc53d', p: { w: 20, d: 20, h: 20 } },
  wedge:      { label: 'Wedge', color: '#46a758', p: { w: 20, d: 20, h: 20 } },
  roof:       { label: 'Roof', color: '#30a46c', p: { w: 20, d: 20, h: 12 } },
  dome:       { label: 'Dome', color: '#d6409f', p: { dia: 20, sides: 48 } },
  torus:      { label: 'Torus', color: '#0891b2', p: { dia: 30, thick: 6, sides: 48 } },
  tube:       { label: 'Tube', color: '#a18072', p: { dia: 20, wall: 3, h: 20, sides: 48 } },
  polygon:    { label: 'Polygon', color: '#5b5bd6', p: { dia: 20, h: 10, sides: 6 } },
  star:       { label: 'Star', color: '#f5a623', p: { dia: 24, h: 5, points: 5, inner: 0.45 } },
  heart:      { label: 'Heart', color: '#e93d82', p: { w: 24, h: 5 } },
  text:       { label: 'Text', color: '#12a594', p: { text: 'HELLO', size: 10, h: 3 } },
  gear:       { label: 'Gear', color: '#6e7b8b', p: { teeth: 16, module: 2, h: 6, bore: 6 } },
  bolt:       { label: 'Bolt', color: '#8d8d99', p: { dia: 10, length: 20, pitch: 1.5 } },
  nut:        { label: 'Nut', color: '#b5893d', p: { dia: 10, h: 8, pitch: 1.5, clearance: 0.3 } },
};

export const LIMITS = {
  sides: [3, 128], points: [3, 24], teeth: [6, 80], inner: [0.1, 0.95],
  radius: [0, 500], top: [0, 500], bore: [0, 500], clearance: [0, 2],
  pitch: [0.5, 10], length: [1, 300],
};
export function cleanParam(key, value) {
  if (key === 'text') return String(value).slice(0, 40);
  let v = Number(value);
  if (!Number.isFinite(v)) return null;
  const [lo, hi] = LIMITS[key] || [0.1, 1000];
  v = Math.min(hi, Math.max(lo, v));
  return ['sides', 'points', 'teeth'].includes(key) ? Math.round(v) : v;
}

const ring = (n, r, phase = 0) => Array.from({ length: n }, (_, i) => {
  const a = phase + (i / n) * Math.PI * 2;
  return [r(i) * Math.cos(a), r(i) * Math.sin(a)];
});
const prism = (poly, h) => M.extrude([poly], h, 0, 0, [1, 1], true);

// Single-start helical thread: a twisted extrusion of a cam-shaped section.
function thread(dia, length, pitch) {
  const R = dia / 2, depth = Math.min(pitch * 0.55, R * 0.4), n = 64;
  const poly = ring(n, i => R - depth * Math.abs((i / n) * 2 - 1));
  const turns = length / pitch;
  return M.extrude([poly], length, Math.max(2, Math.ceil(turns * 32)), turns * 360, [1, 1], true);
}

function textSolid({ text, size, h }) {
  const path = font.getPath(text || ' ', 0, 0, size * 1.4);
  const loops = [];
  let loop = [], last = [0, 0];
  const push = (x, y) => { loop.push([x, -y]); last = [x, y]; };
  for (const c of path.commands) {
    if (c.type === 'M') { loop = []; push(c.x, c.y); }
    else if (c.type === 'L') push(c.x, c.y);
    else if (c.type === 'Q' || c.type === 'C') {
      const [x0, y0] = last;
      for (let i = 1; i <= 8; i++) {
        const t = i / 8, u = 1 - t;
        if (c.type === 'Q') push(u * u * x0 + 2 * u * t * c.x1 + t * t * c.x, u * u * y0 + 2 * u * t * c.y1 + t * t * c.y);
        else push(u ** 3 * x0 + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t ** 3 * c.x,
                  u ** 3 * y0 + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t ** 3 * c.y);
      }
    } else if (c.type === 'Z' && loop.length > 2) loops.push(loop);
  }
  if (!loops.length) return M.cube([size, size, h], true);
  const cs = new CS(loops, 'EvenOdd');
  const raw = M.extrude(cs, h, 0, 0, [1, 1], true);
  const b = raw.boundingBox();
  return raw.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, 0]);
}

const BUILD = {
  box({ w, d, h, radius }) {
    const r = Math.min(radius, Math.min(w, d, h) / 2 - 0.01);
    if (r <= 0.05) return M.cube([w, d, h], true);
    const ball = M.sphere(r, 24), corners = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1])
      corners.push(ball.translate([x * (w / 2 - r), y * (d / 2 - r), z * (h / 2 - r)]));
    return M.hull(corners);
  },
  cylinder: ({ dia, h, sides }) => M.cylinder(h, dia / 2, dia / 2, sides, true),
  sphere: ({ dia, sides }) => M.sphere(dia / 2, sides),
  cone: ({ dia, top, h, sides }) => M.cylinder(h, dia / 2, top / 2, sides, true),
  pyramid: ({ w, d, h }) => M.hull([[-w/2,-d/2,-h/2],[w/2,-d/2,-h/2],[w/2,d/2,-h/2],[-w/2,d/2,-h/2],[0,0,h/2]]),
  wedge: ({ w, d, h }) => M.hull([[-w/2,-d/2,-h/2],[w/2,-d/2,-h/2],[w/2,d/2,-h/2],[-w/2,d/2,-h/2],[-w/2,-d/2,h/2],[-w/2,d/2,h/2]]),
  roof: ({ w, d, h }) => M.hull([[-w/2,-d/2,-h/2],[w/2,-d/2,-h/2],[w/2,d/2,-h/2],[-w/2,d/2,-h/2],[0,-d/2,h/2],[0,d/2,h/2]]),
  dome: ({ dia, sides }) => M.sphere(dia / 2, sides).trimByPlane([0, 0, 1], 0).translate([0, 0, -dia / 4]),
  torus({ dia, thick, sides }) {
    const t = Math.min(thick, dia / 2 - 0.1);
    const section = ring(32, () => t / 2).map(([x, y]) => [x + dia / 2 - t / 2, y]);
    return M.revolve([section], sides);
  },
  tube({ dia, wall, h, sides }) {
    const outer = M.cylinder(h, dia / 2, dia / 2, sides, true);
    const ri = dia / 2 - wall;
    return ri > 0.05 ? outer.subtract(M.cylinder(h + 2, ri, ri, sides, true)) : outer;
  },
  polygon: ({ dia, h, sides }) => prism(ring(sides, () => dia / 2), h),
  star: ({ dia, h, points, inner }) => prism(ring(points * 2, i => (i % 2 ? inner : 1) * dia / 2, Math.PI / 2), h),
  heart({ w, h }) {
    const poly = Array.from({ length: 80 }, (_, i) => {
      const t = -(i / 80) * Math.PI * 2;
      const x = 16 * Math.sin(t) ** 3;
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 2.5;
      return [x * w / 32, y * w / 32];
    });
    return prism(poly, h);
  },
  text: textSolid,
  gear({ teeth, module: m, h, bore }) {
    const rp = m * teeth / 2, ro = rp + m, ri = rp - 1.25 * m, step = Math.PI * 2 / teeth, poly = [];
    for (let i = 0; i < teeth; i++)
      for (const [f, r] of [[0, ri], [0.15, ri], [0.3, ro], [0.55, ro], [0.7, ri]])
        poly.push([r * Math.cos((i + f) * step), r * Math.sin((i + f) * step)]);
    const body = prism(poly, h), rb = Math.min(bore / 2, ri - 0.5);
    return rb > 0.05 ? body.subtract(M.cylinder(h + 2, rb, rb, 48, true)) : body;
  },
  bolt({ dia, length, pitch }) {
    const headH = dia * 0.65;
    const head = prism(ring(6, () => dia * 0.9), headH).translate([0, 0, -length / 2]);
    const shaft = thread(dia, length, pitch).translate([0, 0, headH / 2]);
    return head.add(shaft);
  },
  nut({ dia, h, pitch, clearance }) {
    const body = prism(ring(6, () => dia * 0.9), h);
    return body.subtract(thread(dia + clearance * 2, h + pitch * 2, pitch));
  },
};

let nextId = 1;
export const newId = () => `n${Date.now().toString(36)}${(nextId++).toString(36)}`;

export function makeNode(type) {
  const def = SHAPES[type];
  const node = { id: newId(), type, name: def.label, p: { ...def.p }, pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1], color: def.color, hole: false };
  const b = localBox(node);
  node.pos[2] = -b.min.z;
  return node;
}

export function matrixOf(n) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...n.rot.map(THREE.MathUtils.degToRad), 'XYZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(...n.pos), q, new THREE.Vector3(...n.scale));
}
export function setMatrix(n, m) {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(p, q, s);
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  const round = v => Math.round(v * 1e5) / 1e5 || 0;
  n.pos = p.toArray().map(round);
  n.rot = [e.x, e.y, e.z].map(v => round(THREE.MathUtils.radToDeg(v)));
  n.scale = s.toArray().map(round);
}

const cache = new Map();
const keyOf = n => JSON.stringify([n.type, n.p, n.op, n.color, n.children]);

// Returns { solid, colors: Map(originalID -> color), broken } in the node's own frame.
export function local(n) {
  const key = keyOf(n);
  let hit = cache.get(key);
  if (hit) return hit;
  if (cache.size > 400) cache.clear();
  const colors = new Map();
  let solid, broken = false;
  if (n.type === 'group') {
    const parts = n.children.map(c => {
      const r = local(c);
      r.colors.forEach((v, k) => colors.set(k, v));
      broken ||= r.broken;
      return { hole: c.hole, m: r.solid.transform(matrixOf(c).elements) };
    });
    const solids = parts.filter(p => !p.hole).map(p => p.m);
    const holes = parts.filter(p => p.hole).map(p => p.m);
    if (!solids.length) solid = M.union(holes);
    else {
      solid = n.op === 'intersect' ? M.intersection(solids) : M.union(solids);
      if (holes.length && n.op !== 'bundle') solid = solid.subtract(M.union(holes));
    }
  } else if (n.type === 'mesh') {
    try {
      const mesh = new Mesh({ numProp: 3, vertProperties: Float32Array.from(n.p.v), triVerts: Uint32Array.from(n.p.i) });
      mesh.merge();
      solid = new M(mesh).asOriginal();
    } catch {
      broken = true;
      solid = M.cube([1, 1, 1], true);
    }
    colors.set(solid.originalID(), n.color);
  } else {
    solid = BUILD[n.type](n.p).asOriginal();
    colors.set(solid.originalID(), n.color);
  }
  hit = { solid, colors, broken };
  cache.set(key, hit);
  return hit;
}

export const world = n => local(n).solid.transform(matrixOf(n).elements);

// Non-indexed triangles with a colour per vertex, in the node's own frame.
export function renderData(n) {
  if (n.type === 'group' && n.op === 'bundle') {
    const items = n.children.filter(c => !c.hidden).map(c => {
      const d = renderData(c), m = matrixOf(c);
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(d.position, 3));
      g.applyMatrix4(m);
      if (m.determinant() < 0) flip(g.attributes.position.array, d.color);
      return { position: g.attributes.position.array, color: d.color };
    });
    const join = k => Float32Array.from(items.flatMap(i => Array.from(i[k])));
    return { position: join('position'), color: join('color') };
  }
  if (n.type === 'mesh' && local(n).broken) {
    const position = new Float32Array(n.p.i.length * 3), color = new Float32Array(n.p.i.length * 3);
    const c = new THREE.Color(n.color);
    n.p.i.forEach((v, i) => { position.set(n.p.v.slice(v * 3, v * 3 + 3), i * 3); c.toArray(color, i * 3); });
    return { position, color };
  }
  const { solid, colors } = local(n);
  const mesh = solid.getMesh();
  const position = new Float32Array(mesh.triVerts.length * 3), color = new Float32Array(mesh.triVerts.length * 3);
  const c = new THREE.Color(n.color);
  let run = 0;
  for (let i = 0; i < mesh.triVerts.length; i++) {
    while (run + 1 < mesh.runIndex.length && i >= mesh.runIndex[run + 1]) run++;
    if (n.type === 'group') c.set(colors.get(mesh.runOriginalID[run]) || n.color);
    const v = mesh.triVerts[i] * mesh.numProp;
    position.set(mesh.vertProperties.subarray(v, v + 3), i * 3);
    c.toArray(color, i * 3);
  }
  return { position, color };
}
function flip(...arrays) {
  for (const a of arrays) for (let i = 0; i < a.length; i += 9) {
    const t = a.slice(i + 3, i + 6);
    a.copyWithin(i + 3, i + 6, i + 9);
    a.set(t, i + 6);
  }
}

export function localBox(n) {
  if (n.type === 'mesh' && local(n).broken) {
    const b = new THREE.Box3();
    for (let i = 0; i < n.p.v.length; i += 3) b.expandByPoint(new THREE.Vector3(...n.p.v.slice(i, i + 3)));
    return b;
  }
  const b = local(n).solid.boundingBox();
  return new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max));
}
export function worldBox(nodes) {
  const out = new THREE.Box3();
  for (const n of nodes) {
    const b = world(n).boundingBox();
    out.union(new THREE.Box3(new THREE.Vector3(...b.min), new THREE.Vector3(...b.max)));
  }
  return out;
}

// ---- operations on lists of nodes ----
export function group(nodes, op = 'union') {
  const center = worldBox(nodes).getCenter(new THREE.Vector3());
  const children = structuredCopy(nodes);
  for (const c of children) c.pos = [c.pos[0] - center.x, c.pos[1] - center.y, c.pos[2] - center.z];
  const first = nodes.find(n => !n.hole) || nodes[0];
  return { id: newId(), type: 'group', op, name: 'Group', p: {}, children, pos: center.toArray(), rot: [0, 0, 0], scale: [1, 1, 1], color: first.color, hole: nodes.every(n => n.hole) };
}
export function ungroup(g) {
  return g.children.map(c => {
    const n = { ...structuredCopy(c), id: newId() };
    setMatrix(n, matrixOf(g).multiply(matrixOf(c)));
    if (g.hole) n.hole = true;
    return n;
  });
}
export function align(nodes, axis, mode) {
  const i = 'xyz'.indexOf(axis);
  const all = worldBox(nodes);
  const pick = b => mode === 'min' ? b.min.getComponent(i) : mode === 'max' ? b.max.getComponent(i) : (b.min.getComponent(i) + b.max.getComponent(i)) / 2;
  const target = pick(all);
  for (const n of nodes) n.pos[i] += target - pick(worldBox([n]));
}
export function mirror(nodes, axis) {
  const c = worldBox(nodes).getCenter(new THREE.Vector3());
  const s = new THREE.Vector3(1, 1, 1).setComponent('xyz'.indexOf(axis), -1);
  const m = new THREE.Matrix4().makeTranslation(c.x, c.y, c.z)
    .multiply(new THREE.Matrix4().makeScale(s.x, s.y, s.z))
    .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  for (const n of nodes) setMatrix(n, m.clone().multiply(matrixOf(n)));
}
export function drop(nodes) {
  for (const n of nodes) n.pos[2] -= worldBox([n]).min.z;
}
export const structuredCopy = v => JSON.parse(JSON.stringify(v));
export function linearPattern(nodes, count, step) {
  const out = [];
  for (let k = 1; k < count; k++) for (const n of nodes)
    out.push({ ...structuredCopy(n), id: newId(), pos: n.pos.map((v, i) => v + step[i] * k) });
  return out;
}
// Copies spread evenly on a circle around the vertical axis through (cx, cy).
export function circularPattern(nodes, count, cx, cy) {
  const out = [];
  for (let k = 1; k < count; k++) {
    const m = new THREE.Matrix4().makeTranslation(cx, cy, 0)
      .multiply(new THREE.Matrix4().makeRotationZ(k * Math.PI * 2 / count))
      .multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, 0));
    for (const n of nodes) {
      const copy = { ...structuredCopy(n), id: newId() };
      setMatrix(copy, m.clone().multiply(matrixOf(n)));
      out.push(copy);
    }
  }
  return out;
}

// One solid per visible colour-bearing object, with top-level holes ignored.
export function exportSolids(nodes) {
  return nodes.filter(n => !n.hidden && !n.hole).map(n => ({ node: n, solid: world(n), broken: local(n).broken }));
}
export function stats(nodes) {
  const solids = exportSolids(nodes).filter(s => !s.broken).map(s => s.solid);
  if (!solids.length) return { volume: 0, grams: 0 };
  const volume = M.union(solids).volume();
  return { volume, grams: volume / 1000 * 1.24 };
}
export function unionMesh(nodes) {
  const items = exportSolids(nodes);
  const good = items.filter(s => !s.broken).map(s => s.solid);
  return good.length ? M.union(good).getMesh() : null;
}
