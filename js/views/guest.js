import { html, useState, useEffect, useRef, useMemo, Big, Header, Icon, More, Dialog, Confetti, useRoom, useNow, until, since } from '../ui.js';
import * as E from '../engine.js';
import { load, save, myIdentity } from '../storage.js';
import { exportIdentity } from '../crypto.js';
import { Bracket } from '../bracket.js';
import { Join, Lobby, Squads } from './join.js';
import { Table, Score, WinnerPick, TableCard, MatchDialog, Groups, Feed, Rules, Podium, Awards } from './game.js';
import { oops, toast, watchFeed, enablePush, pushState, followTeam, needsInstall, canNotify, permission, keepAwake } from '../notify.js';

// ---------------------------------------------------------------- Mitteilungen: ein Knopf, der nach dem Einschalten verschwindet

function PushButton({ room, team }) {
  const [state, setState] = useState(pushState(room)); const [help, setHelp] = useState(false); const [busy, setBusy] = useState(false); const tried = useRef(false);
  const turnOn = async (byHand) => {
    setBusy(true);
    try { await enablePush(room, team); if (byHand) toast({ title: 'Mitteilungen sind an' }); } catch (e) { if (byHand) oops(e); }
    setState(pushState(room)); setBusy(false);
  };
  // Hat das Handy beim Beitreten schon zugestimmt, läuft die Anmeldung ohne weiteren Tipp.
  useEffect(() => { if (team && permission() === 'granted' && state !== 'push' && !tried.current) { tried.current = true; turnOn(false); } }, [team]);
  useEffect(() => { followTeam(room, team); }, [team]);
  if (state === 'push' || (!canNotify() && !needsInstall())) return null;
  const install = async () => {
    // Safari und die Home-Bildschirm-App teilen keinen Speicher. Die Identität reist deshalb im Link mit.
    history.replaceState(null, '', `#/t/${room.code}?ich=${exportIdentity(await myIdentity())}`);
    setHelp(true);
  };
  return html`<button class="option" disabled=${busy} onClick=${needsInstall() ? install : () => turnOn(true)}><span class="opt-ico"><${Icon} name="bell"/></span><span class="opt-text"><strong>Mitteilungen einschalten</strong><small>Dein Handy meldet sich, wenn ihr dran seid.</small></span></button>
    ${help && html`<${Dialog} title="Einmal kurz" onClose=${() => { history.replaceState(null, '', `#/t/${room.code}`); setHelp(false); }}><ol class="steps"><li>In Safari auf „Teilen“ tippen</li><li>„Zum Home-Bildschirm“ wählen</li><li>App dort öffnen</li></ol><p>Danach klingelt das iPhone auch gesperrt. Euer Team bleibt erhalten.</p><//>`}`;
}

// ---------------------------------------------------------------- Eine Antwort auf „Was ist mit uns?“

