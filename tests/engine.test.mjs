import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';

const rngFrom = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const make = (n, cfg = {}) => {
  const s = E.newTournament({ code: 'TEST', name: 'Test', cfg }, 1000);
  for (let i = 0; i < n; i++) E.addTeam(s, { name: `Team ${i + 1}`, members: [{ id: `m${i}`, name: `P${i}` }] });
  return s;
};
const busy = (s) => Object.values(s.matches).filter(E.isBusy);
const real = (s) => Object.values(s.matches).filter((m) => !m.bye);

// Spielt ein Turnier komplett durch und prüft unterwegs die Regeln.
function playOut(s, rng) {
  let now = 10000;
  E.start(s, now, rng);
  for (let guard = 0; s.phase !== 'done'; guard++) {
    assert.ok(guard < 2000, 'Turnier endet nicht');
    now += 60000;
    E.tick(s, now);
    const live = busy(s);
    assert.ok(live.length, `Stillstand in Phase ${s.phase}`);
    assert.ok(live.length <= s.cfg.tables);
    assert.equal(new Set(live.map((m) => m.table)).size, live.length, 'Tisch doppelt belegt');
    const teams = live.flatMap((m) => [m.a, m.b]);
    assert.equal(new Set(teams).size, teams.length, 'Team spielt an zwei Tischen');
    const m = live[Math.floor(rng() * live.length)];
    E.report(s, m.id, { by: 'host', winner: rng() < 0.5 ? m.a : m.b, left: 1 + Math.floor(rng() * s.cfg.cups) }, now);
    JSON.stringify(s);
  }
  return s;
}

test('Setzliste ist gültig', () => {
  assert.deepEqual(E.seedOrder(4), [1, 4, 3, 2]);
  for (const n of [2, 4, 8, 16, 32, 64]) {
    const o = E.seedOrder(n);
    assert.equal(new Set(o).size, n);
    for (let i = 0; i < n; i += 2) assert.equal(o[i] + o[i + 1], n + 1);
  }
});

test('K.-o. läuft für jede Teamzahl von 2 bis 64 durch', () => {
  for (let n = 2; n <= 64; n++) {
    const s = playOut(make(n, { mode: 'ko', tables: 1 + (n % 5), third: true }), rngFrom(n));
    assert.ok(s.teams[s.champion]);
    assert.equal(real(s).length, n - 1 + (n >= 4 ? 1 : 0));
    assert.ok(real(s).every((m) => m.a && m.b && m.a !== m.b));
    const places = s.order.map((t) => E.placeOf(s, t));
    assert.equal(places.filter((p) => p === 1).length, 1);
    assert.equal(places.filter((p) => p === 2).length, 1);
    assert.ok(places.every((p) => p >= 1 && p <= 64), `${n}: ${places}`);
  }
});

test('Gruppenphase läuft durch, erste K.-o.-Runde ohne Gruppenduell', () => {
  for (let n = 6; n <= 64; n++) {
    const s = playOut(make(n, { mode: 'groups', tables: 1 + (n % 6), cups: 6 }), rngFrom(n * 7));
    for (const g of s.groups) assert.ok(g.teams.length >= 3 && g.teams.length <= 5, `${n} Teams: Gruppe mit ${g.teams.length}`);
    const groupOf = (t) => s.groups.findIndex((g) => g.teams.includes(t));
    for (const m of E.koRound(s, 0)) if (m.a && m.b) assert.notEqual(groupOf(m.a), groupOf(m.b), `${n} Teams`);
    for (const [i, g] of s.groups.entries()) {
      const games = Object.values(s.matches).filter((m) => m.stage === 'g' && m.group === i);
      assert.equal(games.length, (g.teams.length * (g.teams.length - 1)) / 2);
    }
  }
});

test('Finale wartet auf das Spiel um Platz 3', () => {
  const s = make(4, { tables: 4 }); E.start(s, 1, rngFrom(1)); E.tick(s, 2);
  for (const m of busy(s)) E.report(s, m.id, { by: 'host', winner: m.a, left: 2 }, 3);
  E.tick(s, 4);
  assert.deepEqual(busy(s).map((m) => m.id), ['p3']);
});

