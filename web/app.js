import './polyfill.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as M from './model.js';
import { toSTL, toOBJ, to3MF, importMesh } from './io.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = v => Math.round(v * 100) / 100;
const SNAPS = [1, 0.5, 0.1, 0, 5, 2];
const COLORS = ['#e5484d', '#f76b15', '#ffc53d', '#46a758', '#12a594', '#0090ff', '#5b5bd6', '#8e4ec6', '#e93d82', '#8d8d99', '#f2f2f2', '#222831'];

let doc = { id: M.newId(), name: 'Untitled', nodes: [] };
let selected = new Set(), multi = false, mode = 'translate', snap = 1, sheet = null;
let past = [], future = [], saved = '[]', repeat = null;

// ---- scene ----
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
$('#view').append(renderer.domElement);
const scene = new THREE.Scene();
const persp = new THREE.PerspectiveCamera(40, 1, 1, 20000);
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -20000, 20000);
let camera = persp;
for (const c of [persp, ortho]) c.up.set(0, 0, 1);
scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 2));
const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(60, -80, 120); scene.add(sun);
for (const [step, color, z] of [[1, 0xc9dbee, -0.04], [10, 0x7fa8d4, -0.02]]) {
  const g = new THREE.GridHelper(200, 200 / step, color, color);
  g.rotation.x = Math.PI / 2; g.position.z = z;
  if (step === 1) { g.material.transparent = true; g.material.opacity = 0.45; }
  scene.add(g);
}
const objects = new THREE.Group(); scene.add(objects);
const pivot = new THREE.Object3D(); scene.add(pivot);

// Registered before the camera controls so a drag on a selected shape moves it instead of orbiting.
let press = null;
const fingers = new Set();
$('#view').addEventListener('pointerdown', onDown, true);

const orbit = new OrbitControls(camera, renderer.domElement);
const tc = new TransformControls(camera, renderer.domElement);
tc.setSize(1.1);
scene.add(tc.getHelper());

let queued = false;
function draw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; renderer.render(scene, camera); });
}
orbit.addEventListener('change', draw);
tc.addEventListener('change', draw);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  persp.aspect = w / h; persp.updateProjectionMatrix();
  const half = 90;
  ortho.left = -half * Math.max(1, w / h); ortho.right = -ortho.left;
  ortho.top = half * Math.max(1, h / w); ortho.bottom = -ortho.top;
  ortho.updateProjectionMatrix();
  draw();
}
addEventListener('resize', resize);

function view(dir) {
  const d = new THREE.Vector3(...dir).normalize().multiplyScalar(innerWidth < innerHeight ? 330 : 230);
  orbit.target.set(0, 0, 0); camera.position.copy(d); camera.zoom = 1; camera.updateProjectionMatrix(); orbit.update(); draw();
}
function fit() {
  const list = sel().length ? sel() : doc.nodes.filter(n => !n.hidden);
  if (!list.length) return view([0.6, -1, 0.8]);
  const box = M.worldBox(list), c = box.getCenter(new THREE.Vector3()), r = Math.max(10, box.getSize(new THREE.Vector3()).length() / 2);
  const dir = camera.position.clone().sub(orbit.target).normalize();
  orbit.target.copy(c);
  camera.position.copy(c).addScaledVector(dir, r * (innerWidth < innerHeight ? 6 : 4));
  if (camera === ortho) { camera.zoom = 70 / r; camera.updateProjectionMatrix(); }
  orbit.update(); draw();
}

// ---- document ----
const sel = () => doc.nodes.filter(n => selected.has(n.id) && !n.hidden);
const editable = () => sel().filter(n => !n.locked);
const meshOf = id => objects.children.find(o => o.userData.id === id);

