import { html, useState, Mark, Header, Stepper, Switch, Choice, Dialog, rackSpots, CupShape, go } from '../ui.js';
import { cleanConfig, RULES } from '../engine.js';
import { normalizeCode, isCode } from '../crypto.js';
import { load, save } from '../storage.js';
import { HostRoom } from '../room.js';
import { play, oops } from '../notify.js';

// Das Dreieck auf der Startseite ist spielbar: bis zum letzten Becher.
function HeroRack() {
  const [gone, set] = useState(0b0110110011);
  const { rows, height, spots } = rackSpots(10);
  const left = spots.filter((_, i) => !(gone & (1 << i))).length;
  const tap = (i) => { const hit = !(gone & (1 << i)); play(hit && left === 2 ? 'win' : 'plop'); set(hit && left === 1 ? 0 : gone ^ (1 << i)); };
  return html`<svg class="hero-rack" viewBox=${`0 0 ${rows} ${height}`} role="group" aria-label="Becher zum Antippen">
    ${spots.map((p, i) => html`<g key=${i} class="tap" role="button" tabindex="0" aria-label=${`Becher ${i + 1}`} aria-pressed=${!!(gone & (1 << i))} onClick=${() => tap(i)}
      onKeyDown=${(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), tap(i))}><circle cx=${p.x} cy=${p.y} r=".5" fill="transparent"/><${CupShape} ...${p} gone=${gone & (1 << i)}/></g>`)}</svg>`;
}

export function Home() {
  const [code, setCode] = useState(''); const [info, setInfo] = useState(false);
  const recent = load('recent', []).slice(0, 3);
  const join = (c) => { if (isCode(c)) go(`#/t/${c}`); };
  const type = (e) => { const c = normalizeCode(e.target.value); setCode(c); e.target.value = c; join(c); };
  return html`<main class="home-page"><svg class="foam" viewBox="0 0 400 60" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0H400V26C372 50 344 50 312 30S250 14 214 38S140 60 104 36S36 22 0 44Z"/></svg>
    <div class="hero-text"><h1>Letzter Becher</h1><p>Bier-Pong-Turniere, live auf jedem Handy.</p>
      <a class="btn big" href="#/neu">Turnier starten</a>
      <form onSubmit=${(e) => { e.preventDefault(); join(code); }}><input class="code-input" aria-label="Turniercode eingeben" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="8" placeholder="Code eingeben" value=${code} onInput=${type}/></form>
      ${recent.length > 0 && html`<ul class="recent">${recent.map((r) => html`<li key=${r.code}><a href=${r.role === 'host' ? `#/host/${r.code}` : `#/t/${r.code}`}>${r.name}</a></li>`)}</ul>`}</div>
    <${HeroRack}/>
    <footer><button class="link" onClick=${() => setInfo(true)}>Datenschutz</button><a href="brand/">Marke</a><a href="https://github.com/muckiseftle/bier_pong">GitHub</a></footer>
    ${info && html`<${Dialog} title="Datenschutz" onClose=${() => setInfo(false)}><p>Keine Anmeldung, keine Cookies, kein Tracking.</p><p>Namen und Spielstände laufen verschlüsselt über öffentliche MQTT-Server und verfallen dort nach drei Tagen. Lesen kann sie nur, wer den Turniercode hat.</p><p>Schaltest du Mitteilungen ein, stellt ntfy.sh sie verschlüsselt über den Push-Dienst deines Browsers zu.</p><//>`}</main>`;
}

export function Create() {
  const [name, setName] = useState('');
  const [cfg, setCfg] = useState(() => cleanConfig(load('cfg', { rules: ['elbow', 'bounce', 'redemption'] })));
  const [busy, setBusy] = useState(false); const [more, setMore] = useState(false);
  const set = (k) => (v) => setCfg((c) => ({ ...c, [k]: v }));
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { save('cfg', { ...cfg, note: '' }); go(`#/host/${await HostRoom.create(name || 'Bier-Pong-Turnier', cfg)}`); } catch (err) { oops(err); setBusy(false); }
  };
  return html`<${Header} title="Neues Turnier"/><main class="page narrow"><form class="form" onSubmit=${submit}>
    <input class="big-input" aria-label="Name des Turniers" value=${name} maxlength="40" placeholder="Name des Turniers" onInput=${(e) => setName(e.target.value)}/>
    <div class="card"><${Choice} label="Modus" value=${cfg.mode} onChange=${set('mode')} options=${[{ value: 'ko', label: 'K.-o.' }, { value: 'groups', label: 'Gruppen + K.-o.' }]}/>
      <${Choice} label="Becher" value=${cfg.cups} onChange=${set('cups')} options=${[{ value: 10, label: '10' }, { value: 6, label: '6' }]}/>
      <${Stepper} label="Tische" value=${cfg.tables} min=${1} max=${12} onChange=${set('tables')}/>
      <${Stepper} label="Pro Team" value=${cfg.size} min=${1} max=${8} onChange=${set('size')}/></div>
    <button class="btn big" disabled=${busy}>Weiter</button><button type="button" class="link" onClick=${() => setMore(true)}>Hausregeln</button>
    ${more && html`<${Dialog} title="Hausregeln" onClose=${() => setMore(false)}>${RULES.map((r) => html`<${Switch} key=${r.id} label=${r.label} checked=${cfg.rules.includes(r.id)} onChange=${(on) => set('rules')(on ? [...cfg.rules, r.id] : cfg.rules.filter((x) => x !== r.id))}/>`)}
      <${Switch} label="Spiel um Platz 3" checked=${cfg.third} onChange=${set('third')}/><${Switch} label="Teams zählen selbst" checked=${cfg.selfReport} onChange=${set('selfReport')}/>
      <input aria-label="Eigene Hausregel" value=${cfg.note} maxlength="240" placeholder="Eigene Hausregel" onInput=${(e) => set('note')(e.target.value)}/><button type="button" class="btn" onClick=${() => setMore(false)}>Fertig</button><//>`}</form></main>`;
}
