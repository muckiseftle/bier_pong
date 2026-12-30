// Beitreten: eine Frage pro Bildschirm, danach die Übersicht, wer dabei ist.
import { html, useState, useEffect, useRef, Big, Dialog, Qr, Wizard, Option, Icon, useSteps, useNow, since, plural, share, joinUrl } from '../ui.js';
import * as E from '../engine.js';
import { suggestName } from '../names.js';
import { load, save } from '../storage.js';
import { oops, toast, canNotify, permission, play } from '../notify.js';

const names = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} und ${list.at(-1)}`);
export const places = (s, t) => Math.max(0, s.cfg.size - t.members.length);

export function Join({ room, invited, onDone, host = false }) {
  const s = room.state; const direct = invited && s.teams[invited] ? invited : null;
  const { step, to, back, finish } = useSteps(direct ? 'me' : 'how');
  const [how, setHow] = useState(direct ? 'join' : ''); const [team, setTeam] = useState(direct);
  const [me, setMe] = useState(load('name', '')); const [name, setName] = useState('');
  const [busy, setBusy] = useState(false); const input = useRef();
  const teams = s.order.map((id) => s.teams[id]); const open = teams.filter((t) => places(s, t)); const full = teams.filter((t) => !places(s, t));
  const taken = teams.some((t) => t.name.toLowerCase() === name.trim().toLowerCase());
  const target = team && s.teams[team];
  useEffect(() => { input.current?.focus({ preventScroll: true }); }, [step]);
  // Das gewählte Team ist inzwischen weg oder voll: zurück zur Auswahl statt Fehlermeldung am Ende.
  useEffect(() => { if (step === 'me' && how === 'join' && !busy && (!target || !places(s, target))) { toast({ title: target ? `${target.name} ist jetzt voll` : 'Das Team gibt es nicht mehr' }); setTeam(null); setHow(''); to('how'); } }, [s]);

  const submit = async () => {
    save('name', me.trim());
    // Die Frage nach Mitteilungen muss direkt am Tipp hängen, sonst blockt der Browser sie.
    const asked = !host && canNotify() && permission() === 'default' ? Notification.requestPermission().catch(() => {}) : null;
    setBusy(true);
    try {
      await room.send(...(how === 'new' ? ['team', { name, me }] : how === 'solo' ? ['solo', { me }] : ['join', { team, me }]));
      play('plop'); await asked; finish(); onDone?.();
    } catch (err) { oops(err); setBusy(false); }
  };
  const choose = (kind) => { setHow(kind); to(kind === 'new' ? 'name' : kind === 'join' ? 'team' : 'me'); };
  const goBack = () => back((set) => { setHow(''); setTeam(null); set('how'); });
  const of = how === 'solo' ? 2 : 3;

  if (s.locked && !host) return html`<section class="status"><${Big}>Anmeldung zu<//><p>Der Host nimmt gerade niemanden mehr auf. Gleich geht es los.</p></section>`;
  if (step === 'how') return html`<${Wizard} key="how" at=${1} of=${3} title="Wie machst du mit?" text=${host ? 'Du bleibst Host und spielst zusätzlich.' : 'Tippe an, was auf dich zutrifft.'}><div class="options">
      <${Option} icon="plus" title="Neues Team gründen" text="Du gibst dem Team einen Namen. Andere können dazukommen." onClick=${() => choose('new')}/>
      <${Option} icon="team" title="Team beitreten" disabled=${!open.length} text=${open.length ? `Dein Team gibt es schon. ${plural(open.length, 'Team hat', 'Teams haben')} noch Platz.` : teams.length ? 'Alle Teams sind voll.' : 'Noch gibt es kein Team. Gründe das erste.'} onClick=${() => choose('join')}/>
      ${s.cfg.size > 1 && !host && html`<${Option} icon="dice" title="Zulosen lassen" text="Du bist allein da? Beim Start kommst du in ein Team." onClick=${() => choose('solo')}/>`}</div><//>`;
  if (step === 'name') return html`<${Wizard} key="name" at=${2} of=${3} onBack=${goBack} title="Wie heißt euer Team?" text="So steht ihr später im Turnierbaum." onNext=${() => to('me')} disabled=${!name.trim() || taken}>
      <input class="big-input" ref=${input} aria-label="Teamname" aria-invalid=${taken} value=${name} maxlength=${E.LIMITS.teamName} autocomplete="off" enterkeyhint="next" placeholder="Teamname" onInput=${(e) => setName(e.target.value)}/>
      ${taken && html`<p class="tip" role="alert">Den Namen gibt es schon. Nimm einen anderen.</p>`}
      <button type="button" class="btn soft" onClick=${() => setName(suggestName(s, name))}><${Icon} name="dice"/>Namen vorschlagen</button><//>`;
  if (step === 'team') return html`<${Wizard} key="team" at=${2} of=${3} onBack=${goBack} title="Welches Team?" text="Tippe dein Team an."><ul class="squads pick-squad">
      ${open.map((t) => html`<li key=${t.id}><button type="button" class="squad" onClick=${() => { setTeam(t.id); to('me'); }}><strong>${t.name}</strong><small>${t.members.length ? names(t.members.map((m) => m.name)) : 'Noch niemand'}</small><em>${plural(places(s, t), 'Platz', 'Plätze')} frei</em></button></li>`)}
      ${full.map((t) => html`<li key=${t.id}><div class="squad full"><strong>${t.name}</strong><small>${names(t.members.map((m) => m.name))}</small><em>voll</em></div></li>`)}</ul><//>`;
  const text = how === 'new' ? `Du gründest „${name.trim()}“.` : how === 'solo' ? 'Beim Start losen wir dir ein Team zu.'
    : target ? `Du kommst ins Team „${target.name}“${target.members.length ? ` zu ${names(target.members.map((m) => m.name))}` : ''}.` : '';
  return html`<${Wizard} key="me" at=${of} of=${of} onBack=${goBack} title="Wie heißt du?" text=${text} onNext=${submit} disabled=${busy || !me.trim()}>
    <input class="big-input" ref=${input} aria-label="Dein Name" value=${me} maxlength=${E.LIMITS.memberName} autocomplete="given-name" enterkeyhint="go" placeholder="Dein Name" onInput=${(e) => setMe(e.target.value)}/><//>`;
}