function build(n) {
  const d = M.renderData(n);
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(d.position, 3));
  g.setAttribute('color', new THREE.BufferAttribute(d.color, 3));
  if (d.position.length < 600000) g = toCreasedNormals(g, Math.PI / 5); else g.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: !n.hole, color: n.hole ? 0x8895a7 : 0xffffff, transparent: n.hole, opacity: n.hole ? 0.45 : 1, depthWrite: !n.hole, roughness: 0.65 });
  const mesh = new THREE.Mesh(g, material);
  mesh.userData.id = n.id;
  place(mesh, n);
  if (selected.has(n.id)) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 25), new THREE.LineBasicMaterial({ color: n.locked ? 0x888888 : 0x00b7ff })));
  return mesh;
}
function place(o, n) {
  o.position.set(...n.pos);
  o.rotation.set(...n.rot.map(THREE.MathUtils.degToRad), 'XYZ');
  o.scale.set(...n.scale);
}
function refresh() {
  for (const o of objects.children) o.traverse(c => { c.geometry?.dispose(); c.material?.dispose(); });
  objects.clear();
  for (const n of doc.nodes) {
    if (n.hidden) continue;
    try { objects.add(build(n)); } catch (e) { console.error(e); toast(`Could not build ${n.name}`); }
  }
  attach(); tools(); draw();
  $('#name').textContent = doc.name;
  if (sheet === 'props') showProps();
}
function attach() {
  tc.detach();
  const list = editable();
  if (!list.length || mode === 'none') return;
  if (list.length === 1) tc.attach(meshOf(list[0].id));
  else {
    M.worldBox(list).getCenter(pivot.position);
    pivot.rotation.set(0, 0, 0); pivot.scale.set(1, 1, 1);
    tc.attach(pivot);
  }
  tc.setMode(mode);
  tc.setSpace(mode === 'scale' ? 'local' : 'world');
}

// Call after changing doc.nodes: records undo and saves.
function commit() {
  const now = JSON.stringify(doc.nodes);
  if (now !== saved) { past.push(saved); if (past.length > 80) past.shift(); future = []; saved = now; }
  persist(); refresh();
}
function travel(from, to) {
  if (!from.length) return;
  to.push(saved); saved = from.pop(); doc.nodes = JSON.parse(saved);
  selected = new Set([...selected].filter(id => doc.nodes.some(n => n.id === id)));
  persist(); refresh();
}

// ---- storage ----
const db = new Promise((ok, fail) => {
  const r = indexedDB.open('formforge', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error);
});
const tx = async (kind, fn) => new Promise(async (ok, fail) => {
  const t = (await db).transaction('docs', kind), r = fn(t.objectStore('docs'));
  t.oncomplete = () => ok(r.result); t.onerror = () => fail(t.error);
});
function persist() {
  tx('readwrite', s => s.put({ ...doc, updated: Date.now() })).catch(() => toast('Could not save on this device'));
  try { localStorage.setItem('last', doc.id); } catch {}
}
function load(d) {
  doc = { id: d.id, name: d.name, nodes: d.nodes };
  selected.clear(); past = []; future = []; repeat = null; saved = JSON.stringify(doc.nodes);
  persist(); refresh();
}

// Keeps only known fields with sane values from a project file.
function clean(n, depth = 0) {
  if (!n || depth > 12 || !(n.type in M.SHAPES || n.type === 'group' || n.type === 'mesh')) throw new Error('Not a FormForge project');
  const vec = (v, d) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) ? v : d;
  const out = { id: M.newId(), type: n.type, name: String(n.name || n.type).slice(0, 60), pos: vec(n.pos, [0, 0, 0]), rot: vec(n.rot, [0, 0, 0]), scale: vec(n.scale, [1, 1, 1]), color: /^#[0-9a-f]{6}$/i.test(n.color) ? n.color : '#8d8d99', hole: !!n.hole, locked: !!n.locked, hidden: !!n.hidden, p: {} };
  if (n.type === 'group') Object.assign(out, { op: ['union', 'intersect', 'bundle'].includes(n.op) ? n.op : 'union', children: n.children.map(c => clean(c, depth + 1)) });
  else if (n.type === 'mesh') {
    if (!n.p.v.every(Number.isFinite) || !n.p.i.every(i => Number.isInteger(i) && i >= 0 && i < n.p.v.length / 3)) throw new Error('Damaged mesh in project');
    out.p = { v: n.p.v, i: n.p.i };
  } else for (const [k, d] of Object.entries(M.SHAPES[n.type].p)) out.p[k] = M.cleanParam(k, n.p?.[k] ?? d) ?? d;
  return out;
}

