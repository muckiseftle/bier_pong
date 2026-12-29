import { html, useState, useEffect, useMemo, useRef, Big, Header, More, Dialog, Qr, Stepper, Switch, Choice, Confetti, useRoom, useNow, clock, since, span, plural, share, joinUrl, siteUrl, go } from '../ui.js';
import * as E from '../engine.js';
import { suggestName, teamNames } from '../names.js';
import { load, save, forget } from '../storage.js';
import { Bracket } from '../bracket.js';
import { TableCard, MatchDialog, Groups, Feed, Podium, Awards } from './game.js';
import { oops, toast, watchFeed, keepAwake, play } from '../notify.js';

const attempt = (room, fn, ok) => { try { room.run(fn); ok?.(); } catch (e) { oops(e); } };

function PlayToo({ room, done }) {
  const s = room.state; const [me, setMe] = useState(load('name', '')); const [pick, setPick] = useState('new'); const [name, setName] = useState(() => suggestName(s));
  const submit = (e) => { e.preventDefault(); save('name', me.trim()); room.send(pick === 'new' ? 'team' : 'join', { me, name, team: pick }).then(done, oops); };
  return html`<form onSubmit=${submit}><input required aria-label="Dein Name" placeholder="Dein Name" value=${me} maxlength=${E.LIMITS.memberName} onInput=${(e) => setMe(e.target.value)}/>
    <select aria-label="Team" value=${pick} onChange=${(e) => setPick(e.target.value)}><option value="new">Neues Team</option>${s.order.map((id) => s.teams[id]).filter((t) => t.members.length < s.cfg.size).map((t) => html`<option value=${t.id}>${t.name}</option>`)}</select>
    ${pick === 'new' && html`<input aria-label="Teamname" value=${name} maxlength=${E.LIMITS.teamName} onInput=${(e) => setName(e.target.value)}/>`}<button class="btn">Mitspielen</button></form>`;
}

function TeamDialog({ room, id, onClose }) {
  const s = room.state; const t = s.teams[id]; const [name, setName] = useState(t?.name); const lobby = s.phase === 'lobby';
  if (!t) return null;
  return html`<${Dialog} title=${t.name} onClose=${onClose}><form onSubmit=${(e) => { e.preventDefault(); attempt(room, (d) => E.renameTeam(d, id, name), onClose); }}><input aria-label="Teamname" value=${name} maxlength=${E.LIMITS.teamName} onInput=${(e) => setName(e.target.value)}/><button class="btn">Speichern</button></form>
    ${t.members.length > 0 && html`<ul class="list">${t.members.map((m) => html`<li>${m.name}${lobby && html`<button class="link" onClick=${() => attempt(room, (d) => E.kick(d, id, m.id))}>Entfernen</button>`}</li>`)}</ul>`}
    ${!t.out && s.phase !== 'done' && html`<button class="btn soft" onClick=${() => attempt(room, (d, now) => E.withdraw(d, id, now), onClose)}>${lobby ? 'Team löschen' : 'Team steigt aus'}</button>`}<//>`;
}

function Teams({ room }) {
  const s = room.state; const [open, setOpen] = useState(null);
  return html`<ul class="chips">${s.order.map((id) => html`<li key=${id} class=${s.teams[id].out ? 'gone' : ''}><button onClick=${() => setOpen(id)}>${s.teams[id].name}</button></li>`)}</ul>${open && html`<${TeamDialog} key=${open} room=${room} id=${open} onClose=${() => setOpen(null)}/>`}`;
}

function AddTeam({ room, done }) {
  const [name, setName] = useState('');
  return html`<form onSubmit=${(e) => { e.preventDefault(); attempt(room, (d) => E.addTeam(d, { name, manual: true }), () => { setName(''); done(); }); }}><input required aria-label="Teamname" placeholder="Teamname" value=${name} maxlength=${E.LIMITS.teamName} onInput=${(e) => setName(e.target.value)}/><button class="btn">Hinzufügen</button></form>`;
}

