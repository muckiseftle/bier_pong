// Fernseher-Ansicht: nichts zu bedienen, alles aus fünf Metern lesbar.
import { html, useState, useEffect, useMemo, Qr, Confetti, useRoom, useNow, joinUrl, clock, since, plural } from '../ui.js';
import * as E from '../engine.js';
import { Bracket, sections } from '../bracket.js';
import { TableCard, Groups, Podium, Awards } from './game.js';
import { watchFeed, keepAwake } from '../notify.js';

// Blättert alle zwölf Sekunden weiter, wenn nicht alles auf einmal passt.
const page = (n) => (n > 1 ? Math.floor(Date.now() / 12000) % n : 0);

export function Tv({ room }) {
  const s = useRoom(room); useNow(1000); const [full, setFull] = useState(!!document.fullscreenElement);
  useEffect(() => { keepAwake(true); const f = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', f); return () => { keepAwake(false); document.removeEventListener('fullscreenchange', f); }; }, []);
  useEffect(() => { document.title = `${s?.name ?? 'Turnier'} (Fernseher) – Letzter Becher`; }, [s?.name]);
  // Beide Teams bekommen einen eigenen Aufruf, der Fernseher zeigt ihn einmal.
  useEffect(() => watchFeed(room, (f) => {
    if (f.kind === 'host') return true;
    if (f.kind === 'champion') return { quiet: true };
    const m = f.kind === 'call' && room.state.matches[f.match];
    return m && f.to[0] === m.a && { title: `Tisch ${m.table}`, text: `${E.teamName(room.state, m.a)} gegen ${E.teamName(room.state, m.b)}` };
  }, (f) => ({ call: 'call', champion: 'win' })[f.kind] ?? 'plop'), [room]);
  const fc = useMemo(() => (s && s.phase !== 'lobby' && s.phase !== 'done' ? E.forecast(s, room.now()) : null), [s, Math.floor(Date.now() / 20000)]);
  const url = joinUrl(room.code);
  const fullBtn = !full && document.documentElement.requestFullscreen && html`<button class="tv-full" onClick=${() => document.documentElement.requestFullscreen().catch(() => {})}>Vollbild</button>`;
  if (!s) return html`<main class="tv tv-wait"><h1>${room.missing ? `Kein Turnier zu ${room.code}` : 'Verbinde …'}</h1></main>`;
  if (s.phase === 'lobby') return html`<main class="tv tv-lobby"><${Qr} text=${url} label="QR-Code zum Beitreten"/>
    <div><h1>${s.name}</h1><p class="tv-code">${room.code}</p><p>${s.autoStart ? `Start in ${since(s.autoStart - room.now())}` : s.order.length ? `${plural(s.order.length, 'Team', 'Teams')} dabei` : 'Scannen und mitmachen'}</p>
      <ul class="chips">${s.order.map((id) => html`<li key=${id}>${s.teams[id].name}</li>`)}</ul></div>${fullBtn}</main>`;
  if (s.phase === 'done') return html`<main class="tv tv-done"><${Confetti}/><${Podium} s=${s}/><${Awards} s=${s}/>${fullBtn}</main>`;
  const busy = Object.values(s.matches).filter(E.isBusy).sort((a, b) => a.table - b.table);
  const parts = s.rounds ? sections(s) : []; const perPage = 6;
  const pages = s.rounds ? parts.length : Math.ceil(s.groups.length / perPage); const at = page(pages);
  const size = busy.length > 4 ? 'mini' : '';
  return html`<main class="tv tv-live"><header><strong>${s.name}</strong><span>${s.paused ? 'Pause' : `Ende ${clock(fc.end)}`}</span></header>
    <section class="tv-main">${s.rounds > 0 ? html`<${Bracket} key=${at} s=${s} forecast=${fc} fit part=${parts[at]}/>` : html`<${Groups} s=${s} from=${at * perPage} count=${perPage}/>`}</section>
    <aside><div class=${`tables ${size}`}>${busy.map((m) => html`<${TableCard} key=${m.id} room=${room} m=${m} racks=${busy.length < 4}/>`)}</div><${Qr} text=${url} label="QR-Code zum Zuschauen"/></aside>${fullBtn}</main>`;
}