// ---- touch ----
const ray = new THREE.Raycaster();
function cast(e) {
  ray.setFromCamera({ x: e.clientX / innerWidth * 2 - 1, y: -e.clientY / innerHeight * 2 + 1 }, camera);
  return ray;
}
const hitAt = e => cast(e).intersectObjects(objects.children, false)[0];
function onDown(e) {
  fingers.add(e.pointerId);
  if (fingers.size > 1) { press = null; return; }
  const hit = hitAt(e);
  press = { x: e.clientX, y: e.clientY, hit: hit?.object.userData.id, point: hit?.point, moving: false };
  // A gizmo drag, if this press is on a handle, is picked up in 'dragging-changed' below.
  if (hit && editable().some(n => n.id === press.hit)) { press.canMove = true; orbit.enabled = false; }
}
addEventListener('pointermove', e => {
  if (!press || tc.dragging || Math.hypot(e.clientX - press.x, e.clientY - press.y) < 8) return;
  if (!press.canMove) { press.moved = true; return; }
  if (!press.moving) {
    press.moving = true;
    press.start = editable().map(n => ({ n, pos: [...n.pos] }));
    press.plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -press.point.z);
    tc.detach();
  }
  const to = cast(e).ray.intersectPlane(press.plane, new THREE.Vector3());
  if (!to) return;
  const step = v => snap ? Math.round(v / snap) * snap : v;
  const dx = step(to.x - press.point.x), dy = step(to.y - press.point.y);
  for (const { n, pos } of press.start) { n.pos = [pos[0] + dx, pos[1] + dy, pos[2]]; meshOf(n.id).position.set(...n.pos); }
  $('#hint').textContent = `moved X ${fmt(dx)}  Y ${fmt(dy)} mm`;
  draw();
});
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, e => {
  fingers.delete(e.pointerId);
  orbit.enabled = !tc.dragging;
  const p = press; press = null;
  if (!p) return;
  if (p.moving) return commit();
  if (p.moved || p.gizmo || type === 'pointercancel' || e.target !== renderer.domElement) return;
  if (p.hit) {
    if (multi) selected.has(p.hit) ? selected.delete(p.hit) : selected.add(p.hit);
    else selected = new Set([p.hit]);
  } else if (!multi) selected.clear();
  refresh();
});

let drag = null;
tc.addEventListener('dragging-changed', e => {
  orbit.enabled = !e.value;
  if (e.value) {
    if (press) { press.gizmo = true; press.canMove = false; }
    const o = tc.object;
    o.updateMatrix();
    drag = { pos: o.position.clone(), scale: o.scale.clone(), inv: o.matrix.clone().invert(), list: editable().map(n => ({ n, m: M.matrixOf(n), bottom: M.worldBox([n]).min.z })) };
  } else if (drag) {
    const o = tc.object;
    o.updateMatrix();
    if (o === pivot) {
      const delta = o.matrix.clone().multiply(drag.inv);
      for (const { n, m } of drag.list) M.setMatrix(n, delta.clone().multiply(m));
    } else {
      const { n, bottom } = drag.list[0];
      M.setMatrix(n, o.matrix);
      if (mode === 'scale') n.pos[2] += bottom - M.worldBox([n]).min.z;
    }
    drag = null;
    commit();
  }
});
tc.addEventListener('objectChange', () => {
  if (!drag) return;
  const o = tc.object;
  if (mode === 'translate' && snap) for (const k of ['x', 'y', 'z']) o.position[k] = drag.pos[k] + Math.round((o.position[k] - drag.pos[k]) / snap) * snap;
  if (mode === 'scale') {
    if (o === pivot) {
      const f = ['x', 'y', 'z'].map(k => o.scale[k]).sort((a, b) => Math.abs(b - 1) - Math.abs(a - 1))[0];
      o.scale.setScalar(Math.max(0.05, Math.abs(f)));
    } else {
      const size = M.localBox(drag.list[0].n).getSize(new THREE.Vector3());
      for (const k of ['x', 'y', 'z']) {
        let dim = Math.abs(o.scale[k]) * size[k];
        if (snap) dim = Math.round(dim / snap) * snap;
        o.scale[k] = Math.sign(drag.scale[k]) * Math.max(0.1, dim) / size[k];
      }
      $('#hint').textContent = ['x', 'y', 'z'].map(k => fmt(Math.abs(o.scale[k]) * size[k])).join(' × ') + ' mm';
    }
  }
});
tc.rotationSnap = Math.PI / 12;

