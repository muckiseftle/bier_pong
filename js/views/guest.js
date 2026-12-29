import { html, useState, useEffect, useRef, useMemo, Big, Header, More, Dialog, Qr, Confetti, useRoom, useNow, until, clock, since, plural, share, joinUrl } from '../ui.js';
import * as E from '../engine.js';
import { suggestName } from '../names.js';
import { load, save, myIdentity } from '../storage.js';
import { exportIdentity } from '../crypto.js';
import { Bracket } from '../bracket.js';
import { Table, WinnerPick, TableCard, MatchDialog, Groups, Feed, Rules, Podium, Awards } from './game.js';
import { oops, toast, watchFeed, enablePush, pushState, followTeam, needsInstall, canNotify, permission, keepAwake, play } from '../notify.js';

// ---------------------------------------------------------------- Beitreten: Name, ein Tipp, fertig

function Join({ room, invited, afterJoin }) {
  const s = room.state;
  const [me, setMe] = useState(load('name', ''));
  const [pick, setPick] = useState(invited && s.teams[invited] ? invited : 'new');
  const [name, setName] = useState(() => suggestName(s));
  const [busy, setBusy] = useState(false);
  const input = useRef();
  const open = s.order.map((id) => s.teams[id]).filter((t) => t.members.length < s.cfg.size);
  useEffect(() => { if (pick !== 'new' && pick !== 'solo' && !s.teams[pick]) setPick('new'); }, [s]);
  const submit = async (e) => {
    e.preventDefault();
    if (!me.trim()) { input.current.focus(); return; }
    save('name', me.trim());
    // Die Frage nach Mitteilungen muss direkt am Tipp hängen, sonst blockt der Browser sie.
    const asked = canNotify() && permission() === 'default' ? Notification.requestPermission().catch(() => {}) : null;
    setBusy(true);
    try {
      await room.send(...(pick === 'new' ? ['team', { name, me }] : pick === 'solo' ? ['solo', { me }] : ['join', { team: pick, me }]));
      play('plop');
      await asked;
      afterJoin();
    } catch (err) { oops(err); setBusy(false); }
  };
  if (s.locked) return html`<section class="status"><${Big}>Anmeldung zu<//><p>Gleich geht es los.</p></section>`;
  const row = (id, title, extra) => html`<label key=${id} class=${pick === id ? 'on' : ''}><input type="radio" name="team" checked=${pick === id} onChange=${() => setPick(id)}/>${title}${extra}</label>`;
  return html`<form class="form join" onSubmit=${submit}><${Big}>${s.name}<//>
    <input class="big-input" ref=${input} required aria-label="Dein Name" value=${me} maxlength=${E.LIMITS.memberName} autocomplete="given-name" enterkeyhint="go" placeholder="Dein Name" onInput=${(e) => setMe(e.target.value)}/>
    <fieldset class="teams-pick"><legend class="sr">Team</legend>
      ${row('new', html`<strong>Neues Team</strong>`, pick === 'new' && html`<span class="new-name"><input aria-label="Teamname" value=${name} maxlength=${E.LIMITS.teamName} onInput=${(e) => setName(e.target.value)} onFocus=${(e) => e.target.select()}/>
        <button type="button" class="dice" aria-label="Anderen Namen vorschlagen" onClick=${() => setName(suggestName(s, name))}><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${[[6, 6], [18, 6], [12, 12], [6, 18], [18, 18]].map(([x, y]) => html`<circle cx=${x} cy=${y} r="2.8"/>`)}</svg></button></span>`)}
      ${open.map((t) => row(t.id, html`<strong>${t.name}</strong>`, html`<small>${t.members.map((m) => m.name).join(', ')}</small>`))}
      ${row('solo', html`<strong>Zulosen</strong>`)}</fieldset>
    <button class="btn big sticky" disabled=${busy}>Mitmachen</button></form>`;
}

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
  return html`<button class="btn soft" disabled=${busy} onClick=${needsInstall() ? install : () => turnOn(true)}>Mitteilungen einschalten</button>
    ${help && html`<${Dialog} title="Einmal kurz" onClose=${() => { history.replaceState(null, '', `#/t/${room.code}`); setHelp(false); }}><ol class="steps"><li>In Safari auf „Teilen“ tippen</li><li>„Zum Home-Bildschirm“ wählen</li><li>App dort öffnen</li></ol><p>Danach klingelt das iPhone auch gesperrt. Euer Team bleibt erhalten.</p><//>`}`;
}

// ---------------------------------------------------------------- Eine Antwort auf „Was ist mit uns?“

