// Turnierlogik. Reine Funktionen auf einem JSON-Zustand: kein DOM, kein Netz.
// Der Host hält die einzige gültige Kopie, alle anderen Geräte lesen nur.

export const LIMITS = { teams: 64, teamName: 26, memberName: 18, tables: 12, size: 8, feed: 60 };

export const RULES = [
  { id: 'elbow', label: 'Ellbogen-Regel', text: 'Der Ellbogen bleibt beim Wurf hinter der Tischkante.' },
  { id: 'bounce', label: 'Bounce zählt doppelt', text: 'Springt der Ball vorher auf, kommen zwei Becher weg. Bounces dürfen weggeschlagen werden.' },
  { id: 'back', label: 'Balls back', text: 'Treffen alle im Team, gibt es die Bälle zurück.' },
  { id: 'rerack', label: 'Re-Rack', text: 'Jedes Team darf die gegnerischen Becher einmal pro Spiel neu stellen lassen.' },
  { id: 'redemption', label: 'Nachwurf', text: 'Nach dem letzten Becher darf das andere Team nachwerfen, bis jemand verfehlt.' },
  { id: 'blow', label: 'Kein Pusten', text: 'Den kreisenden Ball aus dem Becher pusten oder fischen ist verboten.' },
];

export class RuleError extends Error {}
const fail = (msg) => { throw new RuleError(msg); };

export const clean = (value, max) =>
  String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, max).trim();

const clampInt = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

export const shuffle = (list, rng = Math.random) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// ---------------------------------------------------------------- Anlegen

export function cleanConfig(cfg = {}) {
  return {
    mode: cfg.mode === 'groups' ? 'groups' : 'ko',
    tables: clampInt(cfg.tables, 1, LIMITS.tables, 2),
    cups: Number(cfg.cups) === 6 ? 6 : 10,
    size: clampInt(cfg.size, 1, LIMITS.size, 2),
    third: cfg.third !== false,
    selfReport: cfg.selfReport !== false,
    rules: RULES.map((r) => r.id).filter((id) => (cfg.rules ?? []).includes(id)),
    note: clean(cfg.note, 240),
  };
}

export function newTournament({ code, name, cfg }, now) {
  return {
    v: 1, code, name: clean(name, 40) || 'Bier-Pong-Turnier', createdAt: now,
    phase: 'lobby', locked: false, paused: false, startedAt: 0, endedAt: 0,
    cfg: cleanConfig(cfg), autoStart: 0,
    teams: {}, order: [], solo: [], groups: [], matches: {}, rounds: 0,
    seq: 0, feed: [], champion: null,
  };
}

const nextId = (s, prefix) => `${prefix}${(s.seq += 1).toString(36)}`;

export function say(s, now, entry) {
  s.feed.push({ id: nextId(s, 'f'), at: now, to: null, kind: 'info', push: false, ...entry });
  if (s.feed.length > LIMITS.feed) s.feed.splice(0, s.feed.length - LIMITS.feed);
}

// ---------------------------------------------------------------- Teams

export const teamOf = (s, memberId) =>
  (memberId && s.order.find((id) => s.teams[id].members.some((m) => m.id === memberId))) || null;
export const teamName = (s, id) => (id && s.teams[id] ? s.teams[id].name : '');
const inLobby = (s) => s.phase === 'lobby' || fail('Das Turnier läuft schon.');

function freeName(s, name, exceptId) {
  const n = clean(name, LIMITS.teamName) || fail('Euer Team braucht einen Namen.');
  const same = s.order.some((id) => id !== exceptId && s.teams[id].name.toLowerCase() === n.toLowerCase());
  return same ? fail(`„${n}“ gibt es schon. Nehmt einen anderen Namen.`) : n;
}

const cleanMember = (m) => ({ id: String(m.id).slice(0, 40), name: clean(m.name, LIMITS.memberName) || fail('Wie heißt du?') });

function detach(s, memberId) {
  s.solo = s.solo.filter((p) => p.id !== memberId);
  const id = teamOf(s, memberId);
  if (!id) return;
  const t = s.teams[id];
  t.members = t.members.filter((m) => m.id !== memberId);
  if (!t.members.length && !t.manual) dropTeam(s, id);
}

function dropTeam(s, id) {
  delete s.teams[id];
  s.order = s.order.filter((x) => x !== id);
}

export function addTeam(s, { name, members = [], manual = false }) {
  inLobby(s);
  if (s.locked && !manual) fail('Die Anmeldung ist geschlossen. Frag den Host.');
  if (s.order.length >= LIMITS.teams) fail(`Mehr als ${LIMITS.teams} Teams gehen nicht.`);
  const list = members.map(cleanMember).slice(0, s.cfg.size);
  const n = freeName(s, name);
  list.forEach((m) => detach(s, m.id));
  const id = nextId(s, 't');
  s.teams[id] = { id, name: n, members: list, manual, out: false };
  s.order.push(id);
  return id;
}