const PRESETS = ['Pizza ist da!', 'Zehn Minuten Pause', 'Trinkt mal ein Wasser', 'Alle zum Finale!'];
function Announce({ room, done }) {
  const [text, setText] = useState('');
  const tell = (t) => attempt(room, (d, now) => E.announce(d, t, now), () => { toast({ title: 'Ansage ist raus' }); done(); });
  return html`<ul class="chips">${PRESETS.map((p) => html`<li><button onClick=${() => tell(p)}>${p}</button></li>`)}</ul><form onSubmit=${(e) => { e.preventDefault(); tell(text); }}><input required aria-label="Ansage" placeholder="Eigene Ansage" maxlength="160" value=${text} onInput=${(e) => setText(e.target.value)}/><button class="btn">Senden</button></form>`;
}

function Settings({ room, done }) {
  const s = room.state; const lobby = s.phase === 'lobby'; const [view, setView] = useState('');
  const erase = async () => { await room.erase(); forget(room.code); go('#/'); };
  if (view === 'move') return html`<p>Scannen, um das Turnier auf einem anderen Gerät zu leiten.</p><${Qr} text=${siteUrl(`#/host/${room.code}/${room.keyText}`)} label="QR-Code für den Host-Zugang"/>`;
  if (view === 'erase') return html`<p>Das Turnier verschwindet auf allen Geräten.</p><button class="btn" onClick=${erase}>Endgültig löschen</button><button class="btn soft" onClick=${() => setView('')}>Behalten</button>`;
  return html`<${Stepper} label="Tische" value=${s.cfg.tables} min=${1} max=${12} onChange=${(v) => attempt(room, (d) => E.setTables(d, v))}/>
    ${lobby && html`<${Stepper} label="Pro Team" value=${s.cfg.size} min=${1} max=${8} onChange=${(v) => attempt(room, (d) => { d.cfg.size = v; })}/>
      <${Choice} label="Modus" value=${s.cfg.mode} onChange=${(v) => attempt(room, (d) => { d.cfg.mode = v; })} options=${[{ value: 'ko', label: 'K.-o.' }, { value: 'groups', label: 'Gruppen + K.-o.' }]}/>
      <${Switch} label="Start in 15 Minuten" checked=${s.autoStart > 0} onChange=${(on) => attempt(room, (d, now) => { d.autoStart = on ? now + 15 * 60000 : 0; })}/>
      <${Switch} label="Anmeldung geschlossen" checked=${s.locked} onChange=${(on) => attempt(room, (d) => { d.locked = on; })}/>`}
    ${!lobby && E.canRedraw(s) && html`<div class="two"><button class="btn soft" onClick=${() => attempt(room, (d, now) => E.redraw(d, now), done)}>Neu auslosen</button><button class="btn soft" onClick=${() => attempt(room, (d) => E.backToLobby(d), done)}>Zur Anmeldung</button></div>`}
    <div class="two"><button class="btn soft" onClick=${() => setView('move')}>Gerät wechseln</button><button class="btn soft" onClick=${() => setView('erase')}>Löschen</button></div>`;
}

const tvLink = (room) => ({ title: 'Fernseher', onClick: () => window.open(`#/tv/${room.code}`, '_blank', 'noopener') });
const settings = (room) => ({ title: 'Einstellungen', body: (done) => html`<${Settings} room=${room} done=${done}/>` });

