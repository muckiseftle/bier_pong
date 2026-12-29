// Prüft jeden Broker und den Push-Server aus config.js einzeln, mit Zufallskanal.
import config from '../config.js';
import { lab } from './helpers.mjs';

const L = await lab({ brokers: [] }); const page = await L.device('probe'); let up = 0;
const brokers = process.env.BROKERS?.split(',').map((url) => ({ url })) ?? config.brokers;
for (const broker of brokers) {
  const ms = await page.evaluate(async (b) => {
    const { Net } = await import('./js/net.js'); const t = performance.now(); const word = Math.random().toString(36).slice(2);
    const { default: cfg } = await import('./config.js'); cfg.brokers = [b];
    return new Promise((resolve) => {
      const net = new Net(`probe-${word}`, ['s'], { onMessage() { resolve(Math.round(performance.now() - t)); }, onStatus() {}, onConnect() { setTimeout(() => net.send('s', word, { retain: false }), 300); } });
      setTimeout(() => resolve(0), 12000);
    });
  }, broker);
  if (ms) up++;
  console.log(ms ? `ok    ${broker.url} (${ms} ms)` : `FEHLT ${broker.url}`);
}
if (config.push) {
  const key = await fetch(`${config.push.server}/config.js`).then((r) => r.text()).then((t) => t.match(/"web_push_public_key":\s*"([^"]+)"/)?.[1], () => '');
  console.log(key === config.push.publicKey ? `ok    ${config.push.server} (Schlüssel passt)` : `FEHLT ${config.push.server}: Schlüssel ist jetzt „${key}“`);
  if (key !== config.push.publicKey) process.exitCode = 1;
}
if (!up) process.exitCode = 1;
await L.close();
