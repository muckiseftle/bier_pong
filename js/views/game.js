// Alles rund um ein einzelnes Spiel: Tisch von oben, Ergebnis, Tabellen, Meldungen.
import { html, useState, Dialog, Rack, rackSpots, CupShape, clock, since, useNow, plural } from '../ui.js';
import * as E from '../engine.js';
import { oops, play } from '../notify.js';

// Der Tisch von oben, für alle, die live mitzählen wollen. Umgestellt wird mit einem Tipp:
// Die übrigen Becher rücken zur passenden Aufstellung zusammen.
export function Table({ room, m, me }) {
  const s = room.state;
  const [guess, setGuess] = useState({});
  const [bottom, top] = me === m.b ? ['b', 'a'] : ['a', 'b'];
  const wide = rackSpots(s.cfg.cups); const forms = { a: E.formation(s, m, 'a'), b: E.formation(s, m, 'b') };
  const key = (side, i) => `${side}${forms[side].cups}-${i}`;
  const gone = (side, i) => guess[key(side, i)] ?? !!(forms[side].gone & (1 << i));
  const tap = async (side, i) => {
    const k = key(side, i); const next = !gone(side, i);
    setGuess((g) => ({ ...g, [k]: next }));
    if (next) { play('plop'); navigator.vibrate?.(30); }
    try { await room.send('cup', { match: m.id, side, i, gone: next }); } catch (e) { oops(e); }
    setGuess((g) => { const { [k]: _, ...rest } = g; return rest; });
  };
  const left = (side) => Array.from({ length: forms[side].cups }, (_, i) => gone(side, i)).filter((x) => !x).length;
  const total = wide.height * 2 + 1.1; const { rows } = wide;
  const rack = (side, isTop) => { const f = rackSpots(forms[side].cups); const dx = (rows - f.rows) / 2; return html`<g transform=${isTop ? 'translate(0 .15)' : `rotate(180 ${rows / 2} ${total / 2}) translate(0 .15)`}>
    ${f.spots.map((q, i) => { const p = { x: q.x + dx, y: q.y }; return html`<g key=${key(side, i)} class="tap" role="button" tabindex="0" aria-pressed=${gone(side, i)} aria-label=${`Becher ${i + 1} von ${E.teamName(s, m[side])}`}
      onClick=${() => tap(side, i)} onKeyDown=${(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), tap(side, i))}>
      <circle cx=${p.x} cy=${p.y} r=".5" fill="transparent"/><${CupShape} ...${p} gone=${gone(side, i)}/></g>`; })}</g>`; };
  const line = (side) => html`<div class="table-team"><span>${m[side] === me ? 'Wir' : E.teamName(s, m[side])}</span>${forms[side].gone > 0 && left(side) > 0 && html`<button class="link" onClick=${() => room.send('rerack', { match: m.id, side }).catch(oops)}>Umstellen</button>`}<b>${left(side)}</b></div>`;
  return html`<div class="table" style=${{ '--ratio': rows / total }}>${line(top)}
    <svg viewBox=${`0 0 ${rows} ${total}`} role="group" aria-label="Tisch von oben"><path d=${`M.2 ${total / 2}H${rows - 0.2}`}/>${rack(top, true)}${rack(bottom, false)}</svg>${line(bottom)}</div>`;
}

// Der Stand als zwei große Zahlen, wenn die Kamera oder das andere Team zählt.
export function Score({ s, m, me }) {
  const sides = me === m.b ? ['b', 'a'] : ['a', 'b'];
  return html`<div class="score">${sides.map((side) => html`<div><b>${E.cupsLeft(s, m, side)}</b><span>${m[side] === me ? 'Wir' : E.teamName(s, m[side])}</span></div>`)}</div>`;
}

// Zwei Tipps: Wer hat gewonnen, wie viele Becher standen noch.
export function WinnerPick({ s, m, me, onDone, onBack }) {
  const [winner, pick] = useState(null);
  const name = (t) => (t === me ? 'Wir' : E.teamName(s, t));
  if (!winner) return html`<div class="pick"><h2>Wer hat gewonnen?</h2><div class="two">${(me === m.b ? [m.b, m.a] : [m.a, m.b]).map((t) => html`<button class="btn soft" onClick=${() => pick(t)}>${name(t)}</button>`)}</div>${onBack && html`<button class="link" onClick=${onBack}>Wir spielen noch</button>`}</div>`;
  const known = E.counted(m) ? E.cupsLeft(s, m, winner === m.a ? 'a' : 'b') : 0;
  return html`<div class="pick"><h2>Wie viele Becher standen noch?</h2><p>${winner === me ? 'Zählt eure eigenen Becher.' : `Zählt die Becher von ${E.teamName(s, winner)}.`}</p>
    <div class="cups-pick">${Array.from({ length: s.cfg.cups }, (_, i) => html`<button class=${known === i + 1 ? 'known' : ''} onClick=${() => onDone(winner, i + 1)}>${i + 1}</button>`)}</div><button class="link" onClick=${() => pick(null)}>Zurück</button></div>`;
}

// Nur wenn etwas Besonderes ansteht, bekommt ein Tisch eine Zeile Text.
export function Note({ s, m, now }) {
  useNow();
  if (m.disputed) return 'Strittig, der Host entscheidet';
  if (m.status === 'report') return `Zählt in ${since(m.report.at + E.REPORT_GRACE - now())}`;
  if (m.over) return `Zählt in ${since(m.over + E.overGrace(s, m) - now())}`;
  if (E.cameraAt(s, m.table)?.view === 'blind') return 'Kamera sieht gerade nichts';
  return m.status === 'called' ? 'Aufgerufen' : '';
}