// ---- panels ----
function toast(text) {
  const t = $('#toast'); t.textContent = text; t.hidden = false;
  clearTimeout(toast.timer); toast.timer = setTimeout(() => t.hidden = true, 2600);
}
function open(kind, title, html) {
  sheet = kind; $('#sheetTitle').textContent = title; $('#sheetBody').innerHTML = html; $('#sheet').hidden = false;
}
function close() { sheet = null; $('#sheet').hidden = true; }

function tools() {
  const n = sel().length, one = sel()[0];
  const list = [
    ['add', '＋', 'Shapes', true], ['translate', '✥', 'Move', true], ['rotate', '⟳', 'Rotate', true], ['scale', '⤢', 'Size', true],
    ['multi', '☑', 'Multi', true], ['props', '✎', 'Edit', n === 1], ['duplicate', '⧉', 'Duplicate', n], ['delete', '🗑', 'Delete', n],
    ['union', '⊕', 'Group', n > 1], ['intersect', '◎', 'Intersect', n > 1], ['bundle', '▣', 'Bundle', n > 1], ['ungroup', '⊖', 'Ungroup', sel().some(s => s.type === 'group')],
    ['hole', '◌', one?.hole ? 'Solid' : 'Hole', n], ['align', '☰', 'Align', n > 1], ['mirror', '⇋', 'Mirror', n], ['pattern', '⁙', 'Pattern', n],
    ['drop', '⤓', 'Drop', n], ['lock', '🔒', one?.locked ? 'Unlock' : 'Lock', n], ['hide', '◐', 'Hide', n], ['unhide', '◉', 'Show all', doc.nodes.some(s => s.hidden)], ['all', '▦', 'All', doc.nodes.length],
  ];
  $('#tools').innerHTML = list.map(([act, icon, label, on]) => `<button data-act="${act}" ${on ? '' : 'disabled'} class="${act === mode || (act === 'multi' && multi) ? 'on' : ''}"><i>${icon}</i>${label}</button>`).join('');
  $('#hint').textContent = n ? `${n} selected` : doc.nodes.length ? 'Tap a shape to select it' : 'Tap Shapes to start building';
}

function showProps() {
  const n = sel()[0];
  if (!n || sel().length !== 1) return close();
  const size = M.localBox(n).getSize(new THREE.Vector3()).toArray().map((v, i) => fmt(v * Math.abs(n.scale[i])));
  const box = M.worldBox([n]);
  const num = (key, label, value) => `<label>${label}<input inputmode="decimal" data-k="${key}" value="${esc(value)}"></label>`;
  const params = n.type in M.SHAPES ? Object.entries(n.p).map(([k, v]) => k === 'text' ? `<label>text<input data-k="p.text" value="${esc(v)}"></label>` : num(`p.${k}`, k, v)).join('') : '';
  open('props', n.name, `
    <div class="row">${COLORS.map(c => `<button class="sw" data-color="${c}" style="background:${c}"></button>`).join('')}<input type="color" data-k="color" value="${n.color}"></div>
    ${params ? `<div class="row"><span>Shape</span>${params}</div>` : ''}
    <div class="row"><span>Size mm</span>${num('s.0', 'W', size[0])}${num('s.1', 'D', size[1])}${num('s.2', 'H', size[2])}</div>
    <div class="row"><span>Position</span>${num('pos.0', 'X', fmt(n.pos[0]))}${num('pos.1', 'Y', fmt(n.pos[1]))}${num('z', 'Z', fmt(box.min.z))}</div>
    <div class="row"><span>Rotate °</span>${num('rot.0', 'X', fmt(n.rot[0]))}${num('rot.1', 'Y', fmt(n.rot[1]))}${num('rot.2', 'Z', fmt(n.rot[2]))}</div>`);
}

