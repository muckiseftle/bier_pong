// Ein ganzer Turnierabend mit Host, fünf Handys und Fernseher.
// Ohne BROKERS laufen die Geräte über die öffentlichen Broker aus config.js,
// mit BROKERS=ws://localhost:9001 über einen lokalen (tests/mosquitto.conf).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { lab } from './helpers.mjs';

const L = await lab(); const done = (text) => console.log('ok  ', text);
try {
  const host = await L.device('host', { width: 1100 });
  const next = (p) => p.click('.wizard .btn.big');
  await host.click('text=Turnier leiten'); await next(host); await next(host);
  await host.click('.choice >> text="6"'); await next(host);
  const code = (await host.textContent('.code')).trim();
  await host.waitForSelector('.net.on'); done(`Host ist live (${code})`);

  const tv = await L.device('fernseher', { width: 1280, height: 720, phone: false, hash: `#/tv/${code}` });
  const guests = await Promise.all(Array.from({ length: 5 }, (_, i) => L.device(`gast${i}`, { hash: `#/t/${code}` })));
  await Promise.all(guests.map(async (p, i) => { await p.click('text=Neues Team gründen'); await p.fill('.big-input', `Team ${i}`); await next(p); await p.fill('.big-input', `Spieler ${i}`); await next(p); await p.waitForSelector('.joined'); }));
  await tv.waitForSelector('.tv-lobby li:nth-child(5)'); done('fünf Teams sind Schritt für Schritt beigetreten');
  const mate = await L.device('mitspieler'); await mate.click('text=Turnier beitreten'); await mate.fill('.code-input', code);
  await mate.click('text=Team beitreten'); await mate.click('.squad >> text=Team 2'); await mate.fill('.big-input', 'Kim'); await next(mate);
  await mate.waitForSelector('.my-team >> text=Kim'); await guests[2].waitForSelector('.my-team >> text=Kim'); done('Mitspieler kommt über den Code ins bestehende Team');

  // Beim Host läuft die Uhr schneller, sonst dauert der Test so lange wie der Abend.
  await host.evaluate(() => { const real = Date.now.bind(Date); let skew = 0; Date.now = () => real() + skew; setInterval(() => { skew += 9000; }, 1000); });
  await host.click('.start-bar .btn.big');
  await tv.waitForSelector('.bracket'); done('Turnierbaum steht auf dem Fernseher');

  // Je Tisch meldet ein Handy das Ergebnis. Am ersten Tisch zählt es stattdessen live mit.
  const end = Date.now() + 120000; let taps = 0;
  while (Date.now() < end && !(await host.$('.podium'))) {
    const tables = new Set();
    for (const p of guests) {
      const head = await p.$('.play h1'); const table = head && await head.textContent().catch(() => '');
      if (!table || tables.has(table)) continue;
      tables.add(table);
      taps += await p.evaluate(() => {
        if (document.querySelector('.decide')) return 0;
        const tap = (el) => { el?.dispatchEvent(new MouseEvent('click', { bubbles: true })); return el ? 1 : 0; };
        const by = (text) => [...document.querySelectorAll('.play button')].find((b) => b.textContent === text);
        const head = document.querySelector('.play h1'); if (!head) return 0; // wechselt gerade die Ansicht
        if (head.textContent !== 'Tisch 1') return tap(document.querySelector('.cups-pick button') ?? document.querySelector('.pick .btn') ?? by('Spiel ist aus'));
        if (!document.querySelector('.table')) return tap(by('Becher live mitzählen'));
        const cup = [...document.querySelectorAll('.table .tap')].slice(6).find((x) => x.getAttribute('aria-pressed') === 'false');
        return tap(cup);
      });
    }
    await host.waitForTimeout(150);
  }
  assert(await host.$('.podium'), 'Turnier ist nicht zu Ende gegangen'); done(`Turnier lief von selbst bis zum Podest (${taps} Tipps)`);
  await Promise.all([tv, ...guests].map((p) => p.waitForSelector('.podium')));
  assert.equal((await Promise.all(guests.map((p) => p.$('.status canvas')))).filter(Boolean).length, 1); done('genau ein Handy zeigt den Sieg');
  assert.deepEqual(L.problems, []); done('keine Fehler in der Konsole');
} catch (e) {
  console.error('FEHLER', e.message, L.problems); process.exitCode = 1;
  mkdirSync('test-results', { recursive: true });
  for (const c of L.browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `test-results/${p.name}.png` }).catch(() => {});
}
await L.close();