function Lobby({ room }) {
  const s = room.state; const n = s.order.length; const seen = useRef(n); useNow();
  useEffect(() => { if (n > seen.current) play('plop'); seen.current = n; }, [n]);
  const count = n + Math.ceil(s.solo.length / Math.min(2, s.cfg.size)); const ready = count >= E.minTeams(s.cfg);
  const plan = ready ? E.outlook(Math.min(64, count), s.cfg) : null; const url = joinUrl(room.code);
  return html`<main class="page host-lobby"><section class="invite"><${Qr} text=${url} label=${`QR-Code für Turnier ${room.code}`}/><button class="code" aria-label=${`Code ${room.code}, Link teilen`} onClick=${() => share(s.name, url, () => toast({ title: 'Link kopiert' }))}>${room.code}</button></section>
    <section class="lobby-teams"><h2>${n ? plural(n, 'Team', 'Teams') : 'Scannen und mitmachen'}</h2><${Teams} room=${room}/>${s.solo.length > 0 && html`<p>+ ${s.solo.map((p) => p.name).join(', ')} per Los</p>`}
      <${More} items=${[{ title: 'Team hinzufügen', body: (done) => html`<${AddTeam} room=${room} done=${done}/>` }, !room.team && { title: 'Mitspielen', body: (done) => html`<${PlayToo} room=${room} done=${done}/>` }, tvLink(room), settings(room)]}/></section>
    <div class="start-bar"><button class="btn big" disabled=${!ready} onClick=${() => attempt(room, (d, now) => E.start(d, now, Math.random, teamNames()), () => { play('win'); window.scrollTo(0, 0); })}>${ready ? 'Turnier starten' : `Ab ${E.minTeams(s.cfg)} Teams`}</button>
      ${plan && html`<p>${s.autoStart ? `Start in ${since(s.autoStart - Date.now())}` : `etwa ${span(plan.ms)}`}</p>`}</div></main>`;
}

function Live({ room }) {
  const s = room.state; const [pick, setPick] = useState(null); useNow(20000);
  const fc = useMemo(() => (s.phase === 'done' ? null : E.forecast(s, Date.now())), [s, Math.floor(Date.now() / 20000)]);
  const busy = Object.values(s.matches).filter(E.isBusy).sort((a, b) => a.table - b.table);
  return html`<main class="page host-live">${s.phase === 'done' ? html`<${Confetti}/><${Podium} s=${s}/><${Awards} s=${s}/>`
      : html`<section class="status"><${Big} line>${s.paused ? 'Pause' : `Ende ${clock(fc.end)}`}<//><button class="btn soft" onClick=${() => attempt(room, (d) => { d.paused = !d.paused; })}>${s.paused ? 'Weiter' : 'Pause'}</button></section>`}
    ${busy.length > 0 && html`<div class="tables">${busy.map((m) => html`<${TableCard} key=${m.id} room=${room} m=${m} onPick=${setPick}/>`)}</div>`}
    ${s.rounds > 0 && html`<${Bracket} s=${s} mine=${room.team} forecast=${fc} onPick=${setPick}/>`}
    ${s.groups.length > 0 && html`<${Groups} s=${s} mine=${room.team}/>`}
    <${More} items=${[s.phase !== 'done' && { title: 'Ansage', body: (done) => html`<${Announce} room=${room} done=${done}/>` }, { title: 'Teams', body: () => html`<${Teams} room=${room}/>` }, { title: 'Meldungen', body: () => html`<${Feed} s=${s} mine=${room.team}/>` }, tvLink(room), settings(room)]}/>
    ${pick && html`<${MatchDialog} room=${room} id=${pick} host forecast=${fc} onClose=${() => setPick(null)}/>`}</main>`;
}

export function Host({ room }) {
  const s = useRoom(room);
  useEffect(() => { keepAwake(true); return () => keepAwake(false); }, []);
  useEffect(() => { document.title = `${s?.name ?? 'Turnier'} (Host) – Letzter Becher`; }, [s?.name]);
  useEffect(() => watchFeed(room, (f) => f.kind === 'dispute' || !!(room.team && f.to?.includes(room.team)), (f) => (f.kind === 'call' ? 'call' : 'plop')), [room]);
  if (!s) return html`<${Header} title="" room=${room}/><main class="page"><section class="status"><${Big}>${room.missing ? 'Nicht gefunden' : 'Lade …'}<//></section></main>`;
  if (!room.active && room.wasActive) return html`<${Header} title=${s.name}/><main class="page"><section class="status"><${Big}>Läuft woanders<//><p>Ein anderes Gerät leitet das Turnier.</p><button class="btn big" onClick=${() => room.takeOver()}>Hier übernehmen</button></section></main>`;
  return html`<${Header} title=${s.name} room=${room}/>${s.phase === 'lobby' ? html`<${Lobby} room=${room}/>` : html`<${Live} room=${room}/>`}`;
}
