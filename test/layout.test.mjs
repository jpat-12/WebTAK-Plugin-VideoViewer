// Grid layout maths for the video wall. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridShape, gridRects, viewportArea } from '../plugin/src/layout.js';

test('grid shape: 1 fills, 2 side by side, 3-4 make a 2x2 wall', () => {
  assert.deepEqual(gridShape(1), { cols: 1, rows: 1 });
  assert.deepEqual(gridShape(2), { cols: 2, rows: 1 });
  assert.deepEqual(gridShape(3), { cols: 2, rows: 2 });
  assert.deepEqual(gridShape(4), { cols: 2, rows: 2 });
  assert.deepEqual(gridShape(5), { cols: 3, rows: 2 });
  assert.deepEqual(gridShape(9), { cols: 3, rows: 3 });
});

test('four feeds tile the area 2x2 with a gap and no overlap', () => {
  const area = { left: 8, top: 8, width: 1006, height: 606 };
  const r = gridRects(4, area, 6);
  assert.deepEqual(r, [
    { left: 8, top: 8, width: 500, height: 300 },
    { left: 514, top: 8, width: 500, height: 300 },
    { left: 8, top: 314, width: 500, height: 300 },
    { left: 514, top: 314, width: 500, height: 300 },
  ]);
  for (const x of r) {
    assert.ok(x.left + x.width <= area.left + area.width);
    assert.ok(x.top + x.height <= area.top + area.height);
  }
});

test('no windows, no tiles; viewport area is inset by the margin', () => {
  assert.deepEqual(gridRects(0, { left: 0, top: 0, width: 100, height: 100 }), []);
  assert.deepEqual(viewportArea(1280, 720, 8), { left: 8, top: 8, width: 1264, height: 704 });
  assert.deepEqual(viewportArea(10, 10, 8), { left: 8, top: 8, width: 0, height: 0 });
});
