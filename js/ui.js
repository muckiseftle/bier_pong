// Gemeinsame Bausteine der Oberfläche.
import { html, useState, useEffect, useRef, useMemo } from '../vendor/preact.js';
import qrcode from '../vendor/qrcode.js';
import { onToast, muted, setMuted, play } from './notify.js';

export { html, useState, useEffect, useRef, useMemo };

export const siteUrl = (hash = '') => location.href.split('#')[0].replace(/index\.html$/, '') + hash;
export const joinUrl = (code, team) => siteUrl(`#/t/${code}${team ? `?team=${team}` : ''}`);
export const go = (hash) => { location.hash = hash; window.scrollTo(0, 0); };

const pad = (n) => String(n).padStart(2, '0');
export const clock = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const since = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
export const until = (ms) => { const m = Math.round(ms / 60000); return m < 2 ? 'gleich' : m < 60 ? `in etwa ${m} Min.` : `in etwa ${Math.floor(m / 60)} Std.${m % 60 ? ` ${m % 60} Min.` : ''}`; };
export const span = (ms) => { const m = Math.max(5, Math.round(ms / 300000) * 5); const h = Math.floor(m / 60); return h ? `${h} Std.${m % 60 ? ` ${m % 60} Min.` : ''}` : `${m} Min.`; };
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function useRoom(room) {
  const [, bump] = useState(0);
  useEffect(() => room && room.on(() => bump((n) => n + 1)), [room]);
  return room?.state;
}
export function useNow(every = 1000) {
  const [, bump] = useState(0);
  useEffect(() => { const t = setInterval(() => bump((n) => n + 1), every); return () => clearInterval(t); }, [every]);
}
export function useStore(key, initial) {
  const [v, set] = useState(() => { try { return sessionStorage.getItem(key) ?? initial; } catch { return initial; } });
  return [v, (x) => { set(x); try { sessionStorage.setItem(key, x); } catch { /* egal */ } }];
}

// Große Überschrift, die nie mitten im Wort umbricht: Das längste Wort bestimmt die Größe.
export function Big({ children, line = false, class: cls = '' }) {
  const text = [children].flat().join('');
  const longest = line ? text.length : Math.max(...text.split(/[\s-]+/).map((w) => w.length));
  return html`<h1 class=${`fit ${cls}`} style=${{ '--n': Math.max(5, longest) }}>${children}</h1>`;
}

// ---------------------------------------------------------------- Marke

// Zeichen: das Becherdreieck von oben, nur noch ein Becher ist voll.
export const Mark = ({ size = 40 }) => html`<svg class="mark" width=${size} height=${size} viewBox="0 0 24 24" aria-hidden="true">
  <g fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="6.2" cy="7" r="4"/><circle cx="17.8" cy="7" r="4"/><circle cx="12" cy="17" r="4.9" fill="var(--mark, currentColor)"/></g></svg>`;

export function Header({ title, room, children }) {
  const live = room && (room.role === 'host' ? room.active && room.online > 0 : room.online > 0 && room.hostOnline);
  const trouble = !room || live ? '' : room.role === 'host' ? 'Kein Netz' : room.online ? 'Host offline' : 'Verbinde …';
  return html`<header class="top"><a class="home" href="#/" aria-label="Zur Startseite"><${Mark} size=${34}/></a>
    <strong>${title}</strong>${room && html`<span class=${`net ${live ? 'on' : ''}`} role="status">${live ? html`<i class="sr">live</i>` : trouble}</span>`}${children}</header>`;
}

// Alles Nebensächliche steckt am Seitenende hinter je einem Wort.
export function More({ items }) {
  const [open, setOpen] = useState(null); const [quiet, setQuiet] = useState(muted());
  const item = items.find((i) => i && i.title === open);
  return html`<nav class="more" aria-label="Mehr">${items.filter(Boolean).map((i) => html`<button onClick=${() => (i.onClick ? i.onClick() : setOpen(i.title))}>${i.title}</button>`)}
    <button aria-pressed=${quiet} onClick=${() => { setMuted(!quiet); setQuiet(!quiet); if (quiet) play('plop'); }}>${quiet ? 'Ton an' : 'Ton aus'}</button></nav>
    ${item && html`<${Dialog} title=${item.title} onClose=${() => setOpen(null)}>${item.body(() => setOpen(null))}<//>`}`;
}

// ---------------------------------------------------------------- Bedienelemente

export function Stepper({ label, value, min, max, onChange, hint }) {
  return html`<div class="row"><div><span class="row-label">${label}</span>${hint && html`<small>${hint}</small>`}</div>
    <div class="stepper" role="group" aria-label=${label}>
      <button type="button" aria-label="Weniger" disabled=${value <= min} onClick=${() => onChange(value - 1)}>−</button>
      <output>${value}</output>
      <button type="button" aria-label="Mehr" disabled=${value >= max} onClick=${() => onChange(value + 1)}>+</button>
    </div></div>`;
}
export const Switch = ({ label, hint, checked, onChange }) => html`<label class="row switch"><div><span class="row-label">${label}</span>${hint && html`<small>${hint}</small>`}</div>
  <input type="checkbox" role="switch" checked=${checked} onChange=${(e) => onChange(e.target.checked)}/></label>`;
