// Zählt Becher auf einem schräg aufgenommenen Bild. Kein DOM, kein Netz, kein
// vortrainiertes Modell: Beim Einrichten stehen alle Becher, daraus lernt die
// Kamera, wie ein Becher an diesem Tisch in diesem Licht aussieht. Als
// Gegenbeispiele dienen die Lücken direkt neben der Aufstellung, denn genau so
// sieht ein Platz aus, wenn der Becher weg ist.
//
// Alle Becherränder liegen in einer Ebene. Sie verdecken sich deshalb nie,
// solange die Kamera höher steht als die Becher.

const ROW = 0.87; // Reihenabstand in Becherbreiten
export const spots = (cups) => {
  const rows = cups === 6 ? 3 : 4; const out = [];
  for (let r = 0; r < rows; r++) for (let i = 0; i < rows - r; i++) out.push([r * ROW, i - (rows - r - 1) / 2]);
  return out;
};
// Leere Plätze im selben Raster rund um die Aufstellung.
const gaps = (cups) => {
  const full = spots(cups); const rows = cups === 6 ? 3 : 4; const out = [];
  for (let r = -1; r <= rows; r++) for (let i = -1; i <= rows + 1; i++) {
    const p = [r * ROW, i - (rows - r - 1) / 2 - 0.0];
    const near = Math.min(...full.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
    if (near > 0.8 && near < 1.3) out.push(p);
  }
  return out;
};

// ---------------------------------------------------------------- Bild

// Helligkeit und zwei Farbdifferenzen, leicht geglättet gegen Rauschen.
export function planes({ data, width: w, height: h }) {
  const raw = [0, 1, 2].map(() => new Float32Array(w * h));
  for (let i = 0, k = 0; i < data.length; i += 4, k++) {
    const r = data[i]; const g = data[i + 1]; const b = data[i + 2];
    raw[0][k] = (r + g + b) / 3; raw[1][k] = r - g; raw[2][k] = (r + g) / 2 - b;
  }
  const out = raw.map((src) => {
    const tmp = new Float32Array(w * h); const dst = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0, k = y * w; x < w; x++, k++) tmp[k] = (src[k - (x > 0)] + 2 * src[k] + src[k + (x < w - 1)]) / 4;
    for (let y = 0; y < h; y++) { const u = y > 0 ? w : 0; const d = y < h - 1 ? w : 0; for (let x = 0, k = y * w; x < w; x++, k++) dst[k] = (tmp[k - u] + 2 * tmp[k] + tmp[k + d]) / 4; }
    return dst;
  });
  return { c: out, w, h };
}
const at = (img, c, x, y) => {
  const px = Math.min(img.w - 1.001, Math.max(0, x)); const py = Math.min(img.h - 1.001, Math.max(0, y));
  const x0 = px | 0; const y0 = py | 0; const fx = px - x0; const fy = py - y0; const k = y0 * img.w + x0; const a = img.c[c];
  return (a[k] * (1 - fx) + a[k + 1] * fx) * (1 - fy) + (a[k + img.w] * (1 - fx) + a[k + img.w + 1] * fx) * fy;
};

// ---------------------------------------------------------------- Lage

// Abbildung der Becherrand-Ebene ins Bild: x = (a·u + b·v + c) / (1 + g·u + h·v)
export const project = (H, u, v) => { const d = 1 + H[6] * u + H[7] * v; return [(H[0] * u + H[1] * v + H[2]) / d, (H[3] * u + H[4] * v + H[5]) / d]; };
// Aus den drei Eckbechern: hinten links, hinten rechts, Spitze.
export function fromCorners(cups, [p0, p1, p2]) {
  const n = cups === 6 ? 3 : 4; const half = (n - 1) / 2; const depth = (n - 1) * ROW;
  const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
  return [(p2[0] - mid[0]) / depth, (p1[0] - p0[0]) / (2 * half), mid[0], (p2[1] - mid[1]) / depth, (p1[1] - p0[1]) / (2 * half), mid[1], 0, 0];
}