test('Ergebnis: Verlierer bestätigt sofort, Sieger braucht Zustimmung', () => {
  const s = make(4, { tables: 1 }); E.start(s, 1, rngFrom(1)); E.tick(s, 2);
  const [m] = busy(s);
  E.report(s, m.id, { by: m.a, winner: m.a, left: 3 }, 5);
  assert.equal(m.status, 'report');
  E.dispute(s, m.id, m.b, 6);
  assert.equal(m.status, 'live'); assert.ok(m.disputed);
  E.report(s, m.id, { by: m.a, winner: m.a, left: 3 }, 7);
  E.report(s, m.id, { by: m.b, winner: m.b, left: 3 }, 8);
  assert.equal(m.status, 'live', 'Widersprüchliche Meldung ist strittig');
  E.report(s, m.id, { by: m.b, winner: m.a, left: 3 }, 9);
  assert.equal(m.status, 'done'); assert.equal(m.winner, m.a);
});

test('Unwidersprochene Meldung gilt nach der Frist', () => {
  const s = make(4, { tables: 1 }); E.start(s, 1, rngFrom(1)); E.tick(s, 2);
  const [m] = busy(s);
  E.report(s, m.id, { by: m.a, winner: m.a, left: 3 }, 1000);
  E.tick(s, 1000 + E.REPORT_GRACE); assert.equal(m.status, 'report');
  E.tick(s, 1001 + E.REPORT_GRACE); assert.equal(m.status, 'done');
});

test('Fremde Teams können nichts melden', () => {
  const s = make(4, { tables: 1 }); E.start(s, 1, rngFrom(1)); E.tick(s, 2);
  const [m] = busy(s); const other = s.order.find((t) => t !== m.a && t !== m.b);
  assert.throws(() => E.report(s, m.id, { by: other, winner: m.a, left: 1 }, 3), E.RuleError);
  assert.throws(() => E.report(s, m.id, { by: m.a, winner: other, left: 1 }, 3), E.RuleError);
  s.cfg.selfReport = false;
  assert.throws(() => E.report(s, m.id, { by: m.a, winner: m.a, left: 1 }, 3), E.RuleError);
});

test('Rückgängig stellt den Baum wieder her', () => {
  const s = make(4, { tables: 2 }); E.start(s, 1, rngFrom(1)); E.tick(s, 2);
  const [m1, m2] = busy(s);
  E.report(s, m1.id, { by: 'host', winner: m1.a, left: 2 }, 3);
  E.report(s, m2.id, { by: 'host', winner: m2.a, left: 2 }, 3);
  E.tick(s, 4); assert.equal(s.matches.p3.status, 'called');
  E.undo(s, m1.id, 5);
  assert.equal(m1.status, 'ready'); assert.equal(s.matches.p3.status, 'wait'); assert.equal(s.matches['k1-0'].a, null);
  E.tick(s, 6); E.report(s, m1.id, { by: 'host', winner: m1.b, left: 2 }, 7);
  assert.equal(s.matches['k1-0'].a, m1.b);
  E.tick(s, 8); E.kickOff(s, 'p3', 9);
  assert.throws(() => E.undo(s, m1.id, 9), E.RuleError);
  E.report(s, 'p3', { by: 'host', winner: s.matches.p3.a, left: 1 }, 10); E.tick(s, 11);
  E.report(s, 'k1-0', { by: 'host', winner: m1.b, left: 1 }, 12); assert.equal(s.phase, 'done');
  E.undo(s, 'k1-0', 13); assert.equal(s.phase, 'ko'); assert.equal(s.champion, null);
});

test('Rückgängig in der Gruppe nimmt den K.-o.-Baum zurück', () => {
  const s = make(6, { mode: 'groups', tables: 1, third: false }); const rng = rngFrom(3); let now = 1;
  E.start(s, now, rng); let last;
  while (s.phase === 'groups') { E.tick(s, ++now); [last] = busy(s); E.report(s, last.id, { by: 'host', winner: last.a, left: 2 }, now); }
  E.undo(s, last.id, ++now);
  assert.equal(s.phase, 'groups'); assert.ok(Object.values(s.matches).every((m) => m.stage === 'g'));
});

