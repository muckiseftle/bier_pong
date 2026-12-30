// Ein Handy neben dem Tisch zählt die Becher. Die Bilder bleiben auf dem Gerät,
// an den Host gehen nur zwei Zahlen.
import { html, useState, useEffect, useRef, Header, Icon, rackSpots, useRoom, useNow } from '../ui.js';
import * as E from '../engine.js';
import { Counter, planes, project } from '../vision.js';
import { keepAwake, oops, play } from '../notify.js';

const STEP = 500; // zwei Bilder pro Sekunde
const WIDTH = 1280;
const SIDES = ['l', 'r'];

const Sketch = () => html`<svg class="sketch" viewBox="0 0 320 170" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
  <path d="M96 112H300M120 112V160M276 112V160"/><path d="M34 160V62M20 160H48"/><rect x="24" y="20" width="22" height="42" rx="5" transform="rotate(14 35 41)" fill="var(--schaum)"/></g>
  <path d="M46 44L118 88H292Z" fill="var(--schaum)" opacity=".55"/>${[122, 140, 158, 238, 256, 274].map((x) => html`<path d=${`M${x - 8} 90H${x + 8}L${x + 5} 110H${x - 5}Z`} fill="var(--bernstein)"/>`)}</svg>`;

// Welche drei Becher sind gemeint? Links zeigt die Spitze nach rechts und umgekehrt.
const Corners = ({ cups, right }) => { const { rows, height, spots } = rackSpots(cups); const n = spots.length; const pick = [0, rows - 1, n - 1];
  return html`<svg class="corners" viewBox=${`0 0 ${height} ${rows}`} aria-hidden="true">${spots.map((p, i) => html`<circle cx=${right ? height - p.y : p.y} cy=${p.x} r=".42" class=${pick.includes(i) ? 'pick' : ''}/>`)}</svg>`; };