const RING = Array.from({ length: 28 }, (_, i) => [Math.cos(i * Math.PI / 14), Math.sin(i * Math.PI / 14)]);
// Wie deutlich zeichnen sich an diesen Stellen Becherränder ab?
function outline(img, H, list, T) {
  let sum = 0;
  for (const [u, v] of list) for (const [cu, cv] of RING) {
    const [xi, yi] = project(H, u + cu * 0.4, v + cv * 0.4); const [xo, yo] = project(H, u + cu * 0.545, v + cv * 0.545);
    let d = 0; for (let c = 0; c < 3; c++) d += Math.abs(at(img, c, xi, yi) - at(img, c, xo, yo));
    sum += Math.min(1, d / T);
  }
  return sum / (list.length * RING.length);
}
// Rückt die angetippte Lage auf die tatsächlichen Ränder. Mehrere Startlagen, damit
// sie bei flachem Blick nicht an der falschen Kante hängen bleibt.
export function snap(img, cups, H0, reach = 1) {
  const c = project(H0, cups === 6 ? 0.6 : 0.9, 0); const size = Math.hypot(H0[1], H0[4]); let best = null;
  for (const [stretch, lift] of [[1, 0], [0.8, 0], [1.2, 0], [1, 0.1], [1, -0.1]]) {
    const H = [...H0]; H[3] *= stretch; H[4] *= stretch; H[5] = c[1] + (H0[5] - c[1]) * stretch + lift * size;
    const a = settle(img, cups, H, reach);
    if (!best || a.fit > best.fit) best = a;
  }
  // Steht die Kamera nah am Tisch, wirken die vorderen Becher deutlich größer.
  const depth = cups === 6 ? 2 * ROW : 3 * ROW; const tip = project(H0, depth, 0);
  for (const g of [0.08, -0.08]) {
    const H = [...H0]; H[0] = (tip[0] * (1 + g * depth) - H0[2]) / depth; H[3] = (tip[1] * (1 + g * depth) - H0[5]) / depth; H[6] = g;
    const a = settle(img, cups, H, reach); if (a.fit > best.fit) best = a;
  }
  return best;
}
// Finger treffen ungenau. Deshalb rund um die drei getippten Stellen viele Lagen
// grob durchprobieren und nur die besten fein einrasten.
export function locate(img, cups, corners) {
  const list = spots(cups); const base = fromCorners(cups, corners); const size = Math.hypot(base[1], base[4]);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
  const tries = [];
  for (let i = 0; i < 1800; i++) {
    const far = i ? size * (0.25 + 0.55 * (i / 1800)) : 0;
    const H = fromCorners(cups, corners.map(([x, y]) => [x + rnd() * far, y + rnd() * far]));
    tries.push([outline(img, H, list, 60), H]);
  }
  tries.sort((a, b) => b[0] - a[0]);
  let best = null;
  for (const [, H] of [tries.find((x) => x[1][2] === base[2] && x[1][5] === base[5]), ...tries.slice(0, 7)].filter(Boolean)) {
    const a = settle(img, cups, H, 0.6); if (!best || a.fit > best.fit) best = a;
  }
  for (const H of [best.H, base]) { const a = snap(img, cups, H); if (a.fit > best.fit) best = a; }
  return best;
}
// Kein Becher steht genau im Raster: jeden einzeln auf seinen Rand schieben.
function nudge(img, H, [u, v]) {
  let best = [u, v, -1];
  for (let du = -0.24; du <= 0.25; du += 0.06) for (let dv = -0.24; dv <= 0.25; dv += 0.06) {
    const q = outline(img, H, [[u + du, v + dv]], 60) - 0.35 * Math.hypot(du, dv);
    if (q > best[2]) best = [u + du, v + dv, q];
  }
  return [best[0], best[1]];
}
function settle(img, cups, H0, reach = 1) {
  const list = spots(cups); let H = [...H0]; const size = Math.hypot(H[1], H[4]);
  const samples = []; for (const [u, v] of list) for (const [cu, cv] of RING) { const [a, b] = project(H, u + cu * 0.4, v + cv * 0.4); const [c, d] = project(H, u + cu * 0.55, v + cv * 0.55); samples.push([0, 1, 2].reduce((s, k) => s + Math.abs(at(img, k, a, b) - at(img, k, c, d)), 0)); }
  const T = Math.max(12, samples.sort((a, b) => a - b)[Math.floor(samples.length * 0.8)]);
  let best = outline(img, H, list, T);
  const moves = [[2, 1], [5, 1], [0, 0.4], [3, 0.4], [1, 0.4], [4, 0.4], [6, 0.25 / size], [7, 0.25 / size]];
  for (let step = size * 0.22 * reach; step > 0.25; step *= 0.6) for (let pass = 0; pass < 4; pass++) {
    let better = false;
    for (const [i, k] of moves) for (const dir of [1, -1]) {
      const t = [...H]; t[i] += dir * step * k; const q = outline(img, t, list, T);
      if (q > best) { best = q; H = t; better = true; }
    }
    if (!better) break;
  }
  return { H, fit: best };
}