export function joinTeam(s, teamId, member) {
  inLobby(s);
  if (s.locked) fail('Die Anmeldung ist geschlossen. Frag den Host.');
  const t = s.teams[teamId] ?? fail('Dieses Team gibt es nicht mehr.');
  const m = cleanMember(member);
  if (t.members.some((x) => x.id === m.id)) return;
  if (t.members.length >= s.cfg.size) fail(`„${t.name}“ ist schon voll.`);
  detach(s, m.id);
  t.members.push(m);
}

export function joinSolo(s, member) {
  inLobby(s);
  if (s.locked) fail('Die Anmeldung ist geschlossen. Frag den Host.');
  const m = cleanMember(member);
  detach(s, m.id);
  s.solo.push(m);
}

export function leave(s, memberId) { inLobby(s); detach(s, memberId); }

export function renameTeam(s, teamId, name) {
  const t = s.teams[teamId] ?? fail('Dieses Team gibt es nicht mehr.');
  t.name = freeName(s, name, teamId);
}

export function removeTeam(s, teamId) { inLobby(s); if (s.teams[teamId]) dropTeam(s, teamId); }

export function kick(s, teamId, memberId) {
  inLobby(s);
  if (s.teams[teamId]?.members.some((m) => m.id === memberId)) detach(s, memberId);
}

// Verteilt alle, die ohne Team da sind: erst werden kleine Teams aufgefüllt,
// dann entstehen neue, möglichst gleich große Teams.
export function drawSolo(s, names, rng = Math.random) {
  inLobby(s);
  let pool = shuffle(s.solo, rng);
  s.solo = [];
  const target = Math.min(2, s.cfg.size);
  for (const id of s.order) {
    const t = s.teams[id];
    while (pool.length && t.members.length > 0 && t.members.length < target) t.members.push(pool.pop());
  }
  const spare = [...names];
  while (pool.length) {
    const room = s.order.length < LIMITS.teams;
    if ((pool.length < target || !room) && s.order.length) {
      const open = s.order.map((id) => s.teams[id]).filter((t) => t.members.length && t.members.length < s.cfg.size)
        .sort((a, b) => a.members.length - b.members.length)[0];
      if (open) { open.members.push(pool.pop()); continue; }
    }
    if (!room) { s.solo = pool; break; }
    const id = nextId(s, 't');
    const taken = new Set(s.order.map((x) => s.teams[x].name.toLowerCase()));
    const name = spare.find((n) => !taken.has(n.toLowerCase())) ?? `Team ${s.order.length + 1}`;
    s.teams[id] = { id, name, members: pool.splice(0, target), manual: false, out: false };
    s.order.push(id);
  }
}

// ---------------------------------------------------------------- Spielplan

export function seedOrder(size) {
  let o = [1];
  while (o.length < size) {
    const n = o.length * 2 + 1;
    o = o.flatMap((x, i) => (i % 2 ? [n - x, x] : [x, n - x]));
  }
  return o;
}

export const groupCount = (teams) => Math.max(2, Math.round(teams / 4));
export const minTeams = (cfg) => (cfg.mode === 'groups' ? 6 : 2);

const blank = (id, stage, round, pos, extra) => ({
  id, stage, round, pos, a: null, b: null, srcA: null, srcB: null, status: 'wait', table: 0, first: 'a',
  xa: 0, xb: 0, ba: 0, bb: 0, heads: false, over: 0, nudged: false, calledAt: 0, startedAt: 0, endedAt: 0, winner: null, left: 0,
  report: null, disputed: false, wo: false, bye: false, ...extra,
});

export function start(s, now, rng = Math.random, names = []) {
  inLobby(s);
  if (s.solo.length) drawSolo(s, names, rng);
  const n = s.order.length;
  if (n < minTeams(s.cfg)) fail(s.cfg.mode === 'groups' ? 'Für Gruppen braucht ihr mindestens 6 Teams.' : 'Ihr braucht mindestens 2 Teams.');
  const seeds = shuffle(s.order, rng);
  Object.assign(s, { startedAt: now, autoStart: 0 });
  if (s.cfg.mode === 'groups') buildGroups(s, seeds, rng);
  else buildKO(s, seeds, now, rng);
  say(s, now, { kind: 'start', title: 'Es geht los!', text: `${s.name} startet mit ${n} Teams.`, push: true });
}

export const canRedraw = (s) => s.phase !== 'lobby' && s.phase !== 'done' &&
  Object.values(s.matches).every((m) => m.bye || ['wait', 'ready', 'called'].includes(m.status)) && !(s.groups.length && s.phase === 'ko');

export function redraw(s, now, rng = Math.random) {
  if (!canRedraw(s)) fail('Es läuft schon ein Spiel. Neu auslosen geht jetzt nicht mehr.');
  backToLobby(s);
  start(s, now, rng);
}

export function backToLobby(s) {
  if (!canRedraw(s)) fail('Es läuft schon ein Spiel. Zurück in die Anmeldung geht nicht mehr.');
  Object.assign(s, { phase: 'lobby', matches: {}, groups: [], rounds: 0, startedAt: 0, champion: null });
}

