// Alles rund um ein einzelnes Spiel: Tisch von oben, Ergebnis, Tabellen, Meldungen.
import { html, useState, Dialog, Rack, rackSpots, CupShape, clock, since, useNow, plural } from '../ui.js';
import * as E from '../engine.js';
import { oops, play } from '../notify.js';

// Der Tisch von oben. Getroffene Becher antippen, mehr müssen die Teams nicht tun.
export function Table({ room, m, me }) {
  const s = room.state;
  const [guess, setGuess] = useState({});
  const [bottom, top] = me === m.b ? ['b', 'a'] : ['a', 'b'];
  const { rows, height, spots } = rackSpots(s.cfg.cups);
  const gone = (side, i) => guess[side + i] ?? !!((side === 'a' ? m.xa : m.xb) & (1 << i));
  const tap = async (side, i) => {
    const k = side + i; const next = !gone(side, i);
    setGuess((g) => ({ ...g, [k]: next }));
    if (next) { play('plop'); navigator.vibrate?.(30); }
    try { await room.send('cup', { match: m.id, side, i, gone: next }); } catch (e) { oops(e); }
    setGuess((g) => { const { [k]: _, ...rest } = g; return rest; });
  };
  const left = (side) => spots.filter((_, i) => !gone(side, i)).length;
  const total = height * 2 + 1.1;
  const rack = (side, isTop) => html`<g transform=${isTop ? 'translate(0 .15)' : `rotate(180 ${rows / 2} ${total / 2}) translate(0 .15)`}>
    ${spots.map((p, i) => html`<g key=${side + i} class="tap" role="button" tabindex="0" aria-pressed=${gone(side, i)} aria-label=${`Becher ${i + 1} von ${E.teamName(s, m[side])}`}
      onClick=${() => tap(side, i)} onKeyDown=${(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), tap(side, i))}>
      <circle cx=${p.x} cy=${p.y} r=".5" fill="transparent"/><${CupShape} ...${p} gone=${gone(side, i)}/></g>`)}</g>`;
  const line = (side) => html`<div class="table-team"><span>${side === (me === m.b ? 'b' : 'a') && me ? 'Wir' : E.teamName(s, m[side])}</span><b>${left(side)}</b></div>`;
  return html`<div class="table" style=${{ '--ratio': rows / total }}>${line(top)}
    <svg viewBox=${`0 0 ${rows} ${total}`} role="group" aria-label="Tisch von oben"><path d=${`M.2 ${total / 2}H${rows - 0.2}`}/>${rack(top, true)}${rack(bottom, false)}</svg>${line(bottom)}</div>`;
}

// Zwei Tipps: Wer hat gewonnen, wie viele Becher standen noch.
export function WinnerPick({ s, m, me, onDone }) {
  const [winner, pick] = useState(null);
  const name = (t) => (t === me ? 'Wir' : E.teamName(s, t));
  if (!winner) return html`<div class="pick"><p>Wer hat gewonnen?</p><div class="two">${(me === m.b ? [m.b, m.a] : [m.a, m.b]).map((t) => html`<button class="btn soft" onClick=${() => pick(t)}>${name(t)}</button>`)}</div></div>`;
  return html`<div class="pick"><p>Becher übrig?</p><div class="cups-pick">${Array.from({ length: s.cfg.cups }, (_, i) => html`<button onClick=${() => onDone(winner, i + 1)}>${i + 1}</button>`)}</div></div>`;
}

// Nur wenn etwas Besonderes ansteht, bekommt ein Tisch eine Zeile Text.
export function Note({ s, m, now }) {
  useNow();
  if (m.disputed) return 'Strittig';
  if (m.status === 'report') return `Zählt in ${since(m.report.at + E.REPORT_GRACE - now())}`;
  if (m.over) return `Zählt in ${since(m.over + E.overGrace(s) - now())}`;
  return m.status === 'called' ? 'Aufgerufen' : '';
}

export function TableCard({ room, m, onPick, racks }) {
  const s = room.state;
  const row = (side) => html`<span class="tc-team">${racks && html`<${Rack} cups=${s.cfg.cups} gone=${side === 'a' ? m.xa : m.xb}/>`}<strong>${E.teamName(s, m[side])}</strong><b>${E.cupsLeft(s, m, side)}</b></span>`;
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