// ---------------------------------------------------------------- Aussehen

const GRID = []; for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) { const p = [i * 0.112, j * 0.112]; if (Math.hypot(...p) < 0.6) GRID.push(p); }
const TONE = [1, 2, 2]; // Farbe zählt doppelt, sie hält sich bei Schatten besser als Helligkeit.
const AREA = []; for (let u = -1.2; u <= 3.81; u += 0.31) for (let v = -2.4; v <= 2.41; v += 0.31) AREA.push([u, v]);

const sample = (img, H) => AREA.map(([u, v]) => { const [x, y] = project(H, u, v); return [at(img, 0, x, y), at(img, 1, x, y), at(img, 2, x, y)]; });
const mean = (list) => [0, 1, 2].map((c) => list.reduce((s, p) => s + p[c], 0) / list.length);
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
// Merkmale eines Platzes: einmal im Verhältnis zur Umgebung, einmal nur die Struktur.
function look(img, H, u, v, mid) {
  const n = GRID.length * 3; const f = new Float32Array(n * 2); const mean = [0, 0, 0]; let k = 0; let na = 0; let nb = 0;
  for (const [du, dv] of GRID) { const [x, y] = project(H, u + du, v + dv); for (let c = 0; c < 3; c++) { const q = (at(img, c, x, y) - mid[c]) * TONE[c]; f[k++] = q; na += q * q; mean[c] += q / GRID.length; } }
  for (let i = 0; i < n; i++) { const q = f[i] - mean[i % 3]; f[n + i] = q; nb += q * q; }
  na = 0.7 / (Math.sqrt(na) || 1); nb = 0.7 / (Math.sqrt(nb) || 1);
  for (let i = 0; i < n; i++) { f[i] *= na; f[n + i] *= nb; }
  return f;
}
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// Logistische Regression auf den Bechern und Lücken dieser einen Szene.
function train(yes, no) {
  const X = [...yes, ...no]; const d = X[0].length; const w = new Float32Array(d); const g = new Float32Array(d); let b = 0;
  for (let round = 0; round < 300; round++) {
    g.fill(0); let gb = 0;
    X.forEach((x, i) => {
      const y = i < yes.length ? 1 : 0;
      const e = (1 / (1 + Math.exp(-(dot(x, w) + b))) - y) * (0.5 / (y ? yes.length : no.length));
      for (let j = 0; j < d; j++) g[j] += e * x[j];
      gb += e;
    });
    for (let j = 0; j < d; j++) w[j] -= 20 * (g[j] + 0.0008 * w[j]);
    b -= 5 * gb;
  }
  return (f) => dot(f, w) + b;
}