function buildGroups(s, seeds, rng) {
  const g = groupCount(seeds.length);
  s.phase = 'groups';
  s.groups = Array.from({ length: g }, (_, i) => ({ name: String.fromCharCode(65 + i), teams: [] }));
  seeds.forEach((id, i) => s.groups[i % g].teams.push(id));
  s.groups.forEach((group, gi) => {
    const ring = [...group.teams];
    if (ring.length % 2) ring.push(null);
    let pos = 0;
    for (let r = 0; r < ring.length - 1; r++) {
      for (let i = 0; i < ring.length / 2; i++) {
        const [a, b] = [ring[i], ring[ring.length - 1 - i]];
        if (!a || !b) continue;
        const id = `g${gi}-${pos}`;
        s.matches[id] = blank(id, 'g', r, pos++, { a, b, group: gi, status: 'ready', first: rng() < 0.5 ? 'a' : 'b' });
      }
      ring.splice(1, 0, ring.pop());
    }
  });
}

function buildKO(s, seeds, now, rng) {
  const size = 2 ** Math.ceil(Math.log2(seeds.length));
  const order = seedOrder(size);
  s.phase = 'ko';
  s.rounds = Math.log2(size);
  for (let r = 0; r < s.rounds; r++) {
    for (let i = 0; i < size / 2 ** (r + 1); i++) {
      const id = `k${r}-${i}`;
      const src = r ? { srcA: `k${r - 1}-${2 * i}`, srcB: `k${r - 1}-${2 * i + 1}` }
        : { a: seeds[order[2 * i] - 1] ?? null, b: seeds[order[2 * i + 1] - 1] ?? null };
      s.matches[id] = blank(id, 'ko', r, i, { ...src, first: rng() < 0.5 ? 'a' : 'b' });
    }
  }
  if (s.cfg.third && seeds.length >= 4) {
    s.matches.p3 = blank('p3', 'p3', s.rounds - 1, 1,
      { srcA: `k${s.rounds - 2}-0`, srcB: `k${s.rounds - 2}-1`, first: rng() < 0.5 ? 'a' : 'b' });
  }
  for (const m of koRound(s, 0)) {
    if (m.a && m.b) settle(s, m, now);
    else Object.assign(m, { status: 'done', bye: true, winner: m.a ?? m.b }), advance(s, m, now);
  }
}

export const koRound = (s, r) => Object.values(s.matches).filter((m) => m.stage === 'ko' && m.round === r).sort((x, y) => x.pos - y.pos);
export const isFinal = (s, m) => m.stage === 'ko' && m.round === s.rounds - 1;
export const loserOf = (m) => (m.winner ? (m.winner === m.a ? m.b : m.a) : null);
export const isBusy = (m) => m.status === 'called' || m.status === 'live' || m.status === 'report';

export function roundName(rounds, r) {
  const left = rounds - r;
  return ['', 'Finale', 'Halbfinale', 'Viertelfinale', 'Achtelfinale'][left] ?? `Runde der letzten ${2 ** left}`;
}
export function matchName(s, m) {
  if (m.stage === 'g') return `Gruppe ${s.groups[m.group].name}`;
  return m.stage === 'p3' ? 'Spiel um Platz 3' : roundName(s.rounds, m.round);
}

// Beide Teams stehen fest: spielbereit machen oder kampflos werten.
function settle(s, m, now) {
  if (!m.a || !m.b || m.status !== 'wait') return;
  const [outA, outB] = [s.teams[m.a].out, s.teams[m.b].out];
  m.status = 'ready';
  if (outA || outB) finish(s, m, outA ? m.b : m.a, woCups(s), now, true);
}
const woCups = (s) => Math.ceil(s.cfg.cups / 3);

function advance(s, m, now) {
  for (const n of Object.values(s.matches)) {
    for (const [src, slot] of [['srcA', 'a'], ['srcB', 'b']]) {
      if (n[src] === m.id) { n[slot] = n.stage === 'p3' ? loserOf(m) : m.winner; settle(s, n, now); }
    }
  }
}

function finish(s, m, winner, left, now, wo = false) {
  Object.assign(m, { status: 'done', winner, left, wo, endedAt: now, report: null, disputed: false });
  if (!m.startedAt) m.startedAt = m.calledAt || now;
  const loser = loserOf(m);
  const cups = left === 1 ? 'mit dem letzten Becher' : `mit ${left} Bechern Rest`;
  const what = matchName(s, m);
  if (isFinal(s, m)) {
    s.phase = 'done'; s.champion = winner; s.endedAt = now;
    say(s, now, { kind: 'champion', title: `${teamName(s, winner)} gewinnt das Turnier!`, text: `Finale gegen ${teamName(s, loser)} ${wo ? 'kampflos' : cups} gewonnen.`, push: true });
  } else {
    say(s, now, { kind: 'result', title: `${what}: ${teamName(s, winner)} gewinnt`, text: `Gegen ${teamName(s, loser)} ${wo ? 'kampflos' : cups}.` });
  }
  if (m.stage === 'g') maybeEndGroups(s, now); else advance(s, m, now);
}

// ---------------------------------------------------------------- Gruppen

