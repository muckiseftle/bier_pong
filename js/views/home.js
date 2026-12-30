import { html, useState, Header, Stepper, Dialog, Wizard, Option, Choice, useSteps, rackSpots, CupShape, go } from '../ui.js';
import { cleanConfig } from '../engine.js';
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

const Recent = ({ list, title }) => (list.length ? html`<section class="recent"><h2>${title}</h2><ul>${list.map((r) => html`<li key=${r.code}><a href=${r.role === 'host' ? `#/host/${r.code}` : `#/t/${r.code}`}><strong>${r.name}</strong><small>${r.role === 'host' ? 'Du leitest' : 'Du bist Gast'}</small></a></li>`)}</ul></section>` : null);

export function Home() {
  const [info, setInfo] = useState(false);
  return html`<main class="home-page"><svg class="foam" viewBox="0 0 400 60" preserveAspectRatio="none" aria-hidden="true"><path d="M0 0H400V26C372 50 344 50 312 30S250 14 214 38S140 60 104 36S36 22 0 44Z"/></svg>
    <div class="hero-text"><h1>Letzter Becher</h1><p>Bier-Pong-Turniere, live auf jedem Handy.</p>
      <div class="options"><${Option} main icon="door" title="Turnier beitreten" text="Du spielst mit oder schaust zu." href="#/beitreten"/>
        <${Option} icon="crown" title="Turnier leiten" text="Du legst es an und lädst alle ein." href="#/neu"/></div>
      <${Recent} title="Zuletzt" list=${load('recent', []).slice(0, 3)}/></div>
    <${HeroRack}/>
    <footer><button class="link" onClick=${() => setInfo(true)}>Datenschutz</button><a href="brand/">Marke</a><a href="https://github.com/muckiseftle/bier_pong">GitHub</a></footer>
    ${info && html`<${Dialog} title="Datenschutz" onClose=${() => setInfo(false)}><p>Keine Anmeldung, keine Cookies, kein Tracking.</p><p>Namen und Spielstände laufen verschlüsselt über öffentliche MQTT-Server und verfallen dort nach drei Tagen. Lesen kann sie nur, wer den Turniercode hat.</p><p>Schaltest du Mitteilungen ein, stellt ntfy.sh sie verschlüsselt über den Push-Dienst deines Browsers zu.</p><p>Die Kamera am Tisch wertet ihre Bilder auf dem Handy aus. Kein Bild verlässt das Gerät.</p><//>`}</main>`;
}

// Wer den QR-Code scannt, überspringt diese Seite.
export function Find() {
  const [code, setCode] = useState('');
  const join = (c) => { if (isCode(c)) go(`#/t/${c}`); };
  const type = (e) => { const c = normalizeCode(e.target.value); setCode(c); e.target.value = c; join(c); };
  return html`<${Header} title="Beitreten"/><main class="page narrow"><${Wizard} onBack=${() => go('#/')} title="Welches Turnier?" text="Gib den Code ein. Er steht beim Host unter dem QR-Code." onNext=${() => join(code)} disabled=${!isCode(code)}>
      <input class="big-input code-input" aria-label="Turniercode" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="8" placeholder="6 Zeichen" value=${code} onInput=${type}/>
      <p class="tip">Schneller geht es mit der Handykamera: QR-Code scannen, und du bist direkt im Turnier.</p>
      <${Recent} title="Oder wähle ein Turnier" list=${load('recent', []).slice(0, 5)}/><//></main>`;
}

export function Create() {
  const { step, to, back } = useSteps(1);
  const [name, setName] = useState('');
  const [cfg, setCfg] = useState(() => cleanConfig(load('cfg', { rules: ['elbow', 'bounce', 'redemption'] })));
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setCfg((c) => ({ ...c, [k]: v }));
  const create = async () => {
    setBusy(true);
    try { save('cfg', { ...cfg, note: '' }); go(`#/host/${await HostRoom.create(name.trim() || 'Bier-Pong-Turnier', cfg)}`); } catch (err) { oops(err); setBusy(false); }
  };
  const goBack = () => back(() => go('#/'));
  const page = step === 1 ? html`<${Wizard} key="1" at=${1} of=${3} onBack=${goBack} title="Wie heißt dein Turnier?" text="Den Namen sehen alle, die mitmachen." onNext=${() => to(2)}>
      <input class="big-input" aria-label="Name des Turniers" value=${name} maxlength="40" placeholder="Bier-Pong-Turnier" enterkeyhint="next" onInput=${(e) => setName(e.target.value)}/><//>`
    : step === 2 ? html`<${Wizard} key="2" at=${2} of=${3} onBack=${goBack} title="Wie wollt ihr spielen?" text="Tippe an, was besser passt." onNext=${() => to(3)}><div class="options">
        <${Option} icon="tree" title="K.-o." text="Wer verliert, ist raus. Geht am schnellsten." on=${cfg.mode === 'ko'} onClick=${() => set('mode')('ko')}/>
        <${Option} icon="team" title="Gruppen, dann K.-o." text="Alle spielen mehrmals, die Besten kommen weiter. Dauert länger." on=${cfg.mode === 'groups'} onClick=${() => set('mode')('groups')}/></div><//>`
    : html`<${Wizard} key="3" at=${3} of=${3} onBack=${goBack} title="Was steht bereit?" text="Alles lässt sich bis zum Start noch ändern." next="Turnier anlegen" onNext=${create} disabled=${busy}><div class="card">
        <${Stepper} label="Tische" hint="So viele Spiele laufen gleichzeitig." value=${cfg.tables} min=${1} max=${12} onChange=${set('tables')}/>
        <${Stepper} label="Leute pro Team" hint="Mehr passen in kein Team." value=${cfg.size} min=${1} max=${8} onChange=${set('size')}/>
        <${Choice} label="Becher pro Team" value=${cfg.cups} onChange=${set('cups')} options=${[{ value: 10, label: '10' }, { value: 6, label: '6' }]}/></div><//>`;
  return html`<${Header} title="Turnier leiten"/><main class="page narrow">${page}</main>`;
}