// Am Tisch muss niemand tippen. Am Ende trägt eine Person ein, wer gewonnen hat.
function Playing({ room, m, team }) {
  const s = room.state; const now = () => room.now(); useNow();
  const foe = m.a === team ? m.b : m.a; const [ask, setAsk] = useState(false); const [count, setCount] = useState(load('count', false));
  const act = (type, data) => room.send(type, { match: m.id, ...data }).catch(oops);
  useEffect(() => { keepAwake(true); return () => keepAwake(false); }, []);
  const said = m.status === 'report'; const cam = E.cameraAt(s, m.table); const self = s.cfg.selfReport;
  const winner = said ? m.report.winner : m.over ? (E.cupsLeft(s, m, 'a') === 0 ? m.b : m.a) : null;
  const ends = said ? m.report.at + E.REPORT_GRACE : m.over + E.overGrace(s, m);
  const table = count && self && !said; const toggle = () => { save('count', !count); setCount(!count); };
  const side = cam && (E.leftSide(s, m) === 'a') === (m.a === team) ? 'links' : 'rechts';
  return html`<section class=${`play ${table ? 'with-table' : ''}`} aria-live="polite"><div class="play-head"><${Big} line>Tisch ${m.table}<//><p>gegen <strong>${E.teamName(s, foe)}</strong></p></div>
    ${winner ? html`<div class="decide"><h2>${winner === team ? 'Ihr gewinnt!' : `${E.teamName(s, winner)} gewinnt`}</h2><p>Zählt in ${since(ends - now())}. Stimmt alles, musst du nichts tun.</p>
        ${said ? m.report.by !== team && html`<button class="btn soft" onClick=${() => act('dispute')}>Stimmt nicht</button>` : html`<button class="btn soft" onClick=${() => act('close')}>Sofort werten</button>`}</div>`
    : m.disputed ? html`<p class="hint">Ihr seid euch nicht einig. Der Host entscheidet.</p>`
    : !ask && html`<p class="hint">${m[m.first] === team ? 'Ihr werft zuerst.' : 'Die anderen werfen zuerst.'} ${cam ? `Die Kamera zählt mit, eure Becher stehen im Bild ${side}.` : self ? 'Spielt einfach los. Danach trägt eine Person das Ergebnis ein.' : 'Das Ergebnis trägt der Host ein.'}</p>`}
    ${!table && (cam || E.counted(m)) && html`<${Score} s=${s} m=${m} me=${team}/>`}
    ${table && html`<${Table} room=${room} m=${m} me=${team}/>`}
    ${self && !said && !winner && (ask ? html`<${WinnerPick} s=${s} m=${m} me=${team} onBack=${() => setAsk(false)} onDone=${(w, left) => act('report', { winner: w, left })}/>` : html`<button class="btn big gold" onClick=${() => setAsk(true)}>Spiel ist aus</button>`)}
    ${self && !said && !ask && html`<div class="play-more"><button class="link" onClick=${toggle}>${count ? 'Becher ausblenden' : cam ? 'Stand korrigieren' : 'Becher live mitzählen'}</button>${cam && html`<button class="link" onClick=${() => act('swap')}>Seiten tauschen</button>`}</div>`}</section>`;
}

function Status({ room, team, fc }) {
  const s = room.state; const st = E.teamStatus(s, team, fc); useNow(5000);
  if (st.kind === 'play') return html`<${Playing} key=${st.match.id} room=${room} m=${st.match} team=${team}/>`;
  if (st.kind === 'champion') return html`<section class="status"><${Confetti}/><${Big}>Gewonnen!<//></section>`;
  if (st.kind === 'wait') {
    const m = st.match; const foe = m.a === team ? m.b : m.a; const from = s.matches[m.a === team ? m.srcB : m.srcA];
    const vs = foe ? E.teamName(s, foe) : from?.a && from?.b ? `${E.teamName(s, from.a)} oder ${E.teamName(s, from.b)}` : '';
    return html`<section class="status"><${Big}>${s.paused ? 'Pause' : m.heads ? 'Gleich dran' : until((st.at ?? room.now()) - room.now()).replace('in etwa ', '').replace('gleich', 'Gleich dran')}<//>${vs && html`<p>gegen <strong>${vs}</strong></p>`}</section>`;
  }
  if (st.kind === 'groupsDone') return html`<section class="status"><${Big}>Kurz warten<//><p>Die anderen Gruppen spielen noch.</p></section>`;
  if (st.kind === 'out') return html`<section class="status"><${Big}>${st.withdrawn ? 'Ausgestiegen' : !st.place ? 'Ausgeschieden' : st.place > 4 ? 'Top ' + Math.min(s.order.length, (st.place - 1) * 2) : `Platz ${st.place}`}<//></section>`;
  return null;
}

function TeamEdit({ room, team, done }) {
  const s = room.state; const t = s.teams[team]; const [name, setName] = useState(t?.name ?? '');
  if (!t) return html`<p>Das Team gibt es nicht mehr.</p>`;
  const boss = t.members[0]?.id === room.me; const act = (type, data) => room.send(type, data).catch(oops);
  return html`${boss && html`<form onSubmit=${(e) => { e.preventDefault(); room.send('rename', { name }).then(done, oops); }}><input aria-label="Teamname" value=${name} maxlength=${E.LIMITS.teamName} onInput=${(e) => setName(e.target.value)}/><button class="btn">Speichern</button></form>`}
    ${t.members.length > 1 && html`<ul class="list">${t.members.map((m) => html`<li>${m.name}${boss && m.id !== room.me && s.phase === 'lobby' && html`<button class="link" onClick=${() => act('kick', { member: m.id })}>Entfernen</button>`}</li>`)}</ul>`}
    ${s.phase === 'lobby' && html`<button class="btn soft" onClick=${() => act('leave').then(done)}>Team verlassen</button>`}`;
}