function change(key, raw) {
  const n = sel()[0];
  if (!n || n.locked) return toast('Unlock the shape first');
  const [a, b] = key.split('.'), v = parseFloat(raw), bottom = M.worldBox([n]).min.z;
  if (a === 'color') n.color = raw;
  else if (a === 'p') {
    const value = M.cleanParam(b, raw);
    if (value === null) return refresh();
    n.p[b] = value;
    n.pos[2] += bottom - M.worldBox([n]).min.z;
  } else if (!Number.isFinite(v)) return refresh();
  else if (a === 's') {
    const base = M.localBox(n).getSize(new THREE.Vector3()).getComponent(+b);
    n.scale[b] = (Math.sign(n.scale[b]) || 1) * Math.min(2000, Math.max(0.1, v)) / base;
    n.pos[2] += bottom - M.worldBox([n]).min.z;
  } else if (a === 'z') n.pos[2] += v - bottom;
  else n[a][b] = Math.max(-5000, Math.min(5000, v));
  commit();
}

function add(type) {
  const n = M.makeNode(type);
  // Walk outwards from the middle until the new shape overlaps nothing.
  const taken = doc.nodes.filter(o => !o.hidden).map(o => M.worldBox([o]));
  const size = M.localBox(n).getSize(new THREE.Vector3());
  const free = (x, y) => taken.every(t => t.max.x <= x - size.x / 2 || t.min.x >= x + size.x / 2 || t.max.y <= y - size.y / 2 || t.min.y >= y + size.y / 2);
  search: for (let ring = 0; ring <= 6; ring++)
    for (let ix = -ring; ix <= ring; ix++) for (let iy = -ring; iy <= ring; iy++) {
      if (Math.max(Math.abs(ix), Math.abs(iy)) === ring && free(ix * 15, iy * 15)) { n.pos[0] = ix * 15; n.pos[1] = iy * 15; break search; }
    }
  doc.nodes.push(n); selected = new Set([n.id]); multi = false; close(); commit();
}

function duplicate() {
  const list = sel();
  const copies = list.map((n, i) => {
    const c = { ...M.structuredCopy(n), id: M.newId(), locked: false };
    const k = repeat?.ids.indexOf(n.id) ?? -1;
    if (k >= 0) {
      const delta = M.matrixOf(n).multiply(repeat.from[k].clone().invert());
      M.setMatrix(c, delta.multiply(M.matrixOf(n)));
    }
    return c;
  });
  repeat = { ids: copies.map(c => c.id), from: list.map(n => M.matrixOf(n)) };
  doc.nodes.push(...copies); selected = new Set(copies.map(c => c.id)); commit();
  toast('Copied. Move it, then tap Duplicate again to repeat the step.');
}

function combine(op) {
  const list = editable();
  if (list.length < 2) return toast('Select at least two unlocked shapes');
  const g = M.group(list, op);
  if (op === 'intersect' && M.world(g).isEmpty()) return toast('Those shapes do not overlap');
  doc.nodes = doc.nodes.filter(n => !list.includes(n)).concat(g);
  selected = new Set([g.id]); multi = false; commit();
}

function addCopies(copies) {
  if (doc.nodes.length + copies.length > 400) return toast('Too many shapes');
  doc.nodes.push(...copies); close(); commit();
}

function save(name, bytes) {
  if (!bytes) return toast('Nothing solid to export');
  const safe = name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'design';
  if (window.AndroidBridge) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    window.AndroidBridge.save(safe, btoa(s));
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes])); a.download = safe; a.click();
  }
}

async function menu() {
  const docs = (await tx('readonly', s => s.getAll())).sort((a, b) => b.updated - a.updated);
  open('menu', 'My designs', `
    <div class="row"><button class="primary" data-act="new">New</button><button data-act="import">Import STL / OBJ</button></div>
    <div class="row"><button data-act="backup">Save project file</button><button data-act="restore">Open project file</button></div>
    ${docs.map(d => `<div class="row"><button data-open="${esc(d.id)}" class="${d.id === doc.id ? 'on' : ''}">${esc(d.name)} · ${d.nodes.length} shapes</button><button class="sw" data-remove="${esc(d.id)}">🗑</button></div>`).join('')}`);
}