export function standings(s, gi) {
  const rows = new Map(s.groups[gi].teams.map((id, seed) => [id, { id, seed, played: 0, wins: 0, diff: 0, hits: 0 }]));
  const games = Object.values(s.matches).filter((m) => m.stage === 'g' && m.group === gi && m.status === 'done');
  for (const m of games) {
    const [w, l] = [rows.get(m.winner), rows.get(loserOf(m))];
    w.played++; l.played++; w.wins++;
    w.diff += m.left; l.diff -= m.left;
    w.hits += s.cfg.cups; l.hits += s.cfg.cups - m.left;
  }
  const duel = (x, y) => games.find((m) => (m.a === x.id && m.b === y.id) || (m.a === y.id && m.b === x.id))?.winner;
  return [...rows.values()].sort((x, y) => s.teams[x.id].out - s.teams[y.id].out || y.wins - x.wins || y.diff - x.diff
    || y.hits - x.hits || (duel(x, y) === y.id) - (duel(x, y) === x.id) || x.seed - y.seed);
}

function maybeEndGroups(s, now, rng = Math.random) {
  if (s.phase !== 'groups' || Object.values(s.matches).some((m) => m.status !== 'done')) return;
  const tables = s.groups.map((_, i) => standings(s, i));
  const rank = (place) => tables.map((t, gi) => ({ ...t[place], gi, rate: t[place].wins / Math.max(1, t[place].played), avg: t[place].diff / Math.max(1, t[place].played) }))
    .sort((x, y) => y.rate - x.rate || y.avg - x.avg || x.gi - y.gi);
  const [first, second] = [rank(0), rank(1)];
  const size = 2 ** Math.ceil(Math.log2(first.length * 2));
  const order = seedOrder(size);
  const total = first.length * 2;
  const foe = (seed) => { const i = order.indexOf(seed); return order[i % 2 ? i - 1 : i + 1]; };
  // Gruppenzweite so verteilen, dass in der ersten Runde niemand auf die eigene Gruppe trifft.
  const place = (i, rest, done) => {
    if (i === second.length) return done;
    const opp = foe(first.length + i + 1);
    const against = opp <= first.length ? first[opp - 1].gi : opp <= total && opp < first.length + i + 1 ? done[opp - first.length - 1].gi : -1;
    for (const c of rest) {
      if (c.gi === against) continue;
      const hit = place(i + 1, rest.filter((x) => x !== c), [...done, c]);
      if (hit) return hit;
    }
    return null;
  };
  const seeds = [...first, ...(place(0, second, []) ?? second)].map((x) => x.id);
  buildKO(s, seeds, now, rng);
  say(s, now, { kind: 'start', title: 'Die K.-o.-Runde steht!', text: `${seeds.length} Teams sind weiter. Schaut in den Turnierbaum.`, push: true });
}

// ---------------------------------------------------------------- Ablauf

const lastGame = (s, team) => Object.values(s.matches).reduce((t, m) => (m.status === 'done' && !m.bye && (m.a === team || m.b === team) ? Math.max(t, m.endedAt) : t), 0);
const played = (s, team) => Object.values(s.matches).filter((m) => m.status === 'done' && (m.a === team || m.b === team)).length;

// Reihenfolge der offenen Spiele: frühere Runde zuerst, dann wer am wenigsten
// gespielt und am längsten Pause hatte.
export function queue(s) {
  const busy = new Set(Object.values(s.matches).filter(isBusy).flatMap((m) => [m.a, m.b]));
  const holdFinal = s.matches.p3 && s.matches.p3.status !== 'done';
  return Object.values(s.matches)
    .filter((m) => m.status === 'ready' && !(holdFinal && isFinal(s, m)))
    .map((m) => ({
      m, blocked: busy.has(m.a) || busy.has(m.b), round: m.stage === 'g' ? 0 : m.round,
      games: m.stage === 'g' ? Math.max(played(s, m.a), played(s, m.b)) : 0,
      rest: Math.max(lastGame(s, m.a), lastGame(s, m.b)),
    }))
    .sort((x, y) => x.blocked - y.blocked || x.round - y.round || x.games - y.games || x.rest - y.rest || x.m.round - y.m.round || x.m.pos - y.m.pos)
    .map((x) => ({ match: x.m, blocked: x.blocked }));
}

export const freeTables = (s) => {
  const used = new Set(Object.values(s.matches).filter(isBusy).map((m) => m.table));
  return Array.from({ length: s.cfg.tables }, (_, i) => i + 1).filter((t) => !used.has(t));
};

export function call(s, m, table, now) {
  Object.assign(m, { status: 'called', table, calledAt: now, heads: true });
  const first = teamName(s, m[m.first]);
  for (const [me, foe] of [[m.a, m.b], [m.b, m.a]]) {
    say(s, now, { kind: 'call', to: [me], match: m.id, title: `Tisch ${table}: Ihr seid dran!`, text: `${matchName(s, m)} gegen ${teamName(s, foe)}. Erster Wurf: ${first}.`, push: true });
  }
}

