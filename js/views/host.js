import { html, useState, useEffect, useMemo, useRef, Big, Header, Dialog, Icon, Qr, Stepper, Switch, Choice, Option, Tabs, Setting, Confetti, useRoom, useNow, useStore, clock, since, span, plural, share, joinUrl, siteUrl, go } from '../ui.js';
import * as E from '../engine.js';
import { teamNames } from '../names.js';
import { forget } from '../storage.js';
import { Bracket } from '../bracket.js';
import { Join, Squads, headcount } from './join.js';
import { TableCard, MatchDialog, Groups, Feed, Podium, Awards } from './game.js';
import { oops, toast, watchFeed, keepAwake, play, muted, setMuted } from '../notify.js';

const attempt = (room, fn, ok) => { try { room.run(fn); ok?.(); } catch (e) { oops(e); } };

function TeamDialog({ room, id, onClose }) {
  const s = room.state; const t = s.teams[id]; const [name, setName] = useState(t?.name); const lobby = s.phase === 'lobby';
  if (!t) return null;
  return html`<${Dialog} title=${t.name} onClose=${onClose}><form onSubmit=${(e) => { e.preventDefault(); attempt(room, (d) => E.renameTeam(d, id, name), onClose); }}><input aria-label="Teamname" value=${name} maxlength=${E.LIMITS.teamName} onInput=${(e) => setName(e.target.value)}/><button class="btn">Speichern</button></form>
    ${t.members.length > 0 && html`<ul class="list">${t.members.map((m) => html`<li>${m.name}${lobby && html`<button class="link" onClick=${() => attempt(room, (d) => E.kick(d, id, m.id))}>Entfernen</button>`}</li>`)}</ul>`}
    ${!t.out && s.phase !== 'done' && html`<button class="btn soft" onClick=${() => attempt(room, (d, now) => E.withdraw(d, id, now), onClose)}>${lobby ? 'Team löschen' : 'Team steigt aus'}</button>`}<//>`;
}

function AddTeam({ room, done }) {
  const [name, setName] = useState('');
  return html`<p>Für alle, die ohne Handy spielen. Ergebnisse trägt dann das andere Team oder du ein.</p><form onSubmit=${(e) => { e.preventDefault(); attempt(room, (d) => E.addTeam(d, { name, manual: true }), () => { setName(''); done(); }); }}><input required aria-label="Teamname" placeholder="Teamname" value=${name} maxlength=${E.LIMITS.teamName} onInput=${(e) => setName(e.target.value)}/><button class="btn">Hinzufügen</button></form>`;
}