// ---------------------------------------------------------------- Wer ist dabei?

export function Squads({ s, mine, me, onPick }) {
  const order = [...s.order].sort((a, b) => (b === mine) - (a === mine));
  return html`<ul class="squads">${order.map((id) => {
    const t = s.teams[id]; const free = s.phase === 'lobby' ? places(s, t) : 0;
    const inner = html`<strong>${t.name}</strong><small>${t.members.length ? t.members.map((m) => (m.id === me ? 'Du' : m.name)).join(', ') : 'Ohne Handy dabei'}</small>${t.out ? html`<em>ausgestiegen</em>` : free > 0 && html`<em>${plural(free, 'Platz', 'Plätze')} frei</em>`}`;
    const cls = `squad ${id === mine ? 'mine' : ''} ${t.out ? 'gone' : ''}`;
    return html`<li key=${id}>${onPick ? html`<button class=${cls} onClick=${() => onPick(id)}>${inner}</button>` : html`<div class=${cls}>${inner}</div>`}</li>`;
  })}</ul>${s.solo.length > 0 && html`<p class="tip">Werden zugelost: ${names(s.solo.map((p) => (p.id === me ? 'du' : p.name)))}</p>`}`;
}
export const headcount = (s) => `${plural(s.order.length, 'Team', 'Teams')}, ${plural(s.order.reduce((n, id) => n + s.teams[id].members.length, s.solo.length), 'Person', 'Personen')}`;

export function Lobby({ room, team, solo, children }) {
  const s = room.state; const t = team && s.teams[team]; const [invite, setInvite] = useState(false); useNow();
  const free = t ? places(s, t) : 0; const url = joinUrl(room.code, team);
  return html`<section class="joined"><h1><span class="tick"><${Icon} name="check" size=${30}/></span>Du bist dabei!</h1>
      <p>${s.autoStart ? `Start in ${since(s.autoStart - room.now())}.` : 'Sobald der Host startet, steht hier euer Tisch.'} Du musst nichts mehr tun.</p></section>
    ${solo ? html`<section class="card my-team"><h2>Du wirst zugelost</h2><p>Beim Start kommst du in ein Team mit freiem Platz.</p><button class="btn soft" onClick=${() => room.send('leave').catch(oops)}>Doch selbst wählen</button></section>`
    : html`<section class="card my-team"><small>Dein Team</small><h2 class="team-name">${t.name}</h2><ul>${t.members.map((m) => html`<li key=${m.id}><i>${m.name.slice(0, 1).toUpperCase()}</i>${m.name}${m.id === room.me && html`<small>du</small>`}</li>`)}
        ${free > 0 && html`<li class="free"><i>+</i>${plural(free, 'Platz', 'Plätze')} frei</li>`}</ul>${free > 0 && html`<button class="btn soft" onClick=${() => setInvite(true)}>Mitspieler einladen</button>`}</section>`}
    ${children}
    <section class="block"><h2>Alle, die dabei sind</h2><p>${headcount(s)}</p><${Squads} s=${s} mine=${team} me=${room.me}/></section>
    ${invite && html`<${Dialog} title="Mitspieler einladen" onClose=${() => setInvite(false)}><p>Wer diesen Code scannt, landet direkt in „${t.name}“.</p><${Qr} text=${url} label="QR-Code zum Beitritt ins Team"/><button class="btn" onClick=${() => share(t.name, url, () => toast({ title: 'Link kopiert' }))}>Link teilen</button><//>`}`;
}