// Fristen, nach denen das Turnier ohne Zutun weiterläuft.
export const KICKOFF_AFTER = 120000; // Aufruf → Spiel gilt als begonnen
export const REPORT_GRACE = 45000; // gemeldeter Sieg → zählt ohne Widerspruch
// Letzter Becher → Wertung. Zählt die Kamera, bleibt etwas mehr Zeit zum Eingreifen.
export const overGrace = (s, m) => (s.cfg.rules.includes('redemption') ? 60000 : m && cameraAt(s, m.table) ? 30000 : 12000);

// Läuft regelmäßig beim Host. Gibt true zurück, wenn sich etwas geändert hat.
export function tick(s, now, names = []) {
  if (s.phase === 'lobby') {
    if (!s.autoStart || now < s.autoStart) return false;
    const enough = s.order.length + Math.floor(s.solo.length / Math.min(2, s.cfg.size)) >= minTeams(s.cfg);
    if (!enough) { s.autoStart = 0; say(s, now, { to: [], kind: 'dispute', title: 'Noch zu wenige Teams', text: 'Der automatische Start ist ausgesetzt.' }); return true; }
    start(s, now, Math.random, names);
  }
  if (s.phase === 'done') return false;
  let changed = false;
  for (const [table, cam] of Object.entries(s.cams ?? {})) if (now - cam.at > CAMERA_GONE) { delete s.cams[table]; changed = true; }
  for (const m of Object.values(s.matches)) {
    if (m.status === 'called' && now - m.calledAt > KICKOFF_AFTER) { kickOff(s, m.id, now); changed = true; }
    if (m.status === 'report' && now - m.report.at > REPORT_GRACE) { finish(s, m, m.report.winner, m.report.left, now); changed = true; }
    if (m.status === 'live' && m.over && now - m.over > overGrace(s, m)) { closeGame(s, m.id, now); changed = true; }
    if (m.status === 'live' && !m.nudged && !m.over && now - m.calledAt > Math.max(gameLength(s) * 1.8, 15 * 60000)) {
      m.nudged = true; changed = true;
      say(s, now, { kind: 'confirm', to: [m.a, m.b], match: m.id, title: 'Seid ihr schon fertig?', text: `Tragt ein, wer an Tisch ${m.table} gewonnen hat. Dann geht es für alle weiter.`, push: true });
    }
  }
  if (s.paused) return changed;
  for (const table of freeTables(s)) {
    const next = queue(s).find((q) => !q.blocked && (q.match.notBefore ?? 0) <= now);
    if (!next) break;
    call(s, next.match, table, now);
    changed = true;
  }
  if (!freeTables(s).length) {
    for (const { match: m } of queue(s).filter((q) => !q.blocked).slice(0, Math.min(2, s.cfg.tables))) {
      if (m.heads) continue;
      m.heads = true; changed = true;
      say(s, now, { kind: 'soon', to: [m.a, m.b], match: m.id, title: 'Haltet euch bereit', text: `Ihr spielt am nächsten freien Tisch: ${teamName(s, m.a)} gegen ${teamName(s, m.b)}.`, push: true });
    }
  }
  return changed;
}

const active = (s, id) => {
  const m = s.matches[id] ?? fail('Dieses Spiel gibt es nicht mehr.');
  return isBusy(m) ? m : fail('Dieses Spiel läuft gerade nicht.');
};

export function kickOff(s, id, now) {
  const m = active(s, id);
  if (m.status === 'called') Object.assign(m, { status: 'live', startedAt: now });
}

export function callAgain(s, id, now) {
  const m = active(s, id);
  if (m.status !== 'called') fail('Das Spiel läuft schon.');
  say(s, now, { kind: 'call', to: [m.a, m.b], match: id, title: `Letzter Aufruf: Tisch ${m.table}`, text: 'Der Host wartet auf euch. Kommt jetzt an den Tisch.', push: true });
}

// Stellt ein aufgerufenes Spiel für drei Minuten zurück, damit das nächste drankommt.
export function postpone(s, id, now) {
  const m = active(s, id);
  if (m.status !== 'called') fail('Das Spiel läuft schon.');
  Object.assign(m, { status: 'ready', table: 0, calledAt: 0, heads: false, notBefore: now + 180000 });
}

const bits = (x) => { let n = 0; for (let v = x; v; v &= v - 1) n++; return n; };

// xa/xb: getroffene Becher als Bitmaske. ba/bb: Größe der Aufstellung, seit zuletzt umgestellt wurde.
const base = (s, m, side) => (side === 'a' ? m.ba : m.bb) || s.cfg.cups;
export const formation = (s, m, side) => ({ cups: base(s, m, side), gone: side === 'a' ? m.xa : m.xb });
export const cupsLeft = (s, m, side) => base(s, m, side) - bits(side === 'a' ? m.xa : m.xb);
// Hat jemand mitgezählt? Sonst wäre ein Zwischenstand von 10 : 10 irreführend.
export const counted = (m) => !!(m.xa || m.xb || m.ba || m.bb);