test('Ausstieg wertet kampflos, auch in künftigen Runden', () => {
  for (let n = 3; n <= 20; n++) for (const mode of n >= 6 ? ['ko', 'groups'] : ['ko']) {
    const s = make(n, { tables: 2, mode }); const rng = rngFrom(n + 50);
    const gone = s.order.slice(0, 2);
    const run = E.start; run(s, 1, rng); E.tick(s, 2);
    gone.forEach((t) => E.withdraw(s, t, 3));
    let now = 4;
    while (s.phase !== 'done') { E.tick(s, ++now); const [m] = busy(s); assert.ok(m, 'Stillstand'); assert.ok(!gone.includes(m.a) && !gone.includes(m.b)); E.report(s, m.id, { by: 'host', winner: m.a, left: 1 }, now); }
    assert.ok(!gone.includes(s.champion));
  }
});

test('Alle Teams steigen aus: Turnier endet trotzdem', () => {
  const s = make(5); E.start(s, 1, rngFrom(9)); E.tick(s, 2);
  for (const t of [...s.order]) if (s.phase !== 'done') E.withdraw(s, t, 3);
  assert.equal(s.phase, 'done');
});

test('Anmeldung: Namen, volle Teams, Teamwechsel, Sperre', () => {
  const s = make(2, { size: 2 }); const [a, b] = s.order;
  assert.throws(() => E.addTeam(s, { name: ' team 1 ', members: [] }), /gibt es schon/);
  E.joinTeam(s, a, { id: 'x', name: 'Xaver' });
  assert.throws(() => E.joinTeam(s, a, { id: 'y', name: 'Y' }), /voll/);
  E.joinTeam(s, b, { id: 'x', name: 'Xaver' });
  assert.equal(E.teamOf(s, 'x'), b); assert.equal(s.teams[a].members.length, 1);
  E.leave(s, 'm0'); assert.ok(!s.teams[a], 'Leeres Team verschwindet');
  assert.throws(() => E.joinTeam(s, b, { id: 'z', name: '   ' }), /heißt/);
  s.locked = true; assert.throws(() => E.addTeam(s, { name: 'Neu', members: [{ id: 'q', name: 'Q' }] }), /geschlossen/);
  assert.equal(E.clean('  a\u202e\n b  ', 10), 'a b');
});

test('Zulosen verteilt alle Einzelspieler', () => {
  for (let k = 0; k <= 9; k++) for (const size of [1, 2, 3]) {
    const s = make(1, { size }); for (let i = 0; i < k; i++) E.joinSolo(s, { id: `s${i}`, name: `S${i}` });
    E.drawSolo(s, ['Eins', 'Zwei', 'Drei', 'Vier', 'Fünf'], rngFrom(k));
    assert.equal(s.solo.length, 0);
    assert.equal(s.order.reduce((n, t) => n + s.teams[t].members.length, 0), k + 1);
    assert.ok(s.order.every((t) => s.teams[t].members.length <= size && s.teams[t].members.length > 0));
  }
});

test('Aufruf und Bereitmachen gehen an die richtigen Teams', () => {
  const s = make(8, { tables: 2 }); E.start(s, 1, rngFrom(4)); E.tick(s, 2);
  const calls = s.feed.filter((f) => f.kind === 'call');
  assert.equal(calls.length, 4); assert.ok(calls.every((f) => f.push && f.to.length === 1));
  assert.equal(s.feed.filter((f) => f.kind === 'soon').length, 2);
});

test('Becher zählen', () => {
  const s = make(2, { cups: 6 }); E.start(s, 1); E.tick(s, 2); const m = s.matches['k0-0'];
  E.setCup(s, m.id, 'a', 0, true, 3); E.setCup(s, m.id, 'a', 5, true, 3); E.setCup(s, m.id, 'a', 5, true, 3);
  assert.equal(E.cupsLeft(s, m, 'a'), 4); assert.equal(m.status, 'live');
  E.setCup(s, m.id, 'a', 5, false, 3); assert.equal(E.cupsLeft(s, m, 'a'), 5);
  assert.throws(() => E.setCup(s, m.id, 'a', 6, true, 3), E.RuleError);
});

