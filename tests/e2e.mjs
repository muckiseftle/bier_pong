// Ein ganzer Turnierabend mit Host, fünf Handys und Fernseher.
// Ohne BROKERS laufen die Geräte über die öffentlichen Broker aus config.js,
// mit BROKERS=ws://localhost:9001 über einen lokalen (tests/mosquitto.conf).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { lab } from './helpers.mjs';

const L = await lab(); const done = (text) => console.log('ok  ', text);
try {
  const host = await L.device('host', { width: 1100 });
  await host.click('text=Turnier starten');
  await host.click('.choice >> text="6"');
  await host.click('text=Weiter');
  const code = (await host.textContent('.code')).trim();
  await host.waitForSelector('.net.on'); done(`Host ist live (${code})`);

  const tv = await L.device('fernseher', { width: 1280, height: 720, phone: false, hash: `#/tv/${code}` });
  const guests = await Promise.all(Array.from({ length: 5 }, (_, i) => L.device(`gast${i}`, { hash: `#/t/${code}` })));
  await Promise.all(guests.map(async (p, i) => { await p.fill('.big-input', `Spieler ${i}`); await p.click('.join .btn.big'); await p.waitForSelector('.team-name'); }));
  await tv.waitForSelector('.tv-lobby li:nth-child(5)'); done('fünf Teams sind beigetreten');

  // Beim Host läuft die Uhr schneller, sonst dauert der Test so lange wie der Abend.
  await host.evaluate(() => { const real = Date.now.bind(Date); let skew = 0; Date.now = () => real() + skew; setInterval(() => { skew += 9000; }, 1000); });
  await host.click('.start-bar .btn.big');
  await tv.waitForSelector('.bracket'); done('Turnierbaum steht auf dem Fernseher');

  // Ab hier tippt niemand mehr als getroffene Becher, je Tisch auf einem Handy.
  const end = Date.now() + 120000; let taps = 0;
  while (Date.now() < end && !(await host.$('.podium'))) {
    const tables = new Set();
    for (const p of guests) {
      const head = await p.$('.play h1'); const table = head && await head.textContent().catch(() => '');
      if (!table || tables.has(table)) continue;
      tables.add(table);
      taps += await p.evaluate(() => {
        if (document.querySelector('.decide')) return 0;
        const cup = [...document.querySelectorAll('.table .tap')].slice(6).find((x) => x.getAttribute('aria-pressed') === 'false');
        cup?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return cup ? 1 : 0;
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
