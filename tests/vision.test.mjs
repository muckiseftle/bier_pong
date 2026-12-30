// Prüft die Kamera-Erkennung an einer gezeichneten Szene: schräger Blick,
// Rauschen, wechselndes Licht, jemand läuft durchs Bild, Becher werden umgestellt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Counter, planes, project, spots } from '../js/vision.js';

const W = 800; const H = 300;
const VIEW = { l: [40, -24, 110, 20, 20, 110, 0.01, -0.02], r: [-40, 24, 690, 20, 20, 110, 0.01, -0.02] };
let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;

function scene({ l, r, light = 1, person = null }) {
  const px = new Float32Array(W * H * 3);
  const dot = (x, y, c) => { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < W && y < H) px.set(c, (y * W + x) * 3); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) dot(x, y, y < 70 ? [96, 84, 78] : [40 + x / 40, 58, 92 + (y % 23 < 2 ? 14 : 0)]);
  const disc = (V, u, v, rad, c, down = 0) => { for (let a = -1; a <= 1; a += 0.03) for (let b = -1; b <= 1; b += 0.03) if (a * a + b * b < 1) { const [x, y] = project(V, u + a * rad, v + b * rad); dot(x, y + down, c); dot(x + 1, y + down, c); } };
  for (const [V, cups] of [[VIEW.l, l], [VIEW.r, r]]) {
    for (const [u, v] of [...cups].sort((p, q) => project(V, ...p)[1] - project(V, ...q)[1])) {
      for (let d = 34; d > 0; d -= 1) disc(V, u, v, 0.46 - d * 0.004, [176, 26, 30], d);
      disc(V, u, v, 0.47, [236, 232, 226]); disc(V, u, v, 0.38, [214, 170, 92]);
    }
  }
  if (person !== null) for (let y = 40; y < H; y++) for (let x = person; x < person + 150; x++) dot(x, y, [62, 44, 40 + ((x + y) % 9)]);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) data[i * 4 + c] = px[i * 3 + c] * light + rnd() * 9;
  return planes({ data, width: W, height: H });
}
const full = spots(10); const without = (...gone) => full.filter((_, i) => !gone.includes(i));
const corners = (V) => [0, 3, 9].map((i) => project(V, ...full[i]).map((x) => x + rnd() * 10));
const ready = () => { const n = new Counter(10, { l: corners(VIEW.l), r: corners(VIEW.r) }); const q = n.setup(scene({ l: full, r: full })); return { n, q }; };
const watch = (n, times, look) => { for (let i = 0; i < times; i++) n.feed(scene(typeof look === 'function' ? look(i) : look)); return [n.count.l, n.count.r]; };

test('zählt Treffer auf beiden Seiten, auch bei anderem Licht', () => {
  const { n, q } = ready();
  assert.ok(q.fit > 0.5 && q.tilt > 0.22 && q.gap > 1.5, JSON.stringify(q));
  assert.deepEqual(watch(n, 6, { l: full, r: full }), [10, 10]);
  assert.deepEqual(watch(n, 12, { l: without(9), r: full }), [9, 10]);
  assert.deepEqual(watch(n, 12, { l: without(9), r: without(1, 6), light: 0.8 }), [9, 8]);
});

test('wer durchs Bild läuft, nimmt keine Becher mit', () => {
  const { n } = ready();
  assert.deepEqual(watch(n, 12, (i) => ({ l: full, r: full, person: i * 60 })), [10, 10]);
  assert.deepEqual(watch(n, 4, { l: full, r: full }), [10, 10]);
});

test('Umstellen ändert den Stand nicht', () => {
  const { n } = ready();
  assert.deepEqual(watch(n, 14, { l: without(0, 3), r: full }), [8, 10]);
  assert.deepEqual(watch(n, 14, { l: without(0, 3, 4, 9), r: full }), [6, 10]);
  const small = spots(6).map(([u, v]) => [u + 0.45, v]);
  assert.deepEqual(watch(n, 26, { l: small, r: full }), [6, 10]);
  assert.deepEqual(watch(n, 14, { l: small.slice(1), r: full }), [5, 10]);
});
