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

// ---------------------------------------------------------------- Schritt für Schritt

const ICONS = {
  plus: 'M12 5v14M5 12h14', back: 'M14 5l-7 7 7 7', next: 'M9 5l7 7-7 7', check: 'M5 12.5l4.5 4.5L19 7.5',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.4-3.6 3-5.5 6.5-5.5s6.1 1.9 6.5 5.5M16 4.6a3.5 3.5 0 0 1 0 6.2M18 14.9c2 .7 3.2 2.4 3.5 5.1',
  dice: 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8.5 8.5h.01M15.5 15.5h.01M12 12h.01M15.5 8.5h.01M8.5 15.5h.01',
  door: 'M13 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5M4 12h10M10.5 8l4 4-4 4',
  crown: 'M4 18h16M4.5 14.5L3.5 7l5 3.5L12 5l3.5 5.5 5-3.5-1 7.5z',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  tv: 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 21h8',
  phone: 'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM11 18h2',
  tree: 'M4 5h5v5H4M4 14h5v5H4M9 7.5h4v9H9M13 12h7', cog: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  now: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2', qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2M20 14v2M14 20h2M18 18h2v2',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4', horn: 'M4 10v4h3l8 4V6l-8 4zM18.5 9.5a4 4 0 0 1 0 5', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', swap: 'M7 4L3.5 7.5 7 11M4 7.5h16M17 13l3.5 3.5L17 20M20 16.5H4',
};
export const Icon = ({ name, size = 26 }) => html`<svg class="ico" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${ICONS[name]}/></svg>`;

// Schrittfolge, bei der auch die Zurück-Taste des Handys einen Schritt zurückgeht.
export function useSteps(first) {
  const [step, set] = useState(first); const depth = useRef(0);
  useEffect(() => {
    const f = (e) => { depth.current = Math.max(0, depth.current - 1); set(e.state?.step ?? first); };
    window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f);
  }, []);
  const to = (next) => { history.pushState({ step: next }, ''); depth.current++; set(next); window.scrollTo(0, 0); };
  const back = (fallback) => { if (depth.current) history.back(); else fallback?.(set); };
  const finish = () => { if (depth.current) history.go(-depth.current); depth.current = 0; };
  return { step, to, back, finish };
}

// Eine Frage pro Bildschirm: oben der Fortschritt, unten genau ein Knopf.
export function Wizard({ at, of, onBack, title, text, next = 'Weiter', onNext, disabled, children }) {
  return html`<form class="wizard" onSubmit=${(e) => { e.preventDefault(); if (!disabled) onNext?.(); }}>
    <div class="wiz-top">${onBack ? html`<button type="button" class="round" aria-label="Zurück" onClick=${onBack}><${Icon} name="back"/></button>` : html`<i/>`}
      ${of && html`<div class="glass" role="progressbar" aria-label=${`Schritt ${at} von ${of}`} aria-valuemin="1" aria-valuemax=${of} aria-valuenow=${at}><i style=${{ width: `${(at / of) * 100}%` }}/></div><small>${at} von ${of}</small>`}</div>
    <div class="wiz-ask"><h1>${title}</h1>${text && html`<p>${text}</p>`}</div>
    ${children}
    ${onNext && html`<button class="btn big sticky" disabled=${disabled}>${next}</button>`}</form>`;
}

// Große Auswahl mit einem Satz dazu, was danach passiert.
export const Option = ({ icon, title, text, onClick, href, disabled, on, main }) => {
  const inner = html`<span class="opt-ico"><${Icon} name=${icon}/></span><span class="opt-text"><strong>${title}</strong>${text && html`<small>${text}</small>`}</span>${on === undefined && html`<${Icon} name="next" size=${22}/>`}`;
  const cls = `option ${main ? 'main' : ''} ${on ? 'on' : ''}`;
  return href ? html`<a class=${cls} href=${href}>${inner}</a>` : html`<button type="button" class=${cls} disabled=${disabled} aria-pressed=${on} onClick=${onClick}>${inner}</button>`;
};

// Reiter: auf dem Handy unten am Daumen, sonst oben.
export const Tabs = ({ tabs, value, onChange }) => html`<nav class="tabs" aria-label="Bereiche">${tabs.map((t) => html`<button key=${t.id} aria-current=${value === t.id ? 'page' : null} onClick=${() => { onChange(t.id); window.scrollTo(0, 0); }}><${Icon} name=${t.icon} size=${24}/><span>${t.label}</span>${t.badge ? html`<b>${t.badge}</b>` : null}</button>`)}</nav>`;

// Eine Zeile in den Einstellungen, die eine Seite öffnet.
export function Setting({ icon, label, hint, value, onClick, body }) {
  const [open, setOpen] = useState(false);
  return html`<button type="button" class="row setting" onClick=${onClick ?? (() => setOpen(true))}><${Icon} name=${icon}/><span class="set-text"><span class="row-label">${label}</span>${hint && html`<small>${hint}</small>`}</span>${value && html`<em>${value}</em>`}<${Icon} name="next" size=${20}/></button>
    ${open && html`<${Dialog} title=${label} onClose=${() => setOpen(false)}>${body(() => setOpen(false))}<//>`}`;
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

// Aufstellungen von hinten nach vorn. Beim Umstellen rücken die übrigen Becher so zusammen.
const FORMS = { 1: [1], 2: [1, 1], 3: [2, 1], 4: [1, 2, 1], 5: [3, 2], 6: [3, 2, 1], 7: [2, 3, 2], 8: [3, 2, 3], 9: [4, 3, 2], 10: [4, 3, 2, 1] };
export function rackSpots(cups) {
  const form = FORMS[cups] ?? FORMS[10]; const rows = Math.max(...form); const out = []; let y = 0.5;
  form.forEach((n, r) => {
    if (r) y += (n + form[r - 1]) % 2 ? 0.87 : 1;
    for (let i = 0; i < n; i++) out.push({ x: (rows - n) / 2 + 0.5 + i, y });
  });
  return { rows, height: y + 0.5, spots: out };
}
export const CupShape = ({ x, y, gone }) => (gone
  ? html`<circle class="cup-gone" cx=${x} cy=${y} r=".36"/>`
  : html`<g class="cup"><circle cx=${x} cy=${y} r=".46" fill="var(--bernstein)"/><circle cx=${x} cy=${y} r=".435" fill="var(--schaum)"/><circle cx=${x} cy=${y} r=".325" fill="var(--helles)"/>
    <circle cx=${x - 0.1} cy=${y - 0.12} r=".045" fill="var(--schaum)"/><circle cx=${x + 0.1} cy=${y + 0.09} r=".03" fill="var(--schaum)"/></g>`);

export function Rack({ cups, gone = 0, width = rackSpots(cups).rows }) {
  const { rows, height, spots } = rackSpots(cups);
  return html`<svg class="rack" viewBox=${`${(rows - width) / 2} 0 ${width} ${height}`} aria-hidden="true">${spots.map((p, i) => html`<${CupShape} key=${i} ...${p} gone=${gone & (1 << i)}/>`)}</svg>`;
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
