// Turnierbaum. Die Verbindungen sind Bierleitungen: Wer gewinnt, in dessen
// Leitung fließt es zum nächsten Spiel.
import { html, useRef, useEffect, useState, clock } from './ui.js';
import { roundName, teamName, isBusy, cupsLeft, koRound } from './engine.js';

const W = 210; const H = 76; const GX = 40; const GY = 28; const TOP = 48;

// Baut die Kästen unterhalb eines Wurzelspiels auf. „from“ blendet frühere Runden aus.
export function layout(s, { from = 0, root = [s.rounds - 1, 0] } = {}) {
  const nodes = new Map(); let slot = 0;
  const put = (r, i) => {
    const m = s.matches[`k${r}-${i}`];
    if (r < from) return null;
    const kids = r ? [put(r - 1, 2 * i), put(r - 1, 2 * i + 1)].filter(Boolean) : [];
    if (m.bye) return null;
    const y = kids.length ? kids.reduce((a, k) => a + k.y, 0) / kids.length : TOP + slot++ * (H + GY);
    const n = { m, y, x: (r - from) * (W + GX), kids };
    nodes.set(m.id, n);
    return n;
  };
  const top = put(...root);
  if (!top) return { all: [], width: W, height: H, heads: [] };
  if (s.matches.p3 && root[0] === s.rounds - 1) nodes.set('p3', { m: s.matches.p3, x: top.x, y: top.y + H + 74, kids: [] });
  const all = [...nodes.values()];
  return {
    all, width: top.x + W, height: Math.max(...all.map((n) => n.y)) + H + 14,
    heads: Array.from({ length: root[0] - from + 1 }, (_, k) => ({ r: k + from, x: k * (W + GX) })),
  };
}

// Für den Fernseher: höchstens acht Spiele untereinander, sonst wird die Schrift
// zu klein. Größere Bäume zerfallen in Abschnitte, durch die geblättert wird.
export function sections(s) {
  const last = s.rounds - 1;
  const split = (from, r) => koRound(s, r).map((m) => ({ from, root: [r, m.pos] })).filter((part) => layout(s, part).all.length);
  const fits = (part) => layout(s, part).all.filter((n) => !n.kids.length && n.m.id !== 'p3').length <= 8;
  let from = 0;
  while (from < last && !split(from, last).every(fits) && koRound(s, from).every((m) => m.status === 'done')) from++;
  let r = last;
  while (r > from && !split(from, r).every(fits)) r--;
  return split(from, r);
}

const pipe = (from, to) => {
  const [x1, x2] = [from.x + W, to.x]; const y1 = from.y + H / 2; const mid = (x1 + x2) / 2;
  const y2 = Math.abs(to.y - from.y) < 1 ? y1 : to.y + H * (from.m.id === to.m.srcA ? 0.27 : 0.73);
  if (Math.abs(y1 - y2) < 1) return `M${x1} ${y1}H${x2}`;
  const r = Math.min(12, Math.abs(y2 - y1) / 2); const d = y2 > y1 ? r : -r;
  return `M${x1} ${y1}H${mid - r}Q${mid} ${y1} ${mid} ${y1 + d}V${y2 - d}Q${mid} ${y2} ${mid + r} ${y2}H${x2}`;
};

function Side({ s, m, side, mine }) {
  const id = m[side]; const done = m.status === 'done';
  const score = done ? (m.wo ? (m.winner === id ? 'w.o.' : '') : m.winner === id ? m.left : 0) : isBusy(m) && m.status !== 'called' ? cupsLeft(s, m, side) : '';
  return html`<div class=${`side ${done && m.winner === id ? 'won' : ''} ${done && m.winner !== id ? 'lost' : ''} ${id && id === mine ? 'mine' : ''}`}>
    <span>${id ? teamName(s, id) : html`<i class="sr">offen</i>`}</span><b>${score}</b></div>`;
}

export function MatchBox({ s, node, mine, onPick, forecast }) {
  const { m, x, y } = node; const busy = isBusy(m);
  const at = m.status === 'ready' && forecast?.starts[m.id];
  const tag = busy ? `Tisch ${m.table}` : at ? clock(at) : '';
  return html`<button class=${`match ${m.status} ${busy ? 'busy' : ''} ${mine && (m.a === mine || m.b === mine) ? 'has-mine' : ''}`} style=${{ left: `${x}px`, top: `${y}px`, width: `${W}px`, height: `${H}px` }} onClick=${() => onPick?.(m.id)} data-match=${m.id}>
    ${m.id === 'p3' && html`<em class="p3">Platz 3</em>`}${tag && html`<em class="tag">${tag}</em>`}
    <${Side} s=${s} m=${m} side="a" mine=${mine}/><${Side} s=${s} m=${m} side="b" mine=${mine}/></button>`;
}

export function Bracket({ s, mine, onPick, forecast, fit = false, part }) {
  const box = useRef(); const [scale, setScale] = useState(1);
  const L = layout(s, part);
  useEffect(() => {
    if (!fit) return undefined;
    const measure = () => { const r = box.current.getBoundingClientRect(); setScale(Math.min(1.9, r.width / L.width, r.height / L.height)); };
    const ob = new ResizeObserver(measure); ob.observe(box.current); measure();
    return () => ob.disconnect();
  }, [fit, L.width, L.height]);

  // Auf dem Handy dorthin rollen, wo gerade gespielt wird: erst mein Spiel, sonst die laufende Runde.
  const open = Object.values(s.matches).filter((m) => m.stage !== 'g' && !m.bye && m.status !== 'done').sort((a, b) => a.round - b.round);
  const focus = (mine && open.find((m) => m.a === mine || m.b === mine)) || open.find(isBusy) || open[0] || s.matches[`k${s.rounds - 1}-0`];
  useEffect(() => {
    if (fit || !box.current) return;
    const n = L.all.find((x) => x.m.id === focus.id); if (!n) return;
    const el = box.current;
    el.scrollTo({ left: n.x - Math.max(16, (el.clientWidth - W) / 2), top: n.y - el.clientHeight / 2 + H, behavior: 'smooth' });
  }, [focus.id, fit]);

  return html`<div class=${`bracket ${fit ? 'fit' : ''}`}>
    <div class="bracket-view" ref=${box} tabindex="0" role="region" aria-label="Turnierbaum">
      <div class="bracket-size" style=${{ width: `${L.width * scale}px`, height: `${L.height * scale}px` }}>
        <div class="bracket-canvas" style=${{ width: `${L.width}px`, height: `${L.height}px`, transform: `scale(${scale})` }}>
          ${L.heads.map((h) => html`<h3 class="round-head" style=${{ left: `${h.x}px`, width: `${W}px` }}>${roundName(s.rounds, h.r)}</h3>`)}
          <svg width=${L.width} height=${L.height} aria-hidden="true">
            ${L.all.flatMap((n) => n.kids.map((k) => html`<path class="pipe" d=${pipe(k, n)}/>`))}
            ${L.all.flatMap((n) => n.kids.filter((k) => k.m.status === 'done').map((k) => html`<path key=${`${k.m.id}${k.m.winner}`} class="pipe full" pathLength="1" d=${pipe(k, n)}/>`))}
          </svg>
          ${L.all.map((n) => html`<${MatchBox} key=${n.m.id} s=${s} node=${n} mine=${mine} onPick=${onPick} forecast=${forecast}/>`)}
        </div>
      </div>
    </div></div>`;
}