const clamp = (x) => Math.max(0, Math.min(1, x));
const like = (f, list) => list.reduce((best, g) => Math.max(best, dot(f, g)), -1);
const patch = (img, H, u, v) => { const f = new Float32Array(GRID.length); GRID.forEach(([a, b], i) => { const [x, y] = project(H, u + a, v + b); f[i] = at(img, 0, x, y); }); return f; };
const drift = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
const around = (r) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]];
const WIDE = []; for (const du of [-0.24, -0.12, 0, 0.12, 0.24]) for (const dv of [-0.24, -0.12, 0, 0.12, 0.24]) WIDE.push([du, dv]);

// ---------------------------------------------------------------- Zähler

const SIDES = ['l', 'r'];
export class Counter {
  // corners: { l: [hinten, hinten, Spitze], r: … } in Bildpunkten
  constructor(cups, corners) { this.cups = cups; this.corners = corners; this.side = {}; this.ready = false; }

  // Alle Becher stehen: Lage einrasten und Aussehen lernen.
  setup(img, from) {
    const place = {}; const mid = {}; const ground = {}; let fit = 1;
    for (const s of SIDES) {
      const a = from ? snap(img, this.cups, from[s], 1.6) : locate(img, this.cups, this.corners[s]);
      place[s] = a.H; fit = Math.min(fit, a.fit); ground[s] = sample(img, a.H); mid[s] = mean(ground[s]);
    }
    const yes = []; const no = []; const full = {}; for (const s of SIDES) full[s] = spots(this.cups).map((p) => nudge(img, place[s], p));
    const free = gaps(this.cups); const blank = { l: [], r: [] };
    for (const s of SIDES) {
      for (const [u, v] of full[s]) for (const [a, b] of around(0.1)) yes.push(look(img, place[s], u + a, v + b, mid[s]));
      for (const [u, v] of free) for (const [a, b] of around(0.18)) blank[s].push(look(img, place[s], u + a, v + b, mid[s]));
      no.push(...blank[s]);
    }
    Object.assign(this, { yes, no, fit, ready: true });
    this.tune(0.05, 0.9);
    // Was jetzt noch fälschlich wie ein Becher aussieht, ist sicher keiner. Genau daran weiterlernen.
    for (let round = 0; round < 3; round++) {
      let more = 0;
      for (const s of SIDES) for (const [u, v] of this.search(img, { H: place[s] }, mid[s], 0.5)) {
        if (full[s].every((q) => Math.hypot(q[0] - u, q[1] - v) > 0.62)) { more++; for (const [a, b] of around(0.08)) this.no.push(look(img, place[s], u + a, v + b, mid[s])); }
      }
      if (!more) break;
      this.tune(0.05, 0.94);
    }
    for (const s of SIDES) this.side[s] = { H: place[s], mid: mid[s], ground: ground[s], blank: blank[s], state: 'ok', blind: 0, seen: [], lost: [], past: [], cups: full[s].map(([u, v]) => this.cup(img, place[s], mid[s], u, v)) };
    // tilt: Wie weit schaut die Kamera von oben auf die Becher? Unter 0,2 schieben sich die Ränder ineinander.
    const tilt = Math.min(...SIDES.map((s) => { const H = place[s]; const [a, b] = [Math.hypot(H[0], H[3]), Math.hypot(H[1], H[4])]; return Math.abs(H[0] * H[4] - H[1] * H[3]) / Math.max(a, b) ** 2; }));
    return { fit, gap: this.gap, tilt, size: Math.min(...SIDES.map((s) => Math.hypot(place[s][1], place[s][4]))) };
  }

  // Stehen vor dem nächsten Spiel wieder alle Becher an ihrem Platz?
  full(img, home) {
    return SIDES.every((s) => {
      const mid = mean(sample(img, home[s]));
      return spots(this.cups).filter(([u, v]) => WIDE.some(([a, b]) => this.score(look(img, home[s], u + a, v + b, mid)) > this.line)).length >= this.cups - (this.cups > 6 ? 1 : 0);
    });
  }

