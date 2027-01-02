const { test } = require('node:test');
const assert = require('node:assert/strict');
const m = require('../dist/map-view');

const home = { lat: 25.7421234, lng: 81.9543217 };
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);

test('a coordinate goes to the screen and back without drifting (under 1 mm)', () => {
  const v = m.viewAt(home, 17);
  const s = m.toScreen(v, home, 360, 400);
  assert.deepEqual([s.x, s.y], [180, 200]);
  const back = m.fromWorld(m.toWorld(home));
  near(back.lat, home.lat, 1e-9);
  near(back.lng, home.lng, 1e-9);
});

test('drag: the map follows the finger; what was 50 px right of the middle is now the middle', () => {
  const v = m.viewAt(home, 17);
  const moved = m.fromWorld(m.panBy(v, -50, 0));
  assert.ok(moved.lng > home.lng);
  near(moved.lat, home.lat, 1e-9);
  near(m.metresApart(home, moved), 50 * 1.194 * Math.cos((home.lat * Math.PI) / 180), 0.5); // 1.194 m per pixel at level 17
});

test('pinch: the place under the fingers stays there, also between two levels', () => {
  const v = m.viewAt(home, 16);
  const p = { lat: 25.7431, lng: 81.9551 };
  const s = m.toScreen(v, p, 360, 400);
  const z = m.zoomTo(v, 17.4, s.x - 180, s.y - 200);
  const t = m.toScreen(z, p, 360, 400);
  near(t.x, s.x, 1e-3);
  near(t.y, s.y, 1e-3);
  assert.equal(m.zoomTo(v, 99).z, 20);
  assert.equal(m.zoomTo(v, -3).z, 5);
});

test('fit shows every point; one point opens at the closest level asked for', () => {
  const pts = [home, { lat: 25.76, lng: 81.99 }, { lat: 25.72, lng: 81.94 }];
  const v = m.fit(pts, 320, 240, 40);
  for (const p of pts) {
    const s = m.toScreen(v, p, 320, 240);
    assert.ok(s.x >= 30 && s.x <= 290 && s.y >= 30 && s.y <= 225, JSON.stringify(s));
  }
  assert.equal(m.fit([home], 320, 240).z, 17);
});

test('tiles cover the whole box at every zoom and are taken from a real level', () => {
  for (const z of [5, 12.3, 16, 17.5, 19.8, 20]) {
    const t = m.tilesOf(m.viewAt(home, z), 360, 640, 'https://t/{z}/{x}/{y}');
    assert.ok(Math.min(...t.map((x) => x.left)) <= 0 && Math.min(...t.map((x) => x.top)) <= 0);
    assert.ok(Math.max(...t.map((x) => x.left + x.size)) >= 360 && Math.max(...t.map((x) => x.top + x.size)) >= 640);
    assert.ok(t.every((x) => Number(x.src.split('/')[3]) <= 19));
    assert.ok(t.length <= 40, `${z}: ${t.length}`);
  }
});

test('a Google region gives back the middle of the screen and the zoom it was opened with', () => {
  for (const z of [8, 12.4, 17]) {
    const v = m.viewAt(home, z);
    const [w, h] = [360, 640];
    const px = 256 * 2 ** v.z;
    const a = m.fromWorld({ x: v.x - w / 2 / px, y: v.y - h / 2 / px });
    const b = m.fromWorld({ x: v.x + w / 2 / px, y: v.y + h / 2 / px });
    const r = m.viewOfRegion({ latitude: (a.lat + b.lat) / 2, longitude: (a.lng + b.lng) / 2, latitudeDelta: a.lat - b.lat, longitudeDelta: b.lng - a.lng }, w);
    near(r.z, v.z, 1e-6);
    const p = m.fromWorld(r);
    near(p.lat, home.lat, 1e-9);
    near(p.lng, home.lng, 1e-9);
  }
});