const counting = (s, id, now) => {
  const m = active(s, id);
  if (m.status === 'called') kickOff(s, id, now);
  if (m.status !== 'live') fail('Das Ergebnis ist schon gemeldet.');
  return m;
};
// Steht auf einer Seite kein Becher mehr, wertet tick() das Spiel nach kurzer Frist selbst.
const check = (s, m, now) => {
  const [ca, cb] = [cupsLeft(s, m, 'a'), cupsLeft(s, m, 'b')];
  m.over = (ca === 0) !== (cb === 0) ? m.over || now : 0;
};

export function setCup(s, id, side, index, gone, now) {
  const m = counting(s, id, now);
  if (!['a', 'b'].includes(side) || !Number.isInteger(index) || index < 0 || index >= base(s, m, side)) fail('Diesen Becher gibt es nicht.');
  m[`x${side}`] = gone ? m[`x${side}`] | (1 << index) : m[`x${side}`] & ~(1 << index);
  check(s, m, now);
}

// Die übrigen Becher rücken zu einer neuen Aufstellung zusammen. Die Zahl bleibt.
export function rerack(s, id, side, now) {
  const m = counting(s, id, now);
  if (!['a', 'b'].includes(side)) fail('Diese Seite gibt es nicht.');
  const left = cupsLeft(s, m, side);
  if (left) Object.assign(m, { [`b${side}`]: left, [`x${side}`]: 0 });
}

// Die Kamera kennt nur Anzahlen. Die Becher stehen danach in der passenden Aufstellung.
export function setCount(s, id, count, now) {
  const m = counting(s, id, now);
  for (const side of ['a', 'b']) {
    const n = clampInt(count[side], 0, s.cfg.cups, cupsLeft(s, m, side));
    if (n !== cupsLeft(s, m, side)) Object.assign(m, { [`b${side}`]: n || 1, [`x${side}`]: n ? 0 : 1 });
  }
  check(s, m, now);
}

// ---------------------------------------------------------------- Kamera am Tisch

export const CAMERA_GONE = 70000; // so lange ohne Lebenszeichen, dann gilt sie als aus
export const cameraAt = (s, table) => (s.cams ?? {})[table];
export function setCamera(s, table, cam) {
  s.cams ??= {};
  if (cam) s.cams[table] = { ...s.cams[table], ...cam }; else delete s.cams[table];
}
// Welches Team steht im Kamerabild links?
export const leftSide = (s, m) => (cameraAt(s, m.table)?.swap === m.id ? 'b' : 'a');

export function closeGame(s, id, now) {
  const m = active(s, id);
  if (!m.over) fail('Es stehen noch auf beiden Seiten Becher.');
  const winner = cupsLeft(s, m, 'a') === 0 ? m.b : m.a;
  finish(s, m, winner, cupsLeft(s, m, winner === m.a ? 'a' : 'b'), now);
}

// by: Team-ID oder 'host'. Gibt das Verliererteam selbst auf oder meldet der
// Host, zählt es sofort. Meldet das Siegerteam, darf das andere widersprechen.
export function report(s, id, { by, winner, left }, now) {
  const m = active(s, id);
  if (winner !== m.a && winner !== m.b) fail('Dieses Team spielt hier nicht mit.');
  const cups = clampInt(left, 1, s.cfg.cups, 1);
  if (by !== 'host') {
    if (!s.cfg.selfReport) fail('Bei diesem Turnier trägt der Host die Ergebnisse ein.');
    if (by !== m.a && by !== m.b) fail('Das ist nicht euer Spiel.');
    if (m.status === 'report' && m.report.by === by) return;
    if (m.status === 'report' && winner !== m.report.winner) return dispute(s, id, by, now);
    if (by === winner) {
      m.status = 'report';
      if (!m.startedAt) m.startedAt = m.calledAt;
      m.report = { by, winner, left: cups, at: now };
      const foe = winner === m.a ? m.b : m.a;
      say(s, now, { kind: 'confirm', to: [foe], match: id, title: 'Stimmt das Ergebnis?', text: `${teamName(s, winner)} meldet den Sieg mit ${cups} ${cups === 1 ? 'Becher' : 'Bechern'} Rest. Ohne Widerspruch zählt das gleich.`, push: true });
      return;
    }
  }
  finish(s, m, winner, cups, now);
}

export function dispute(s, id, by, now) {
  const m = active(s, id);
  if (m.status !== 'report' || by === m.report.by || (by !== m.a && by !== m.b)) fail('Hier gibt es nichts zu widersprechen.');
  Object.assign(m, { status: 'live', report: null, disputed: true, over: 0 });
  say(s, now, { kind: 'dispute', to: [], match: id, title: `Tisch ${m.table}: Ergebnis strittig`, text: `${teamName(s, m.a)} und ${teamName(s, m.b)} sind sich nicht einig. Bitte entscheiden.` });
}

export function walkover(s, id, winner, now) {
  const m = active(s, id);
  if (winner !== m.a && winner !== m.b) fail('Dieses Team spielt hier nicht mit.');
  finish(s, m, winner, woCups(s), now, true);
}