test('Prognose: jedes offene Spiel hat eine Startzeit in gültiger Reihenfolge', () => {
  const s = make(13, { tables: 3 }); E.start(s, 1000, rngFrom(8)); E.tick(s, 2000);
  const fc = E.forecast(s, 3000);
  for (const m of real(s)) {
    assert.ok(fc.starts[m.id] !== undefined, m.id);
    for (const d of [m.srcA, m.srcB]) if (d && !s.matches[d].bye) assert.ok(fc.starts[m.id] >= fc.starts[d]);
  }
  assert.ok(fc.end > Math.max(...Object.values(fc.starts)));
});

test('Neu auslosen nur vor dem ersten Anpfiff', () => {
  const s = make(6); E.start(s, 1); E.tick(s, 2); E.redraw(s, 3); E.tick(s, 4);
  E.kickOff(s, busy(s)[0].id, 5); assert.throws(() => E.redraw(s, 6), E.RuleError);
});

test('Zustand bleibt klein genug für den Broker', () => {
  const s = playOut(make(64, { mode: 'groups', tables: 8 }), rngFrom(5));
  assert.ok(JSON.stringify(s).length < 128 * 1024, `${JSON.stringify(s).length} Bytes`);
  assert.ok(E.awards(s).length >= 2);
});

test('Ohne Zutun: Anpfiff, Wertung nach dem letzten Becher, nächstes Spiel', () => {
  const s = make(4, { tables: 1, cups: 6, third: false }); E.start(s, 0, rngFrom(2)); E.tick(s, 0);
  const [m] = busy(s);
  E.tick(s, E.KICKOFF_AFTER); assert.equal(m.status, 'called');
  E.tick(s, E.KICKOFF_AFTER + 1); assert.equal(m.status, 'live');
  E.setCup(s, m.id, 'b', 0, true, 2e5);
  for (let i = 0; i < 6; i++) E.setCup(s, m.id, 'a', i, true, 3e5);
  assert.equal(m.over, 3e5);
  E.setCup(s, m.id, 'a', 5, false, 3e5 + 1); assert.equal(m.over, 0, 'Nachwurf nimmt die Wertung zurück');
  E.tick(s, 4e5); assert.equal(m.status, 'live');
  E.setCup(s, m.id, 'a', 5, true, 4e5); E.tick(s, 4e5 + 12001);
  assert.equal(m.status, 'done'); assert.equal(m.winner, m.b); assert.equal(m.left, 5);
  assert.equal(busy(s).length, 1, 'Das nächste Spiel ist sofort aufgerufen');
});

test('Mit Nachwurf-Regel bleibt mehr Zeit bis zur Wertung', () => {
  const s = make(2, { cups: 6, rules: ['redemption'] }); E.start(s, 0); E.tick(s, 0); const m = s.matches['k0-0'];
  for (let i = 0; i < 6; i++) E.setCup(s, m.id, 'a', i, true, 1000);
  E.tick(s, 30000); assert.equal(m.status, 'live'); E.tick(s, 61001); assert.equal(m.status, 'done'); assert.equal(s.phase, 'done');
});

test('Vergessene Spiele werden genau einmal angestupst', () => {
  const s = make(2); E.start(s, 0); E.tick(s, 0);
  for (let t = 0; t < 60; t++) E.tick(s, t * 60000);
  assert.equal(s.feed.filter((f) => f.kind === 'confirm').length, 1);
});

test('Automatischer Start lost Einzelspieler zu', () => {
  const s = make(1); for (let i = 0; i < 4; i++) E.joinSolo(s, { id: `s${i}`, name: `S${i}` });
  s.autoStart = 5000; assert.equal(E.tick(s, 4999), false); assert.ok(E.tick(s, 5000, ['Alpha', 'Beta']));
  assert.equal(s.phase, 'ko'); assert.equal(s.solo.length, 0); assert.equal(busy(s).length, 1);
  const few = make(1); few.autoStart = 1; E.tick(few, 2); assert.equal(few.phase, 'lobby'); assert.equal(few.autoStart, 0);
});