  // Jeder bestätigte Treffer zeigt, wie ein freier Platz an diesem Tisch wirklich aussieht.
  relearn(img, z, mid, gone) {
    if (!gone.length) return;
    for (const c of gone) for (const [a, b] of around(0.14)) { const f = look(img, z.H, c.u + a, c.v + b, mid); this.no.push(f); z.blank.push(f); }
    for (const c of z.cups) if (c.here) for (const [a, b] of around(0.1)) this.yes.push(look(img, z.H, c.u + a, c.v + b, mid));
    this.yes = this.yes.slice(-260); this.no = [...this.no.slice(0, 160), ...this.no.slice(160).slice(-160)];
    this.tune(0.08, 0.94);
  }

  // Grenze zwischen „Becher“ und „frei“ in die Mitte der beiden Gruppen legen.
  tune(lowest, highest) {
    this.score = train(this.yes, this.no);
    const q = (list, part) => { const x = list.map(this.score).sort((a, b) => a - b); return x[Math.floor((x.length - 1) * part)]; };
    const low = q(this.yes, lowest); const high = q(this.no, highest);
    this.line = high + (low - high) * 0.55; this.gap = Math.max(0.8, low - high);
  }

  cup(img, H, mid, u, v) { return { u, v, own: look(img, H, u, v, mid), gone: 0, raw: null }; }
  get count() { return { l: this.side.l?.cups.length ?? this.cups, r: this.side.r?.cups.length ?? this.cups }; }
  get state() { return { l: this.side.l?.state, r: this.side.r?.state }; }

  // Ein Bild auswerten, am besten zwei pro Sekunde. Gibt true zurück, wenn sich ein Stand geändert hat.
  feed(img) {
    let news = false;
    for (const s of SIDES) if (this.follow(img, this.side[s])) news = true;
    return news;
  }