export const Choice = ({ label, value, options, onChange }) => html`<fieldset class="choice"><legend>${label}</legend><div>
  ${options.map((o) => html`<label class=${value === o.value ? 'on' : ''}><input type="radio" name=${label} checked=${value === o.value} onChange=${() => onChange(o.value)}/><span>${o.label}</span>${o.hint && html`<small>${o.hint}</small>`}</label>`)}
</div></fieldset>`;

export function Dialog({ title, onClose, children }) {
  const ref = useRef();
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.open && d.close(); }, []);
  return html`<dialog ref=${ref} aria-label=${title} onClose=${onClose} onClick=${(e) => e.target === ref.current && onClose()}>
    <div class="dialog"><div class="dialog-head"><h2>${title}</h2><button class="icon" aria-label="Schließen" onClick=${onClose}>
      <svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>${children}</div>
  </dialog>`;
}

export function Qr({ text, label }) {
  const { path, n } = useMemo(() => {
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    const count = q.getModuleCount(); let d = '';
    for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { path: d, n: count };
  }, [text]);
  return html`<svg class="qr" viewBox=${`-3 -3 ${n + 6} ${n + 6}`} role="img" aria-label=${label} shape-rendering="crispEdges"><rect x="-3" y="-3" width=${n + 6} height=${n + 6} fill="#fff"/><path d=${path} fill="#341A05"/></svg>`;
}

export async function share(title, url, done) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title, url }); } catch { /* abgebrochen */ } return; }
  try { await navigator.clipboard.writeText(url); done?.(); } catch { prompt('Link kopieren:', url); }
}

export function Toaster() {
  const [list, set] = useState([]);
  useEffect(() => onToast((t) => {
    set((l) => [...l, t].slice(-3));
    setTimeout(() => set((l) => l.filter((x) => x.key !== t.key)), t.kind === 'call' ? 12000 : 6000);
  }), []);
  return html`<div class="toasts" aria-live="assertive">${list.map((t) => html`<button key=${t.key} class=${`toast ${t.kind}`} onClick=${() => set((l) => l.filter((x) => x.key !== t.key))}>
    <strong>${t.title}</strong>${t.text && html`<span>${t.text}</span>`}</button>`)}</div>`;
}

// ---------------------------------------------------------------- Becher

// Aufstellung 4-3-2-1 (oder 3-2-1), Index 0 beginnt hinten links.
export function rackSpots(cups) {
  const rows = cups === 6 ? 3 : 4; const out = [];
  for (let r = 0; r < rows; r++) for (let i = 0; i < rows - r; i++) out.push({ x: (r + 1) / 2 + i, y: 0.5 + r * 0.87 });
  return { rows, height: 1 + (rows - 1) * 0.87, spots: out };
}
export const CupShape = ({ x, y, gone }) => (gone
  ? html`<circle class="cup-gone" cx=${x} cy=${y} r=".36"/>`
  : html`<g class="cup"><circle cx=${x} cy=${y} r=".46" fill="var(--bernstein)"/><circle cx=${x} cy=${y} r=".435" fill="var(--schaum)"/><circle cx=${x} cy=${y} r=".325" fill="var(--helles)"/>
    <circle cx=${x - 0.1} cy=${y - 0.12} r=".045" fill="var(--schaum)"/><circle cx=${x + 0.1} cy=${y + 0.09} r=".03" fill="var(--schaum)"/></g>`);

export function Rack({ cups, gone = 0, flip }) {
  const { rows, height, spots } = rackSpots(cups);
  return html`<svg class="rack" viewBox=${`0 0 ${rows} ${height}`} aria-hidden="true"><g transform=${flip ? `rotate(180 ${rows / 2} ${height / 2})` : ''}>
    ${spots.map((p, i) => html`<${CupShape} key=${i} ...${p} gone=${gone & (1 << i)}/>`)}</g></svg>`;
}

export function Confetti() {
  const ref = useRef();
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const c = ref.current; const g = c.getContext('2d'); let run = true;
    const w = c.width = innerWidth; const h = c.height = innerHeight;
    const balls = Array.from({ length: 90 }, () => ({ x: Math.random() * w, y: -Math.random() * h * 1.2, r: 4 + Math.random() * 9, v: 2 + Math.random() * 3, a: Math.random() * 6, f: ['#FFC93C', '#FFFCF3', '#FFD75E', '#A65A05'][Math.floor(Math.random() * 4)] }));
    const end = Date.now() + 9000;
    const step = () => {
      if (!run) return;
      g.clearRect(0, 0, w, h);
      for (const b of balls) {
        b.y += b.v; b.v += 0.05; b.a += 0.03;
        if (b.y > h - b.r && b.v > 2) { b.y = h - b.r; b.v *= -0.55; }
        if (b.y > h + 20 && Date.now() < end) { b.y = -20; b.v = 2; }
        g.fillStyle = b.f; g.beginPath(); g.arc(b.x + Math.sin(b.a) * 8, b.y, b.r, 0, 7); g.fill();
      }
      if (Date.now() < end + 2500) requestAnimationFrame(step); else g.clearRect(0, 0, w, h);
    };
    step();
    return () => { run = false; };
  }, []);
  return html`<canvas class="confetti" ref=${ref} aria-hidden="true"></canvas>`;
}