export function TableCard({ room, m, onPick, racks }) {
  const s = room.state; const known = E.counted(m);
  const row = (side) => { const f = E.formation(s, m, side); return html`<span class="tc-team">${racks && known && html`<${Rack} cups=${f.cups} gone=${f.gone} width=${rackSpots(s.cfg.cups).rows}/>`}<strong>${E.teamName(s, m[side])}</strong>${known && html`<b>${E.cupsLeft(s, m, side)}</b>`}</span>`; };
  const inner = html`<span class="tc-no"><i class="sr">Tisch </i>${m.table}</span><span class="tc-body">${row('a')}${row('b')}<small><${Note} s=${s} m=${m} now=${() => room.now()}/></small></span>`;
  const cls = `table-card ${m.status} ${m.disputed ? 'disputed' : ''}`;
  return onPick ? html`<button class=${cls} onClick=${() => onPick(m.id)}>${inner}</button>` : html`<article class=${cls}>${inner}</article>`;
}

export function MatchDialog({ room, id, host, onClose, forecast }) {
  const s = room.state; const m = s.matches[id]; const [more, setMore] = useState(false);
  if (!m) return null;
  const run = (fn) => { try { room.run(fn); onClose(); } catch (e) { oops(e); } };
  const busy = E.isBusy(m); const at = forecast?.starts[id];
  const side = (t) => html`<p class=${m.winner && m.winner === t ? 'won' : ''}><strong>${E.teamName(s, t) || 'Noch offen'}</strong>${m.status === 'done' && html`<b>${m.winner === t ? (m.wo ? 'w.o.' : m.left) : 0}</b>`}</p>`;
  return html`<${Dialog} title=${busy ? `Tisch ${m.table}` : E.matchName(s, m)} onClose=${onClose}><div class="versus">${side(m.a)}${side(m.b)}</div>
    ${(m.status === 'ready' || m.status === 'wait') && at && html`<p>Etwa ${clock(at)} Uhr</p>`}
    ${host && busy && html`<${WinnerPick} s=${s} m=${m} onDone=${(w, n) => run((d, now) => E.report(d, id, { by: 'host', winner: w, left: n }, now))}/>
      ${more ? html`${m.status === 'called' && html`<div class="two"><button class="btn soft" onClick=${() => run((d, now) => E.callAgain(d, id, now))}>Noch mal rufen</button><button class="btn soft" onClick=${() => run((d, now) => E.postpone(d, id, now))}>Zurückstellen</button></div>`}
        <p>Kampflos weiter:</p><div class="two">${[m.a, m.b].map((t) => html`<button class="btn soft" onClick=${() => run((d, now) => E.walkover(d, id, t, now))}>${E.teamName(s, t)}</button>`)}</div>` : html`<button class="link" onClick=${() => setMore(true)}>Team fehlt?</button>`}`}
    ${host && E.canUndo(s, m) && html`<button class="btn soft" onClick=${() => run((d, now) => E.undo(d, id, now))}>Zurücknehmen</button>`}<//>`;
}

export function Groups({ s, mine, from = 0, count = s.groups.length }) {
  return html`<div class="groups">${s.groups.map((g, i) => (i < from || i >= from + count ? null : html`<table class="group"><caption>${g.name}</caption>
    <thead class="sr"><tr><th scope="col">Team</th><th scope="col">Siege</th><th scope="col">Becherdifferenz</th></tr></thead>
    <tbody>${E.standings(s, i).map((r, k) => html`<tr key=${r.id} class=${`${k < 2 ? 'through' : ''} ${r.id === mine ? 'mine' : ''}`}><th scope="row">${E.teamName(s, r.id)}</th><td><b>${r.wins}</b></td><td>${r.diff > 0 ? '+' : ''}${r.diff}</td></tr>`)}</tbody></table>`))}</div>`;
}

export function Feed({ s, mine }) {
  const list = s.feed.filter((f) => !f.to || (mine && f.to.includes(mine))).reverse();
  return list.length ? html`<ol class="feed">${list.map((f) => html`<li key=${f.id}><time>${clock(f.at)}</time><div><strong>${f.title}</strong><p>${f.text}</p></div></li>`)}</ol>` : html`<p>Noch nichts passiert.</p>`;
}

export const Rules = ({ s }) => html`<ul class="rules"><li>${plural(s.cfg.cups, 'Becher', 'Becher')} pro Team</li>${E.RULES.filter((r) => s.cfg.rules.includes(r.id)).map((r) => html`<li><strong>${r.label}</strong> ${r.text}</li>`)}${s.cfg.note && html`<li>${s.cfg.note}</li>`}</ul>`;

export function Podium({ s }) {
  const third = s.matches.p3?.status === 'done' ? s.matches.p3.winner : null;
  const places = [[1, s.champion], [2, s.order.find((t) => E.placeOf(s, t) === 2)], [3, third]].filter(([, t]) => t);
  return html`<ol class="podium">${places.map(([n, t]) => html`<li class=${`place${n}`}><b>${n}</b><strong>${E.teamName(s, t)}</strong></li>`)}</ol>`;
}
export const Awards = ({ s }) => html`<dl class="awards">${E.awards(s).map((a) => html`<div><dt>${a.title}</dt><dd>${E.teamName(s, a.team)}</dd></div>`)}</dl>`;