function Teams({ room }) {
  const s = room.state; const [open, setOpen] = useState(null); const [add, setAdd] = useState(''); const lobby = s.phase === 'lobby';
  return html`<section class="block"><h2>${s.order.length ? headcount(s) : 'Noch ist niemand da'}</h2><p>${s.order.length ? 'Tippe auf ein Team, um es umzubenennen oder zu entfernen.' : 'Sobald jemand beitritt, steht das Team hier.'}</p><${Squads} s=${s} mine=${room.team} me=${room.me} onPick=${setOpen}/></section>
    ${lobby && html`<div class="options">${!room.team && html`<${Option} icon="team" title="Selbst mitspielen" text="Du leitest und spielst auf demselben Handy." onClick=${() => setAdd('me')}/>`}
      <${Option} icon="plus" title="Team von Hand eintragen" text="Für Leute ohne Handy." onClick=${() => setAdd('team')}/></div>`}
    ${add === 'team' && html`<${Dialog} title="Team eintragen" onClose=${() => setAdd('')}><${AddTeam} room=${room} done=${() => setAdd('')}/><//>`}
    ${add === 'me' && html`<${Dialog} title="Selbst mitspielen" onClose=${() => setAdd('')}><${Join} room=${room} host onDone=${() => setAdd('')}/><//>`}
    ${open && html`<${TeamDialog} key=${open} room=${room} id=${open} onClose=${() => setOpen(null)}/>`}`;
}

const PRESETS = ['Pizza ist da!', 'Zehn Minuten Pause', 'Trinkt mal ein Wasser', 'Alle zum Finale!'];
function Announce({ room, done }) {
  const [text, setText] = useState('');
  const tell = (t) => attempt(room, (d, now) => E.announce(d, t, now), () => { toast({ title: 'Ansage ist raus' }); done(); });
  return html`<p>Erscheint sofort auf allen Handys und auf dem Fernseher.</p><ul class="chips">${PRESETS.map((p) => html`<li><button onClick=${() => tell(p)}>${p}</button></li>`)}</ul><form onSubmit=${(e) => { e.preventDefault(); tell(text); }}><input required aria-label="Ansage" placeholder="Eigene Ansage" maxlength="160" value=${text} onInput=${(e) => setText(e.target.value)}/><button class="btn">Senden</button></form>`;
}

// ---------------------------------------------------------------- Einstellungen: jede Zeile sagt, was sie tut

const camState = { ok: 'zählt', wait: 'wartet auf volle Becher', blind: 'sieht nichts' };
function Cameras({ room }) {
  const s = room.state; const [table, setTable] = useState(s.cfg.tables === 1 ? 1 : 0); const cam = table && E.cameraAt(s, table);
  if (table) return html`<p>${cam ? 'Diese Kamera läuft. Scannst du den Code mit einem anderen Handy, übernimmt es.' : `Nimm ein übriges Handy und scanne damit diesen Code. Es führt dich durch die Einrichtung für Tisch ${table}.`}</p>
    <${Qr} text=${siteUrl(`#/kamera/${room.code}/${room.camKey}?tisch=${table}`)} label=${`QR-Code für die Kamera an Tisch ${table}`}/>
    ${cam && html`<button class="btn soft" onClick=${() => attempt(room, (d) => E.setCamera(d, table, null))}>Kamera abmelden</button>`}${s.cfg.tables > 1 && html`<button class="link" onClick=${() => setTable(0)}>Anderer Tisch</button>`}`;
  return html`<p>Ein Handy neben dem Tisch zählt die Becher von selbst. Pro Tisch brauchst du eins.</p><div class="options">${Array.from({ length: s.cfg.tables }, (_, i) => { const c = E.cameraAt(s, i + 1); return html`<${Option} icon="camera" title=${`Tisch ${i + 1}`} text=${c ? `Kamera ${camState[c.view] ?? 'läuft'}` : 'Noch keine Kamera'} onClick=${() => setTable(i + 1)}/>`; })}</div>`;
}

function Settings({ room }) {
  const s = room.state; const lobby = s.phase === 'lobby'; const [quiet, setQuiet] = useState(muted()); const cams = Object.keys(s.cams ?? {}).length;
  const erase = async () => { await room.erase(); forget(room.code); go('#/'); };
  const cfg = (k) => (v) => attempt(room, (d) => { d.cfg[k] = v; });
  const rules = E.RULES.filter((r) => s.cfg.rules.includes(r.id)).length;
  return html`<section class="block"><h2>Spiel</h2><div class="card settings">
      ${lobby && html`<${Choice} label="Modus" value=${s.cfg.mode} onChange=${cfg('mode')} options=${[{ value: 'ko', label: 'K.-o.' }, { value: 'groups', label: 'Gruppen, dann K.-o.' }]}/>
        <${Choice} label="Becher pro Team" value=${s.cfg.cups} onChange=${cfg('cups')} options=${[{ value: 10, label: '10' }, { value: 6, label: '6' }]}/>
        <${Stepper} label="Leute pro Team" hint="Mehr passen in kein Team." value=${s.cfg.size} min=${1} max=${8} onChange=${cfg('size')}/>`}
      <${Stepper} label="Tische" hint="So viele Spiele laufen gleichzeitig." value=${s.cfg.tables} min=${1} max=${12} onChange=${(v) => attempt(room, (d) => E.setTables(d, v))}/>
      <${Switch} label="Teams tragen Ergebnisse ein" hint="Aus: Nur du trägst ein, wer gewonnen hat." checked=${s.cfg.selfReport} onChange=${cfg('selfReport')}/>
      ${lobby && html`<${Switch} label="Spiel um Platz 3" hint="Die Verlierer der Halbfinals spielen noch einmal." checked=${s.cfg.third} onChange=${cfg('third')}/>`}
      <${Setting} icon="check" label="Hausregeln" hint="Alle sehen sie auf ihrem Handy." value=${rules || 'keine'} body=${(done) => html`${E.RULES.map((r) => html`<${Switch} key=${r.id} label=${r.label} hint=${r.text} checked=${s.cfg.rules.includes(r.id)} onChange=${(on) => cfg('rules')(on ? [...s.cfg.rules, r.id] : s.cfg.rules.filter((x) => x !== r.id))}/>`)}
        <input aria-label="Eigene Hausregel" value=${s.cfg.note} maxlength="240" placeholder="Eigene Hausregel" onChange=${(e) => cfg('note')(e.target.value.trim())}/><button class="btn" onClick=${done}>Fertig</button>`}/></div></section>
    ${lobby && html`<section class="block"><h2>Start</h2><div class="card settings">
      <${Switch} label="In 15 Minuten starten" hint=${s.autoStart ? `Noch ${since(s.autoStart - Date.now())}, dann geht es von selbst los.` : 'Alle sehen die Zeit herunterzählen.'} checked=${s.autoStart > 0} onChange=${(on) => attempt(room, (d, now) => { d.autoStart = on ? now + 15 * 60000 : 0; })}/>
      <${Switch} label="Anmeldung schließen" hint="Niemand Neues kann mehr beitreten." checked=${s.locked} onChange=${(on) => attempt(room, (d) => { d.locked = on; })}/></div></section>`}
    <section class="block"><h2>Geräte</h2><div class="card settings">
      <${Setting} icon="camera" label="Kamera am Tisch" hint="Ein Handy zählt die Becher von selbst." value=${cams ? plural(cams, 'läuft', 'laufen') : ''} body=${() => html`<${Cameras} room=${room}/>`}/>
      <${Setting} icon="tv" label="Fernseher" hint="Turnierbaum und Tische groß, ohne Bedienung." onClick=${() => window.open(`#/tv/${room.code}`, '_blank', 'noopener')}/>
      <${Setting} icon="phone" label="Auf anderem Gerät leiten" hint="Zum Beispiel, wenn dein Akku leer wird." body=${() => html`<p>Scanne den Code mit dem anderen Gerät. Danach leitet es das Turnier. Zeig ihn sonst niemandem.</p><${Qr} text=${siteUrl(`#/host/${room.code}/${room.keyText}`)} label="QR-Code für den Host-Zugang"/>`}/>
      <${Switch} label="Ton auf diesem Gerät" checked=${!quiet} onChange=${(on) => { setMuted(!on); setQuiet(!on); if (on) play('plop'); }}/></div></section>
    <section class="block"><h2>Turnier</h2><div class="card settings">
      ${!lobby && E.canRedraw(s) && html`<${Setting} icon="dice" label="Neu auslosen" hint="Geht, solange noch niemand spielt." onClick=${() => attempt(room, (d, now) => E.redraw(d, now), () => toast({ title: 'Neu ausgelost' }))}/>
        <${Setting} icon="back" label="Zurück zur Anmeldung" hint="Damit noch Teams dazukommen können." onClick=${() => attempt(room, (d) => E.backToLobby(d), () => window.scrollTo(0, 0))}/>`}
      <${Setting} icon="bin" label="Turnier löschen" hint="Es verschwindet auf allen Geräten." body=${(done) => html`<p>Alle Teams und Ergebnisse sind dann weg.</p><button class="btn" onClick=${erase}>Endgültig löschen</button><button class="btn soft" onClick=${done}>Behalten</button>`}/></div></section>`;
}

// ---------------------------------------------------------------- Vor dem Start

function Lobby({ room }) {
  const s = room.state; const n = s.order.length; const seen = useRef(n); const [tab, setTab] = useStore(`lobby:${room.code}`, 'invite'); useNow();
  useEffect(() => { if (n > seen.current) play('plop'); seen.current = n; }, [n]);
  const count = n + Math.ceil(s.solo.length / Math.min(2, s.cfg.size)); const ready = count >= E.minTeams(s.cfg);
  const plan = ready ? E.outlook(Math.min(64, count), s.cfg) : null; const url = joinUrl(room.code);
  return html`<main class="page host-lobby has-tabs"><${Tabs} value=${tab} onChange=${setTab} tabs=${[{ id: 'invite', icon: 'qr', label: 'Einladen' }, { id: 'teams', icon: 'team', label: 'Teams', badge: n }, { id: 'settings', icon: 'cog', label: 'Einstellungen' }]}/>
    ${tab === 'invite' && html`<section class="invite"><${Qr} text=${url} label=${`QR-Code für Turnier ${room.code}`}/><button class="code" aria-label=${`Code ${room.code}, Link teilen`} onClick=${() => share(s.name, url, () => toast({ title: 'Link kopiert' }))}>${room.code}</button></section>
      <section class="block"><h2>So geht’s</h2><ol class="how"><li class=${n ? 'done' : ''}><div><strong>Lass alle den QR-Code scannen</strong><small>Sie gründen ein Team oder treten einem bei.</small></div></li>
        <li class=${ready ? 'done' : ''}><div><strong>${n ? `${headcount(s)} dabei` : 'Warte, bis alle da sind'}</strong><small>${ready ? 'Das reicht zum Starten.' : `Du brauchst mindestens ${E.minTeams(s.cfg)} Teams.`}</small></div></li>
        <li><div><strong>Tippe auf „Turnier starten“</strong><small>Die App lost aus, ruft die Teams an die Tische und führt den Turnierbaum.</small></div></li></ol></section>
      <div class="options"><${Option} icon="next" title="Link verschicken" text="Zum Beispiel in eure Gruppe." onClick=${() => share(s.name, url, () => toast({ title: 'Link kopiert' }))}/>
        <${Option} icon="tv" title="Auf dem Fernseher zeigen" text="QR-Code und später der Turnierbaum in groß." href=${`#/tv/${room.code}`}/></div>`}
    ${tab === 'teams' && html`<${Teams} room=${room}/>`}${tab === 'settings' && html`<${Settings} room=${room}/>`}
    <div class="start-bar"><button class="btn big" disabled=${!ready} onClick=${() => attempt(room, (d, now) => E.start(d, now, Math.random, teamNames()), () => { play('win'); window.scrollTo(0, 0); })}>${ready ? 'Turnier starten' : `Ab ${E.minTeams(s.cfg)} Teams`}</button>
      ${plan && html`<p>${s.autoStart ? `Start in ${since(s.autoStart - Date.now())}` : `etwa ${span(plan.ms)}`}</p>`}</div></main>`;
}

// ---------------------------------------------------------------- Während des Turniers

function Live({ room }) {
  const s = room.state; const [pick, setPick] = useState(null); const [tab, setTab] = useStore(`live:${room.code}`, 'now'); const [open, setOpen] = useState(''); useNow(20000);
  const fc = useMemo(() => (s.phase === 'done' ? null : E.forecast(s, Date.now())), [s, Math.floor(Date.now() / 20000)]);
  const busy = Object.values(s.matches).filter(E.isBusy).sort((a, b) => b.disputed - a.disputed || a.table - b.table); const trouble = busy.filter((m) => m.disputed).length;
  const next = fc ? Object.values(s.matches).filter((m) => m.status === 'ready' && fc.starts[m.id]).sort((a, b) => fc.starts[a.id] - fc.starts[b.id]).slice(0, 4) : [];
  return html`<main class="page host-live has-tabs"><${Tabs} value=${tab} onChange=${setTab} tabs=${[{ id: 'now', icon: 'now', label: 'Jetzt', badge: trouble }, { id: 'tree', icon: 'tree', label: 'Turnierbaum' }, { id: 'teams', icon: 'team', label: 'Teams' }, { id: 'settings', icon: 'cog', label: 'Einstellungen' }]}/>
    ${tab === 'now' && html`${s.phase === 'done' ? html`<${Confetti}/><${Podium} s=${s}/><${Awards} s=${s}/>`
      : html`<section class="status"><${Big} line>${s.paused ? 'Pause' : `Ende ${clock(fc.end)}`}<//><button class="btn soft" onClick=${() => attempt(room, (d) => { d.paused = !d.paused; })}>${s.paused ? 'Weiter' : 'Pause'}</button></section>
        <p class="tip">${s.paused ? 'Neue Spiele starten erst, wenn du auf „Weiter“ tippst.' : s.cfg.selfReport ? 'Läuft von selbst: Die Teams tragen Ergebnisse ein, die App ruft die nächsten auf.' : 'Tippe nach jedem Spiel auf den Tisch und trag ein, wer gewonnen hat.'}</p>`}
      ${busy.length > 0 && html`<section class="block"><h2>An den Tischen</h2><p>Tippe auf einen Tisch, um ein Ergebnis einzutragen oder ein Team noch mal zu rufen.</p><div class="tables">${busy.map((m) => html`<${TableCard} key=${m.id} room=${room} m=${m} onPick=${setPick}/>`)}</div></section>`}
      ${next.length > 0 && html`<section class="block"><h2>Danach</h2><ul class="next-up">${next.map((m) => html`<li key=${m.id}><time>${clock(fc.starts[m.id])}</time><span>${E.teamName(s, m.a)} <small>gegen</small> ${E.teamName(s, m.b)}</span></li>`)}</ul></section>`}
      <div class="options">${s.phase !== 'done' && html`<${Option} icon="horn" title="Ansage an alle" text="Kommt auf jedem Handy an." onClick=${() => setOpen('say')}/>`}<${Option} icon="now" title="Verlauf" text="Alle Aufrufe und Ergebnisse." onClick=${() => setOpen('feed')}/></div>`}
    ${tab === 'tree' && html`${s.rounds > 0 && html`<${Bracket} s=${s} mine=${room.team} forecast=${fc} onPick=${setPick}/>`}${s.groups.length > 0 && html`<section class="block"><h2>Gruppen</h2><p>Die ersten zwei kommen weiter.</p><${Groups} s=${s} mine=${room.team}/></section>`}<p class="tip">Tippe auf ein Spiel, um ein Ergebnis zurückzunehmen.</p>`}
    ${tab === 'teams' && html`<${Teams} room=${room}/>`}${tab === 'settings' && html`<${Settings} room=${room}/>`}
    ${open === 'say' && html`<${Dialog} title="Ansage an alle" onClose=${() => setOpen('')}><${Announce} room=${room} done=${() => setOpen('')}/><//>`}${open === 'feed' && html`<${Dialog} title="Verlauf" onClose=${() => setOpen('')}><${Feed} s=${s} mine=${room.team}/><//>`}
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