test('Vorschau rechnet Spiele und Dauer', () => {
  assert.equal(E.outlook(8, { tables: 2, third: true }).games, 8);
  assert.equal(E.outlook(8, { mode: 'groups', tables: 2, third: true }).games, 12 + 4);
  assert.ok(E.outlook(8, { tables: 1 }).ms > E.outlook(8, { tables: 4 }).ms);
});

test('Fernseher: jedes offene Spiel kommt in einem Abschnitt vor, nie mehr als acht untereinander', async () => {
  globalThis.window = { addEventListener() {} }; globalThis.document = { addEventListener() {} };
  globalThis.self = globalThis;
  const { sections, layout } = await import('../js/bracket.js');
  for (const n of [2, 3, 5, 9, 16, 17, 24, 33, 47, 64]) {
    const s = make(n, { tables: 4 }); const rng = rngFrom(n); let now = 1; E.start(s, now, rng);
    while (s.phase !== 'done') {
      E.tick(s, ++now);
      const parts = sections(s); const shown = new Set();
      for (const p of parts) {
        const { all } = layout(s, p); all.forEach((x) => shown.add(x.m.id));
        assert.ok(all.filter((x) => !x.kids.length && x.m.id !== 'p3').length <= 8, `${n} Teams`);
      }
      for (const m of busy(s)) assert.ok(shown.has(m.id), `${n} Teams: ${m.id} fehlt`);
      E.report(s, busy(s)[0].id, { by: 'host', winner: busy(s)[0].a, left: 1 }, now);
    }
  }
});

test('Umstellen: Die Zahl bleibt, die Aufstellung schrumpft', () => {
  const s = make(2, { cups: 10 }); E.start(s, 1); E.tick(s, 2); const m = s.matches['k0-0'];
  assert.equal(E.counted(m), false);
  for (const i of [0, 3, 7, 9]) E.setCup(s, m.id, 'b', i, true, 3);
  E.rerack(s, m.id, 'b', 4);
  assert.deepEqual(E.formation(s, m, 'b'), { cups: 6, gone: 0 }); assert.equal(E.cupsLeft(s, m, 'b'), 6); assert.equal(E.cupsLeft(s, m, 'a'), 10);
  E.setCup(s, m.id, 'b', 5, true, 5); assert.equal(E.cupsLeft(s, m, 'b'), 5);
  assert.throws(() => E.setCup(s, m.id, 'b', 6, true, 5), E.RuleError);
  for (let i = 0; i < 5; i++) E.setCup(s, m.id, 'b', i, true, 6);
  assert.ok(m.over); assert.equal(E.counted(m), true);
});

test('Kamera: zählt bis zum letzten Becher und lässt sich korrigieren', () => {
  const s = make(2, { cups: 10 }); E.start(s, 1); E.tick(s, 2); const m = s.matches['k0-0'];
  E.setCamera(s, m.table, { id: 'kamera', at: 1000 });
  E.setCount(s, m.id, { a: 7, b: 4 }, 1000); assert.equal(m.status, 'live'); assert.equal(E.cupsLeft(s, m, 'a'), 7); assert.equal(E.cupsLeft(s, m, 'b'), 4);
  E.setCount(s, m.id, { a: 7, b: 0 }, 2000); assert.equal(E.cupsLeft(s, m, 'b'), 0); assert.equal(m.over, 2000);
  E.setCount(s, m.id, { a: 7, b: 1 }, 2500); assert.equal(m.over, 0);
  E.setCount(s, m.id, { a: 7, b: 0 }, 3000);
  E.tick(s, 3000 + 20000); assert.equal(m.status, 'live', 'mit Kamera bleibt Zeit zum Eingreifen');
  E.tick(s, 3000 + 31000); assert.equal(m.status, 'done'); assert.equal(m.winner, m.a); assert.equal(m.left, 7);
});

test('Kamera ohne Lebenszeichen wird abgemeldet', () => {
  const s = make(4, { tables: 2 }); E.start(s, 1); E.setCamera(s, 1, { id: 'x', at: 1000 });
  E.tick(s, 2000); assert.ok(E.cameraAt(s, 1)); E.tick(s, 1000 + E.CAMERA_GONE + 1); assert.equal(E.cameraAt(s, 1), undefined);
});