export function withdraw(s, teamId, now) {
  const t = s.teams[teamId];
  if (!t || t.out) return;
  if (s.phase === 'lobby') return dropTeam(s, teamId);
  if (s.phase === 'done') fail('Das Turnier ist schon vorbei.');
  t.out = true;
  say(s, now, { kind: 'info', title: `${t.name} steigt aus`, text: 'Offene Spiele werden kampflos gewertet.' });
  for (const m of Object.values(s.matches)) {
    if ((m.a === teamId || m.b === teamId) && m.a && m.b && m.status !== 'done' && m.status !== 'wait') {
      finish(s, m, m.a === teamId ? m.b : m.a, woCups(s), now, true);
    }
  }
}

const openAgain = { status: 'ready', table: 0, calledAt: 0, startedAt: 0, endedAt: 0, winner: null, left: 0, wo: false, heads: false, over: 0, nudged: false, report: null, disputed: false, xa: 0, xb: 0, ba: 0, bb: 0 };

export function canUndo(s, m) {
  if (m.status !== 'done' || m.bye) return false;
  if (s.teams[m.a]?.out || s.teams[m.b]?.out) return false;
  const untouched = (n) => ['wait', 'ready', 'called'].includes(n.status) || n.bye;
  if (m.stage === 'g') return s.phase === 'groups' || (s.phase === 'ko' && Object.values(s.matches).every((n) => n.stage === 'g' || untouched(n)));
  return Object.values(s.matches).filter((n) => n.srcA === m.id || n.srcB === m.id).every(untouched);
}

export function undo(s, id, now) {
  const m = s.matches[id] ?? fail('Dieses Spiel gibt es nicht mehr.');
  if (!canUndo(s, m)) fail('Das Folgespiel läuft schon. Dieses Ergebnis steht fest.');
  if (m.stage === 'g' && s.phase === 'ko') {
    for (const n of Object.values(s.matches)) if (n.stage !== 'g') delete s.matches[n.id];
    Object.assign(s, { phase: 'groups', rounds: 0 });
  }
  for (const n of Object.values(s.matches)) {
    for (const [src, slot] of [['srcA', 'a'], ['srcB', 'b']]) {
      if (n[src] === m.id) Object.assign(n, openAgain, { status: 'wait', [slot]: null });
    }
  }
  if (isFinal(s, m)) Object.assign(s, { phase: 'ko', champion: null, endedAt: 0 });
  Object.assign(m, openAgain);
  say(s, now, { kind: 'info', title: `${matchName(s, m)} wird neu gewertet`, text: `${teamName(s, m.a)} gegen ${teamName(s, m.b)}: Das Ergebnis wurde zurückgenommen.` });
}

// Wie lange dauert der Abend? Spielt ein Turnier mit n Teams auf dem Papier durch.
export function outlook(n, cfg) {
  const s = newTournament({ code: '', name: '', cfg }, 0);
  for (let i = 0; i < n; i++) addTeam(s, { name: `${i}`, manual: true });
  start(s, 0, () => 0.5);
  const g = s.groups.length;
  const games = Object.values(s.matches).filter((m) => !m.bye).length + (g ? 2 * g - 1 + (s.cfg.third ? 1 : 0) : 0);
  return { games, ms: forecast(s, 0).end };
}

export function setTables(s, n) { s.cfg.tables = clampInt(n, 1, LIMITS.tables, s.cfg.tables); }

export function announce(s, text, now) {
  const t = clean(text, 160) || fail('Schreib erst eine Nachricht.');
  say(s, now, { kind: 'host', title: 'Ansage vom Host', text: t, push: true });
}

// ---------------------------------------------------------------- Prognose

// Dauer von Aufruf bis Ergebnis: Median der bisherigen Spiele, am Anfang ein Erfahrungswert.
export function gameLength(s) {
  const base = s.cfg.cups === 6 ? 9 * 60000 : 14 * 60000;
  const d = Object.values(s.matches).filter((m) => m.status === 'done' && !m.bye && !m.wo && m.calledAt).map((m) => m.endedAt - m.calledAt).filter((x) => x > 60000).sort((x, y) => x - y);
  return d.length < 2 ? base : d[Math.floor(d.length / 2)];
}