const actions = {
  menu, close, add: () => open('add', 'Shapes', `<div class="grid">${Object.entries(M.SHAPES).map(([k, s]) => `<button data-shape="${k}"><span class="dot" style="background:${s.color}"></span>${s.label}</button>`).join('')}</div>`),
  undo: () => travel(past, future), redo: () => travel(future, past),
  translate: () => setMode('translate'), rotate: () => setMode('rotate'), scale: () => setMode('scale'),
  multi: () => { multi = !multi; tools(); },
  all: () => { selected = new Set(doc.nodes.filter(n => !n.hidden).map(n => n.id)); multi = true; refresh(); },
  props: showProps, duplicate,
  delete: () => { const gone = editable(); doc.nodes = doc.nodes.filter(n => !gone.includes(n)); selected.clear(); multi = false; close(); commit(); },
  union: () => combine('union'), intersect: () => combine('intersect'), bundle: () => combine('bundle'),
  ungroup: () => {
    const groups = editable().filter(n => n.type === 'group'), parts = groups.flatMap(M.ungroup);
    doc.nodes = doc.nodes.filter(n => !groups.includes(n)).concat(parts);
    selected = new Set(parts.map(p => p.id)); commit();
  },
  hole: () => { const value = !sel()[0].hole; for (const n of editable()) n.hole = value; commit(); },
  drop: () => { M.drop(editable()); commit(); },
  lock: () => { const value = !sel()[0].locked; for (const n of sel()) n.locked = value; commit(); },
  hide: () => { for (const n of sel()) n.hidden = true; selected.clear(); close(); commit(); },
  unhide: () => { for (const n of doc.nodes) n.hidden = false; commit(); },
  align: () => open('align', 'Align', ['x', 'y', 'z'].map(a => `<div class="row"><span>${a.toUpperCase()} axis</span>${[['min', 'Start'], ['mid', 'Centre'], ['max', 'End']].map(([m, l]) => `<button data-align="${a},${m}">${l}</button>`).join('')}</div>`).join('')),
  mirror: () => open('mirror', 'Mirror', `<div class="row">${['x', 'y', 'z'].map(a => `<button data-mirror="${a}">Flip ${a.toUpperCase()}</button>`).join('')}</div>`),
  pattern: () => open('pattern', 'Pattern', `
    <div class="row"><span>Copies</span><label>total<input id="pn" inputmode="numeric" value="4"></label></div>
    <div class="row"><span>Line step</span><label>X<input id="px" inputmode="decimal" value="25"></label><label>Y<input id="py" inputmode="decimal" value="0"></label><label>Z<input id="pz" inputmode="decimal" value="0"></label></div>
    <div class="row"><button data-act="linear">Make line</button></div>
    <div class="row"><span>Circle centre</span><label>X<input id="cx" inputmode="decimal" value="0"></label><label>Y<input id="cy" inputmode="decimal" value="0"></label></div>
    <div class="row"><button data-act="circular">Make circle</button></div>`),
  linear: () => addCopies(M.linearPattern(editable(), count(), [val('#px'), val('#py'), val('#pz')])),
  circular: () => addCopies(M.circularPattern(editable(), count(), val('#cx'), val('#cy'))),
  home: () => view([0.6, -1, 0.8]), top: () => view([0, -0.001, 1]), front: () => view([0, -1, 0]), fit,
  ortho: () => {
    const next = camera === persp ? ortho : persp;
    next.position.copy(camera.position); camera = next; orbit.object = tc.camera = camera;
    $('#ortho').classList.toggle('on', camera === ortho); orbit.update(); draw();
  },
  snap: () => { snap = SNAPS[(SNAPS.indexOf(snap) + 1) % SNAPS.length]; $('#snap').textContent = snap ? `${snap} mm` : 'Free'; },
  theme: () => { const dark = document.documentElement.classList.toggle('dark'); try { localStorage.setItem('dark', dark ? '1' : ''); } catch {} },
  rename: () => open('rename', 'Design name', `<div class="row"><label><input id="newName" maxlength="60" value="${esc(doc.name)}"></label></div>`),
  export: () => {
    const s = M.stats(doc.nodes);
    open('export', 'Export', `<p class="row">${fmt(s.volume / 1000)} cm³ · about ${fmt(s.grams)} g if printed solid in PLA</p>
      <div class="row"><button data-save="stl">STL (printing)</button><button data-save="3mf">3MF (colours)</button><button data-save="obj">OBJ</button><button data-save="png">Picture</button></div>`);
  },
  new: () => { load({ id: M.newId(), name: 'Untitled', nodes: [] }); close(); view([0.6, -1, 0.8]); },
  import: () => pick('.stl,.obj', async f => {
    if (f.size > 25e6) throw new Error('File is over 25 MB');
    const n = importMesh(f.name, await f.arrayBuffer());
    doc.nodes.push(n); selected = new Set([n.id]); close(); commit(); fit();
    if (M.local(n).broken) toast('This mesh has holes in its surface: it can be viewed but not grouped or exported');
  }),
  backup: () => save(`${doc.name}.formforge.json`, new TextEncoder().encode(JSON.stringify({ app: 'formforge', name: doc.name, nodes: doc.nodes }))),
  restore: () => pick('', async f => {
    const d = JSON.parse(await f.text());
    load({ id: M.newId(), name: String(d.name || 'Imported').slice(0, 60), nodes: d.nodes.map(n => clean(n)) }); close(); fit();
  }),
};
const val = s => parseFloat($(s).value) || 0;
const count = () => Math.min(60, Math.max(2, Math.round(val('#pn'))));
function setMode(m) { mode = m; attach(); tools(); draw(); }
function pick(accept, fn) {
  const input = $('#file');
  input.accept = accept; input.value = '';
  input.onchange = () => input.files[0] && fn(input.files[0]).catch(e => toast(e.message || 'Could not open that file'));
  input.click();
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  try {
    if (d.act) await actions[d.act]();
    else if (d.shape) add(d.shape);
    else if (d.color) change('color', d.color);
    else if (d.align) { const [a, m] = d.align.split(','); M.align(editable(), a, m); commit(); }
    else if (d.mirror) { M.mirror(editable(), d.mirror); commit(); }
    else if (d.save === 'png') { renderer.render(scene, camera); save(`${doc.name}.png`, Uint8Array.from(atob(renderer.domElement.toDataURL().split(',')[1]), c => c.charCodeAt(0))); }
    else if (d.save) save(`${doc.name}.${d.save}`, { stl: toSTL, obj: toOBJ, '3mf': to3MF }[d.save](doc.nodes));
    else if (d.open) { load(await tx('readonly', s => s.get(d.open))); close(); fit(); }
    else if (d.remove && confirm('Delete this design for good?')) {
      await tx('readwrite', s => s.delete(d.remove));
      if (d.remove === doc.id) load({ id: M.newId(), name: 'Untitled', nodes: [] });
      menu();
    }
  } catch (err) { console.error(err); toast(err.message || 'That did not work'); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'newName') { doc.name = e.target.value.trim() || 'Untitled'; persist(); $('#name').textContent = doc.name; }
  else if (e.target.dataset.k) change(e.target.dataset.k, e.target.value);
});
// Android back button: close the open panel first.
window.appBack = () => { if (!sheet) return false; close(); return true; };

async function start() {
  try { if (localStorage.getItem('dark')) document.documentElement.classList.add('dark'); } catch {}
  $('#hint').textContent = 'Loading…';
  console.log(`start ${navigator.userAgent}`);
  const font = await (await fetch('font.ttf')).arrayBuffer();
  console.log(`font ${font.byteLength}`);
  await M.init('manifold.wasm', font);
  console.log('engine ready');
  resize(); view([0.6, -1, 0.8]);
  let id; try { id = localStorage.getItem('last'); } catch {}
  const found = id && await tx('readonly', s => s.get(id)).catch(() => null);
  if (found) load(found); else refresh();
  document.body.dataset.ready = '1';
  console.log('FormForge ready');
}
start().catch(e => { console.error(String(e.stack || e).slice(0, 1500)); $('#hint').textContent = 'Please update "Android System WebView" (or Chrome) in the Play Store, then open FormForge again.';
  console.log('FormForge needs a newer WebView'); });