  // Jeder Becher wird einzeln verfolgt und sammelt Belege dafür, dass er weg ist (gone).
  // Neue Plätze, etwa nach dem Umstellen, müssen sich genauso einzeln bestätigen (seen).
  follow(img, z) {
    const n = z.cups.length;
    if (!n) return false;
    // Heller oder dunkler geworden? Der Median hält auch, wenn jemand halb im Bild steht.
    const gain = median(sample(img, z.H).map((p, i) => (p[0] + 4) / (z.ground[i][0] + 4)));
    const mid = z.mid.map((m) => m * gain); z.tick = (z.tick ?? 0) + 1;
    // Drei Zeugen: das gelernte Becherbild, die bekannten Becher und der freie Tisch.
    const judge = (cls, own, free) => {
      const sure = (cls - this.line) / this.gap + 1.1 * (own - Math.max(0.3, free));
      return free > 0.75 && free > own + 0.1 ? Math.min(sure, -2.5 * (free - own)) : sure;
    };
    for (const c of z.cups) {
      let own = -9; let cls = -9; let to = [0, 0];
      for (const [a, b] of WIDE) { const f = look(img, z.H, c.u + a, c.v + b, mid); const o = dot(f, c.own); if (o > own) { own = o; to = [a, b]; } cls = Math.max(cls, this.score(f)); }
      const raw = patch(img, z.H, c.u, c.v); const still = c.raw ? drift(raw, c.raw) < 8 : false; c.raw = raw;
      const free = like(look(img, z.H, c.u, c.v, mid), z.blank); const sure = judge(cls, own, free);
      c.here = own > 0.4 && sure > 0;
      if (c.here) {
        c.gone = Math.max(-1, Math.min(c.gone, 2) - 4 * sure);
        if (sure > 0.5 && own > 0.6) {
          c.u += to[0] * 0.5; c.v += to[1] * 0.5; const f = look(img, z.H, c.u, c.v, mid);
          for (let j = 0; j < f.length; j++) c.own[j] = c.own[j] * 0.85 + f[j] * 0.15;
        }
      } else c.gone += clamp((free - 0.42) / 0.3) * clamp(-sure / 0.8) * (still ? 1 : 0.6) + (still ? 0.1 : 0);
      if (this.debug && (!c.here || sure < 0.3)) this.debug.push(`${c.here ? '(' : ''}${z === this.side.l ? 'L' : 'R'}${z.cups.indexOf(c)} ${sure.toFixed(1)} own ${own.toFixed(2)} cls ${((cls - this.line) / this.gap).toFixed(1)} free ${free.toFixed(2)}${still ? '' : '~'} → ${c.gone.toFixed(1)}`);
    }
    const doubt = z.cups.filter((c) => !c.here);
    if (!doubt.length) { z.blind = 0; z.state = 'ok'; } else if (++z.blind > 24) z.state = 'blocked';
    if (!doubt.length && z.tick % 3) return false;

    const spare = [...z.cups.map((c) => c.own), ...z.lost];
    const fresh = this.search(img, z, mid).filter(([u, v, q]) => {
      if (z.cups.some((c) => c.here && Math.hypot(c.u - u, c.v - v) < 0.62)) return false;
      const f = look(img, z.H, u, v, mid); const own = like(f, spare);
      return own > 0.66 && judge(q, own, like(f, z.blank)) > 0.3;
    });
    for (const s of z.seen) { const f = fresh.find((x) => Math.hypot(x[0] - s.u, x[1] - s.v) < 0.35); if (f) { f.used = true; s.u = f[0]; s.v = f[1]; s.n++; } else s.n -= 1.5; }
    z.seen = [...z.seen.filter((s) => s.n > 0), ...fresh.filter((f) => !f.used).map(([u, v]) => ({ u, v, n: 1 }))];
    if (this.debug) this.debug.push(`neu ${z.seen.map((s) => `${s.u.toFixed(1)},${s.v.toFixed(1)}×${s.n}`).join(' ')}`);

    // Ein neuer Platz ersetzt zuerst einen verschwundenen Becher. Mehr als zuletzt werden es nie.
    z.past = [...z.past, n].slice(-150); const most = Math.max(...z.past);
    for (const s of z.seen.filter((x) => x.n >= 5)) {
      const old = z.cups.filter((c) => !c.here).sort((a, b) => Math.hypot(a.u - s.u, a.v - s.v) < 0.62 ? -1 : b.gone - a.gone)[0];
      if (old) z.cups.splice(z.cups.indexOf(old), 1); else if (z.cups.length >= most) continue;
      z.cups.push(this.cup(img, z.H, mid, s.u, s.v)); z.seen.splice(z.seen.indexOf(s), 1);
    }
    // Weg ist ein Becher erst, wenn kein neuer Platz mehr auf Bestätigung wartet.
    const gone = z.cups.filter((c) => c.gone > 3.5);
    if (gone.length && !z.seen.some((s) => s.n >= 2)) {
      z.cups = z.cups.filter((c) => !gone.includes(c)); z.lost = [...z.lost, ...gone.map((c) => c.own)].slice(-10);
      this.relearn(img, z, mid, gone.filter((c) => like(look(img, z.H, c.u, c.v, mid), z.blank) > 0.5));
    }
    return z.cups.length !== n;
  }

  // Sucht im ganzen Bereich nach Bechern, egal wie sie stehen.
  search(img, z, mid, slack = 0) {
    const hits = []; const rate = (u, v) => this.score(look(img, z.H, u, v, mid));
    for (let u = -1; u <= 3.7; u += 0.17) for (let v = -2.2; v <= 2.2; v += 0.17) { const q = rate(u, v); if (q > this.line - 1) hits.push([u, v, q]); }
    hits.sort((a, b) => b[2] - a[2]); const out = [];
    for (const h of hits) {
      if (out.some((o) => Math.hypot(o[0] - h[0], o[1] - h[1]) < 0.74)) continue;
      let best = h;
      for (const du of [-0.08, 0, 0.08]) for (const dv of [-0.08, 0, 0.08]) { const q = rate(h[0] + du, h[1] + dv); if (q > best[2]) best = [h[0] + du, h[1] + dv, q]; }
      if (best[2] > this.line - slack) out.push(best);
    }
    return out;
  }
}