export function forecast(s, now) {
  const len = gameLength(s);
  const starts = {}; const ends = {};
  const tables = Array.from({ length: s.cfg.tables }, () => now);
  const teamFree = {};
  const all = Object.values(s.matches);
  for (const m of all) {
    if (m.status === 'done') ends[m.id] = Math.min(now, m.endedAt || now);
    if (isBusy(m)) {
      starts[m.id] = m.calledAt;
      ends[m.id] = Math.max(now + 60000, m.calledAt + len);
      if (tables[m.table - 1] !== undefined) tables[m.table - 1] = ends[m.id];
      teamFree[m.a] = teamFree[m.b] = ends[m.id];
    }
  }
  const order = (m) => (m.stage === 'g' ? m.round * 100 + m.pos : 1e4 + m.round * 100 + (m.stage === 'p3' ? 0 : m.pos + 1));
  const open = all.filter((m) => m.status === 'ready' || m.status === 'wait').sort((x, y) => order(x) - order(y));
  while (open.length) {
    const t = tables.indexOf(Math.min(...tables));
    let best = -1; let at = Infinity;
    open.forEach((m, i) => {
      const deps = [m.srcA, m.srcB].filter(Boolean);
      if (isFinal(s, m) && s.matches.p3) deps.push('p3');
      if (deps.some((d) => ends[d] === undefined)) return;
      const ready = Math.max(tables[t], ...deps.map((d) => ends[d]), m.a ? teamFree[m.a] ?? 0 : 0, m.b ? teamFree[m.b] ?? 0 : 0);
      if (ready < at) { at = ready; best = i; }
    });
    if (best < 0) break;
    const [m] = open.splice(best, 1);
    starts[m.id] = at;
    ends[m.id] = tables[t] = at + len;
    if (m.a) teamFree[m.a] = ends[m.id];
    if (m.b) teamFree[m.b] = ends[m.id];
  }
  let end = Math.max(now, ...Object.values(ends));
  if (s.phase === 'groups') {
    for (let n = 2 ** Math.ceil(Math.log2(s.groups.length * 2)) / 2; n >= 1; n /= 2) end += Math.ceil(n / s.cfg.tables) * len;
    if (s.cfg.third) end += len;
  }
  return { starts, end, len };
}

export function teamStatus(s, teamId, fc) {
  const t = s.teams[teamId];
  if (!t) return { kind: 'none' };
  if (s.phase === 'lobby') return { kind: 'lobby' };
  if (s.champion === teamId) return { kind: 'champion' };
  if (t.out) return { kind: 'out', withdrawn: true };
  const mine = Object.values(s.matches).filter((m) => m.a === teamId || m.b === teamId);
  const now = mine.find(isBusy);
  if (now) return { kind: 'play', match: now };
  const open = mine.filter((m) => m.status === 'ready' || m.status === 'wait').sort((x, y) => (fc?.starts[x.id] ?? 0) - (fc?.starts[y.id] ?? 0));
  if (open.length) {
    const q = queue(s).findIndex((x) => x.match === open[0]);
    return { kind: 'wait', match: open[0], ahead: q, at: fc?.starts[open[0].id] };
  }
  if (s.phase === 'groups') return { kind: 'groupsDone' };
  return { kind: 'out', place: placeOf(s, teamId) };
}

export function placeOf(s, teamId) {
  if (s.champion === teamId) return 1;
  const fin = s.rounds && s.matches[`k${s.rounds - 1}-0`];
  if (fin?.status === 'done' && loserOf(fin) === teamId) return 2;
  if (s.matches.p3?.status === 'done') {
    if (s.matches.p3.winner === teamId) return 3;
    if (loserOf(s.matches.p3) === teamId) return 4;
  }
  const lost = Object.values(s.matches).find((m) => m.stage === 'ko' && m.status === 'done' && loserOf(m) === teamId);
  return lost ? 2 ** (s.rounds - lost.round - 1) + 1 : null;
}

// ---------------------------------------------------------------- Auszeichnungen

export function awards(s) {
  const games = Object.values(s.matches).filter((m) => m.status === 'done' && !m.bye && !m.wo);
  if (!games.length) return [];
  const out = [];
  const best = (f) => games.reduce((x, y) => (f(y) > f(x) ? y : x));
  const timed = games.filter((m) => m.startedAt && m.endedAt - m.startedAt > 30000);
  const mins = (m) => Math.max(1, Math.round((m.endedAt - m.startedAt) / 60000));
  const hits = {}; const n = {};
  for (const m of games) {
    hits[m.winner] = (hits[m.winner] ?? 0) + s.cfg.cups; n[m.winner] = (n[m.winner] ?? 0) + 1;
    const l = loserOf(m); hits[l] = (hits[l] ?? 0) + s.cfg.cups - m.left; n[l] = (n[l] ?? 0) + 1;
  }
  const sharp = Object.keys(hits).sort((x, y) => hits[y] / n[y] - hits[x] / n[x] || hits[y] - hits[x])[0];
  out.push({ title: 'Zielwasser', team: sharp, text: `${(hits[sharp] / n[sharp]).toFixed(1).replace('.', ',')} Treffer pro Spiel` });
  const rout = best((m) => m.left);
  out.push({ title: 'Kantersieg', team: rout.winner, text: `${rout.left} Becher Rest gegen ${teamName(s, loserOf(rout))}` });
  const tight = games.filter((m) => m.left === 1).sort((x, y) => (y.endedAt - y.startedAt) - (x.endedAt - x.startedAt))[0];
  if (tight) out.push({ title: 'Krimi des Abends', team: tight.winner, text: `Letzter Becher gegen ${teamName(s, loserOf(tight))}` });
  if (timed.length > 1) {
    const fast = timed.reduce((x, y) => (y.endedAt - y.startedAt < x.endedAt - x.startedAt ? y : x));
    out.push({ title: 'Schnellster Sieg', team: fast.winner, text: `${mins(fast)} Min. gegen ${teamName(s, loserOf(fast))}` });
  }
  return out;
}