function Playing({ room, m, team }) {
  const s = room.state; const now = () => room.now(); useNow();
  const foe = m.a === team ? m.b : m.a; const [manual, setManual] = useState(false);
  const act = (type, data) => room.send(type, { match: m.id, ...data }).catch(oops);
  useEffect(() => { keepAwake(true); return () => keepAwake(false); }, []);
  const said = m.status === 'report';
  const winner = said ? m.report.winner : m.over ? (E.cupsLeft(s, m, 'a') === 0 ? m.b : m.a) : null;
  const ends = said ? m.report.at + E.REPORT_GRACE : m.over + E.overGrace(s);
  return html`<section class="play" aria-live="polite"><div class="play-head"><${Big} line>Tisch ${m.table}<//><p>gegen <strong>${E.teamName(s, foe)}</strong></p></div>
    ${winner ? html`<div class="decide"><h2>${winner === team ? 'Ihr gewinnt!' : `${E.teamName(s, winner)} gewinnt`}</h2><p>Zählt in ${since(ends - now())}</p>
        ${said ? m.report.by !== team && html`<button class="btn soft" onClick=${() => act('dispute')}>Stimmt nicht</button>` : html`<button class="btn soft" onClick=${() => act('close')}>Sofort werten</button>`}</div>`
    : m.disputed ? html`<p class="hint">Der Host entscheidet.</p>` : !m.xa && !m.xb && s.cfg.selfReport && html`<p class="hint">${m[m.first] === team ? 'Ihr beginnt.' : 'Die anderen beginnen.'} Getroffene Becher antippen.</p>`}
    ${!said && s.cfg.selfReport && html`<${Table} room=${room} m=${m} me=${team}/>${!winner && (manual ? html`<${WinnerPick} s=${s} m=${m} me=${team} onDone=${(w, left) => act('report', { winner: w, left })}/>` : html`<button class="link" onClick=${() => setManual(true)}>Ergebnis eintragen</button>`)}`}</section>`;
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

function Lobby({ room, team, solo }) {
  const s = room.state; const t = team && s.teams[team]; const [invite, setInvite] = useState(false); useNow();
  const start = s.autoStart ? html`<p>Start in ${since(s.autoStart - room.now())}</p>` : html`<p>${plural(s.order.length, 'Team', 'Teams')} dabei</p>`;
  if (solo) return html`<section class="status"><${Big}>Du wirst zugelost<//>${start}<button class="link" onClick=${() => room.send('leave').catch(oops)}>Doch selbst wählen</button></section>`;
  const free = s.cfg.size - t.members.length;
  return html`<section class="status"><${Big} class="team-name">${t.name}<//>${start}
      <ul class="chips">${t.members.map((m) => html`<li key=${m.id}>${m.name}</li>`)}${free > 0 && html`<li class="add"><button onClick=${() => setInvite(true)}>+ Einladen</button></li>`}</ul></section>
    ${invite && html`<${Dialog} title=${t.name} onClose=${() => setInvite(false)}><${Qr} text=${joinUrl(room.code, team)} label="QR-Code zum Beitritt ins Team"/><button class="btn" onClick=${() => share(t.name, joinUrl(room.code, team), () => toast({ title: 'Link kopiert' }))}>Link teilen</button><//>`}`;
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
  return html`<${Header} title=${lobby && !joined ? '' : s.name} room=${room}/><main class="page">
    ${lobby ? (joined ? html`<${Lobby} room=${room} team=${team} solo=${solo}/>` : html`<${Join} room=${room} invited=${query.get('team')} afterJoin=${() => bump((n) => n + 1)}/>`) : team && html`<${Status} room=${room} team=${team} fc=${fc}/>`}
    ${team && s.phase !== 'done' && !mine && html`<${PushButton} room=${room} team=${team}/>`}
    ${s.phase === 'done' && html`<${Podium} s=${s}/><${Awards} s=${s}/>`}
    ${busy.length > 0 && html`<div class="tables">${busy.map((m) => html`<${TableCard} key=${m.id} room=${room} m=${m}/>`)}</div>`}
    ${s.rounds > 0 && html`<${Bracket} s=${s} mine=${team} forecast=${fc} onPick=${setPick}/>`}
    ${s.groups.length > 0 && html`<${Groups} s=${s} mine=${team}/>`}
    ${(joined || !lobby) && html`<${More} items=${[!lobby && { title: 'Meldungen', body: () => html`<${Feed} s=${s} mine=${team}/>` }, { title: 'Regeln', body: () => html`<${Rules} s=${s}/>` }, team && { title: 'Team', body: (done) => html`<${TeamEdit} room=${room} team=${team} done=${done}/>` }]}/>`}
    ${pick && html`<${MatchDialog} room=${room} id=${pick} forecast=${fc} onClose=${() => setPick(null)}/>`}</main>`;
}
