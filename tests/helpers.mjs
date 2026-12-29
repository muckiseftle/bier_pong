// Kleiner Webserver plus Browser-Handys. Jedes Gerät ist ein eigener Kontext,
// die Geräte sehen sich also nur über den MQTT-Broker.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(import.meta.dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

export function serve(port = 0) {
  const server = http.createServer((req, res) => {
    let file = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/bier_pong/, ''));
    if (!file.startsWith(root)) return res.writeHead(403).end();
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'text/plain', 'cache-control': 'no-store' });
    return fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r({ url: `http://localhost:${server.address().port}/bier_pong/`, close: () => server.close() })));
}

export async function lab({ brokers = process.env.BROKERS?.split(',') } = {}) {
  let pw;
  try { pw = createRequire(import.meta.url)('playwright'); } catch { pw = createRequire('/')('playwright'); }
  const site = await serve();
  const browser = await pw.chromium.launch();
  const problems = [];
  const device = async (name, { width = 390, height = 844, scale = 1, hash = '', permissions = [], phone = true } = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: phone, isMobile: phone, locale: 'de-DE', permissions });
    if (brokers) await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `export default ${JSON.stringify({ brokers: brokers.map((url) => ({ url })), push: { server: 'http://localhost:9/', publicKey: 'BA' } })}` }));
    ctx.setDefaultTimeout(12000);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|ERR_|Failed to load/.test(m.text())) problems.push(`${name}: ${m.text()}`); });
    page.name = name;
    await page.goto(site.url + hash);
    return page;
  };
  return { site, browser, device, problems, close: async () => { await browser.close(); site.close(); } };
}