export function Kamera({ room, camKey, table }) {
  const s = useRoom(room); useNow(1000);
  const [step, setStep] = useState('intro'); const [taps, setTaps] = useState([]); const [check, setCheck] = useState(null); const [problem, setProblem] = useState('');
  const [seen, setSeen] = useState(null); const video = useRef(); const draw = useRef(); const grab = useRef(); const eye = useRef({}).current;
  const cups = s?.cfg.cups ?? 10; const match = s && Object.values(s.matches).find((m) => m.table === table && E.isBusy(m));
  useEffect(() => { document.title = `Kamera Tisch ${table} – Letzter Becher`; keepAwake(true); return () => { keepAwake(false); eye.stream?.getTracks().forEach((t) => t.stop()); }; }, []);

  const start = async () => {
    setProblem('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Dieser Browser gibt die Kamera nicht frei. Öffne den Link in Safari oder Chrome.');
      eye.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      setTaps([]); setStep('aim');
    } catch (e) { setProblem(e.name === 'NotAllowedError' ? 'Die Kamera ist gesperrt. Erlaube sie in den Einstellungen des Browsers für diese Seite.' : e.name === 'NotFoundError' ? 'Dieses Gerät hat keine Kamera.' : e.message); }
  };
  useEffect(() => { if (video.current && eye.stream && video.current.srcObject !== eye.stream) { video.current.srcObject = eye.stream; video.current.play().catch(() => {}); } });

  const frame = () => {
    const v = video.current; if (!v?.videoWidth) return null;
    const w = Math.min(WIDTH, v.videoWidth); const h = Math.round(w * v.videoHeight / v.videoWidth);
    const c = grab.current ??= document.createElement('canvas'); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, w, h);
    return planes(g.getImageData(0, 0, w, h));
  };

  // Ringe auf das Bild zeichnen: Jeder erkannte Becher bekommt einen.
  const paint = (rings, dots = []) => {
    const c = draw.current; const v = video.current; if (!c || !v?.videoWidth) return;
    const w = Math.min(WIDTH, v.videoWidth); c.width = w; c.height = Math.round(w * v.videoHeight / v.videoWidth);
    const g = c.getContext('2d'); g.lineWidth = w / 260; g.strokeStyle = '#FFC93C'; g.fillStyle = '#FFC93C';
    for (const [H, u, q] of rings) { g.beginPath(); for (let i = 0; i <= 32; i++) { const p = project(H, u + 0.48 * Math.cos(i * Math.PI / 16), q + 0.48 * Math.sin(i * Math.PI / 16)); g[i ? 'lineTo' : 'moveTo'](...p); } g.stroke(); }
    dots.forEach(([x, y], i) => { g.beginPath(); g.arc(x, y, w / 60, 0, 7); g.fill(); g.fillStyle = '#341A05'; g.font = `800 ${w / 48}px Unbounded, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText((i % 3) + 1, x, y); g.fillStyle = '#FFC93C'; });
  };
  const rings = (n) => SIDES.flatMap((k) => n.side[k].cups.map((c) => [n.side[k].H, c.u, c.v]));

  // Drei Eckbecher je Seite. Die Spitze ist die Ecke, die der anderen Seite am nächsten liegt.
  const learn = (points) => {
    const half = [points.slice(0, 3), points.slice(3)].sort((a, b) => a.reduce((t, p) => t + p[0], 0) - b.reduce((t, p) => t + p[0], 0));
    const mid = half.map((h) => [0, 1].map((i) => h.reduce((t, p) => t + p[i], 0) / 3)); const corners = {};
    half.forEach((h, i) => { const far = mid[1 - i]; const by = [...h].sort((a, b) => Math.hypot(a[0] - far[0], a[1] - far[1]) - Math.hypot(b[0] - far[0], b[1] - far[1])); corners[SIDES[i]] = [by[1], by[2], by[0]]; });
    const img = frame(); if (!img) return;
    const n = new Counter(cups, corners); const q = n.setup(img); eye.counter = n; eye.fit = q.fit; eye.home = { l: n.side.l.H, r: n.side.r.H };
    setCheck(q.tilt < 0.22 ? { bad: true, text: 'Die Kamera steht zu flach. Stell sie höher, bis du von oben in die Becher schaust.' }
      : q.size < 20 ? { bad: true, text: 'Die Becher sind im Bild zu klein. Stell die Kamera näher heran.' }
        : q.fit < 0.45 ? { bad: true, text: 'Die Ringe sitzen nicht sicher. Tippe die Eckbecher noch einmal an.' } : { text: `Liegt auf jedem Becher ein Ring?${q.gap < 1.5 ? ' Tisch und Becher sehen sich sehr ähnlich. Ein dunkles Tuch unter den Bechern hilft beim Zählen.' : ''}` });
    paint(rings(n)); setStep('check');
  };
  const tap = (e) => {
    if (step !== 'aim') return; const v = video.current; const box = v.getBoundingClientRect(); if (!v?.videoWidth) return;
    const w = Math.min(WIDTH, v.videoWidth); const list = [...taps, [(e.clientX - box.left) / box.width * w, (e.clientY - box.top) / box.width * w]];
    navigator.vibrate?.(20); setTaps(list); paint([], list);
    if (list.length === 6) setTimeout(() => learn(list), 60);
  };
  const again = () => { setTaps([]); setCheck(null); eye.counter = null; paint([]); setStep('aim'); };
  const go = () => { play('plop'); eye.match = null; eye.offset = { l: 0, r: 0 }; eye.on = true; setStep('run'); };

  // Der laufende Betrieb. Alles Veränderliche liegt in eye, damit der Takt nicht bei jedem Bild neu startet.
  eye.now = { s, match };
  useEffect(() => {
    if (step !== 'run') return undefined; let stop = false; let beat = 0; let view = '';
    const hello = (v) => { view = v; beat = Date.now(); return room.send('cam', { table, key: camKey, view: v }).then(() => setProblem(''), (e) => setProblem(e.message)); };
    const tick = () => {
      if (stop) return; const { s: st, match: m } = eye.now; const n = eye.counter; const img = document.visibilityState === 'visible' && frame();
      if (img && n) {
        if (m && eye.match !== m.id) { eye.match = m.id; eye.offset = { l: 0, r: 0 }; eye.sent = null; eye.ready = false; eye.calm = 0; }
        if (!eye.ready) {
          // Neues Spiel: erst zählen, wenn wieder alle Becher stehen.
          eye.calm = n.full(img, eye.home) ? (eye.calm ?? 0) + 1 : 0;
          if (eye.calm >= 3) { n.setup(img, eye.home); eye.home = { l: n.side.l.H, r: n.side.r.H }; eye.ready = true; }
        } else {
          const c = n.count; if (c.l && c.r) n.feed(img); // Ist eine Seite leer, bleibt der Stand stehen.
        }
        const c = eye.ready ? n.count : { l: cups, r: cups }; const state = !eye.ready ? 'wait' : Object.values(n.state).includes('blocked') ? 'blind' : 'ok';
        paint(eye.ready ? rings(n) : []);
        if (m && eye.ready && m.status !== 'report') {
          const left = E.leftSide(st, m); const side = { l: left, r: left === 'a' ? 'b' : 'a' };
          eye.sent ??= { l: cups, r: cups, left, acked: true };
          // Hat jemand von Hand korrigiert, gilt das. Die Kamera zählt von dort weiter.
          if (eye.sent.left === left) for (const k of SIDES) { const real = E.cupsLeft(st, m, side[k]); if (eye.sent.acked && real !== eye.sent[k]) { eye.offset[k] = real - c[k]; } }
          const say = {}; for (const k of SIDES) say[k] = Math.max(0, Math.min(cups, c[k] + eye.offset[k]));
          if (eye.sent.left !== left || SIDES.some((k) => say[k] !== eye.sent[k])) {
            const sent = eye.sent = { ...say, left, acked: false };
            room.send('count', { match: m.id, [side.l]: say.l, [side.r]: say.r }).then(() => { setTimeout(() => { sent.acked = true; }, 1500); }, (e) => { eye.sent = null; oops(e); });
          }
          setSeen({ ...say, state });
        } else setSeen({ ...c, state });
        if ((state !== view && Date.now() - beat > 4000) || Date.now() - beat > 25000) hello(state);
      }
      setTimeout(tick, STEP);
    };
    tick(); return () => { stop = true; };
  }, [step]);

  const off = () => { room.send('cam', { table, off: true }).catch(() => {}); eye.stream?.getTracks().forEach((t) => t.stop()); eye.stream = null; eye.counter = null; setStep('intro'); };
  if (!s) return html`<${Header} title=${`Kamera Tisch ${table}`} room=${room}/><main class="page narrow"><section class="status"><h1>${room.missing ? 'Nicht gefunden' : 'Verbinde …'}</h1></section></main>`;
  if (step === 'intro') return html`<${Header} title=${`Kamera Tisch ${table}`} room=${room}/><main class="page narrow cam-intro"><h1>Dieses Handy zählt die Becher</h1><${Sketch}/>
    <ol class="how"><li><div><strong>Stell es seitlich neben den Tisch</strong><small>Etwa einen Meter höher als die Becher, zum Beispiel auf ein Regal oder Stativ.</small></div></li>
      <li><div><strong>Beide Becher-Dreiecke müssen ins Bild</strong><small>Halte es quer, die Mitte des Tisches in der Mitte.</small></div></li>
      <li><div><strong>Steck das Ladekabel an</strong><small>Die Kamera läuft die ganze Zeit. Der Bildschirm bleibt an.</small></div></li></ol>
    ${problem && html`<p class="tip" role="alert">${problem}</p>`}<button class="btn big sticky" onClick=${start}>Kamera einschalten</button></main>`;

  const name = (k) => (match ? E.teamName(s, match[(E.leftSide(s, match) === 'a') === (k === 'l') ? 'a' : 'b']) : k === 'l' ? 'Links' : 'Rechts');
  const half = taps.length < 3 ? 'links' : 'rechts';
  return html`<main class=${`cam cam-${step}`}><div class="cam-view" onPointerDown=${tap}><div class=${`cam-zoom ${step === 'aim' ? half : ''}`}><video ref=${video} playsinline muted autoplay onLoadedMetadata=${() => paint([])} onResize=${() => paint([])}/><canvas ref=${draw}/></div></div>
    <div class="cam-bar">${step === 'aim' ? html`<div class="cam-ask"><${Corners} cups=${cups} right=${half === 'rechts'}/><h1>Tippe ${half} auf die drei Eckbecher</h1></div><p>${taps.length ? `Noch ${3 - (taps.length % 3)} ${half}.` : `${window.innerHeight > window.innerWidth ? 'Dreh das Handy quer, dann sind die Becher größer. ' : ''}Auf beiden Seiten müssen alle ${cups} Becher stehen.`}</p>${taps.length > 0 && html`<button class="btn soft" onClick=${again}>Von vorn</button>`}`
      : step === 'check' ? html`<h1>${check?.bad ? 'Das klappt so nicht' : 'Passt das?'}</h1><p>${check?.text}</p><div class="two"><button class="btn soft" onClick=${again}>Noch mal</button><button class=${`btn ${check?.bad ? 'soft' : 'gold'}`} onClick=${go}>${check?.bad ? 'Trotzdem weiter' : 'Ja, passt'}</button></div>`
      : html`<div class="cam-score">${SIDES.map((k) => html`<div><b>${seen?.[k] ?? cups}</b><span>${name(k)}</span></div>`)}</div>
        <p role="status">${problem || (!match ? `Bereit. Wartet auf das nächste Spiel an Tisch ${table}.` : seen?.state === 'wait' ? 'Stellt alle Becher auf, dann zählt die Kamera los.' : seen?.state === 'blind' ? 'Jemand steht im Bild oder die Kamera ist verrutscht.' : 'Zählt mit. Nicht verschieben.')}</p>
        <div class="cam-more"><button class="link" onClick=${() => match && room.send('swap', { match: match.id }).catch(oops)} disabled=${!match}><${Icon} name="swap" size=${20}/>Seiten tauschen</button><button class="link" onClick=${again}>Neu einrichten</button><button class="link" onClick=${off}>Ausschalten</button></div>`}</div></main>`;
}
