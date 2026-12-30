import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as m from '../web/model.js';
import { toSTL, toOBJ, to3MF, importMesh } from '../web/io.js';

await m.init(null, new Uint8Array(readFileSync(new URL('../web/font.ttf', import.meta.url))).buffer);
const near = (a, b, tol = 0.05) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test('every shape builds a solid that sits on the plane', () => {
  for (const type of Object.keys(m.SHAPES)) {
    const n = m.makeNode(type);
    assert.ok(m.world(n).volume() > 0, type);
    near(m.worldBox([n]).min.z, 0);
    assert.ok(m.renderData(n).position.length > 0, type);
  }
});
test('hole group subtracts and ungroup restores', () => {
  const box = m.makeNode('box'), cyl = m.makeNode('cylinder');
  cyl.p = { ...cyl.p, dia: 10, h: 40 }; cyl.hole = true;
  const g = m.group([box, cyl]);
  near(m.world(g).volume(), 8000 - Math.PI * 25 * 20, 5);
  const [a, b] = m.ungroup(g);
  near(a.pos[2], 10); near(b.pos[2], 10); assert.ok(b.hole);
});
test('intersect, align, mirror, patterns', () => {
  const a = m.makeNode('box'), b = m.makeNode('box'); b.pos[0] = 10;
  near(m.world(m.group([a, b], 'intersect')).volume(), 4000, 1);
  m.align([a, b], 'x', 'min'); near(a.pos[0], b.pos[0]);
  const w = m.makeNode('wedge'), vol = m.world(w).volume();
  w.rot = [0, 0, 30]; const before = m.worldBox([w]);
  m.mirror([w], 'x'); near(m.world(w).volume(), vol, 1); near(m.worldBox([w]).min.x, before.min.x);
  assert.equal(m.linearPattern([a], 4, [25, 0, 0]).length, 3);
  const c = m.circularPattern([b], 4, 0, 0); near(c[1].pos[0], -b.pos[0]);
});
test('exports and re-imports', () => {
  const nodes = [m.makeNode('box')];
  const stl = toSTL(nodes);
  assert.equal(stl.length, 84 + 12 * 50);
  const back = importMesh('a.stl', stl.buffer);
  near(m.world(back).volume(), 8000, 1);
  near(m.world(importMesh('a.obj', toOBJ(nodes).buffer)).volume(), 8000, 1);
  assert.ok(to3MF(nodes).length > 200);
  near(m.stats(nodes).grams, 9.92, 0.01);
});