// ---------------------------------------------------------------- Seite

export function Guest({ room, query }) {
  const s = useRoom(room); const [pick, setPick] = useState(null); const [, bump] = useState(0); useNow(10000);
  useEffect(() => watchFeed(room, (f) => {
    if (f.kind === 'result' || f.kind === 'info' || (f.to && !f.to.includes(room.team))) return false;
    // Diese Meldungen stehen ohnehin groß auf der Seite. Dann reichen Ton und Vibration.
    return ['call', 'soon', 'confirm', 'champion', 'start'].includes(f.kind) && room.team ? { quiet: true } : true;
  }, (f) => ({ call: 'call', champion: 'win' })[f.kind] ?? 'plop'), [room]);
  const team = room.team; const fc = useMemo(() => (s && s.phase !== 'lobby' && s.phase !== 'done' ? E.forecast(s, room.now()) : null), [s, Math.floor(Date.now() / 20000)]);
  const mine = !!(team && s) && E.teamStatus(s, team).kind === 'play';
  useEffect(() => { document.title = mine ? '● Ihr seid dran!' : `${s?.name ?? 'Turnier'} – Letzter Becher`; if (mine) window.scrollTo({ top: 0, behavior: 'smooth' }); }, [mine, s?.name]);
  if (!s) return html`<${Header} title="" room=${room}/><main class="page"><section class="status"><${Big}>${room.missing ? 'Nicht gefunden' : 'Verbinde …'}<//>${room.missing && html`<p>Stimmt der Code ${room.code}? Hat der Host die Seite offen?</p><a class="btn" href="#/">Zurück</a>`}</section></main>`;
  const solo = s.solo.some((p) => p.id === room.me); const lobby = s.phase === 'lobby'; const joined = team || solo;
  const busy = team ? [] : Object.values(s.matches).filter(E.isBusy).sort((a, b) => a.table - b.table);
  return html`<${Header} title=${s.name} room=${room}/><main class="page">
    ${lobby ? (joined ? html`<${Lobby} room=${room} team=${team} solo=${solo}>${team && html`<${PushButton} room=${room} team=${team}/>`}<//>` : html`<${Join} room=${room} invited=${query.get('team')} onDone=${() => bump((n) => n + 1)}/>`)
      : team ? html`<${Status} room=${room} team=${team} fc=${fc}/>` : s.phase !== 'done' && html`<p class="tip">Du schaust zu. Das Turnier läuft schon, neue Teams nimmt es nicht mehr auf.</p>`}
    ${!lobby && team && s.phase !== 'done' && !mine && html`<${PushButton} room=${room} team=${team}/>`}
    ${s.phase === 'done' && html`<${Podium} s=${s}/><${Awards} s=${s}/>`}
    ${busy.length > 0 && html`<section class="block"><h2>Jetzt an den Tischen</h2><div class="tables">${busy.map((m) => html`<${TableCard} key=${m.id} room=${room} m=${m}/>`)}</div></section>`}
    ${s.rounds > 0 && html`<section class="block"><h2>Turnierbaum</h2><${Bracket} s=${s} mine=${team} forecast=${fc} onPick=${setPick}/></section>`}
    ${s.groups.length > 0 && html`<section class="block"><h2>Gruppen</h2><p>Die ersten zwei kommen weiter.</p><${Groups} s=${s} mine=${team}/></section>`}
    ${(joined || !lobby) && html`<${More} items=${[!lobby && { title: 'Meldungen', body: () => html`<${Feed} s=${s} mine=${team}/>` }, !lobby && { title: 'Teams', body: () => html`<${Squads} s=${s} mine=${team} me=${room.me}/>` }, { title: 'Regeln', body: () => html`<${Rules} s=${s}/>` }, team && { title: 'Mein Team', body: (done) => html`<${TeamEdit} room=${room} team=${team} done=${done}/>` }]}/>`}
    ${pick && html`<${MatchDialog} room=${room} id=${pick} forecast=${fc} onClose=${() => setPick(null)}/>`}</main>`;
}
