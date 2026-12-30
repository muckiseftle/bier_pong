import { html, useState, useEffect, Header, Toaster } from './ui.js';
import { render } from '../vendor/preact.js';
import { normalizeCode, isCode } from './crypto.js';
import { adoptIdentity } from './storage.js';
import { HostRoom, GuestRoom } from './room.js';
import { Home, Create, Find } from './views/home.js';
import { Host } from './views/host.js';
import { Guest } from './views/guest.js';
import { Tv } from './views/tv.js';
import { Kamera } from './views/kamera.js';
import { oops } from './notify.js';

function parse() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const [view = '', code = '', key = ''] = path.split('/');
  return { view, code: normalizeCode(code), key, query: new URLSearchParams(query) };
}

function App() {
  const [route, setRoute] = useState(parse);
  const [room, setRoom] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { const f = () => setRoute(parse()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  const { view, code, key } = route;
  const needs = ['host', 't', 'tv', 'kamera'].includes(view) && isCode(code);
  useEffect(() => {
    if (!needs) return undefined;
    let current; let gone = false;
    setRoom(null); setFailed(false);
    (async () => {
      const me = route.query.get('ich');
      if (me) await adoptIdentity(me).catch(() => {});
      current = view === 'host' ? await HostRoom.open(code, key) : await GuestRoom.open(code);
      if (!current) return setFailed(true);
      if (view === 'tv' || view === 'kamera') current.role = view;
      // Geheimnisse gehören nicht in die Adresszeile, die man teilt. In der
      // Home-Bildschirm-App ist sie unsichtbar, dort bleibt sie für den Neustart stehen.
      if (view === 'host' && key) history.replaceState(null, '', `#/host/${code}`);
      if (gone) return current.close();
      setRoom(current);
    })().catch((e) => { oops(e); setFailed(true); });
    return () => { gone = true; current?.close(); };
  }, [view, code]);

  let page;
  if (view === 'neu') page = html`<${Create}/>`;
  else if (view === 'beitreten') page = html`<${Find}/>`;
  else if (!needs) page = html`<${Home}/>`;
  else if (failed) page = html`<${Header} title="Turnier"/><main class="page"><section class="status"><h1>Kein Zugang</h1><p>Dieses Gerät ist nicht der Host von ${code}.</p><a class="btn" href=${`#/t/${code}`}>Turnier ansehen</a></section></main>`;
  else if (!room) page = html`<${Header} title="Turnier"/>`;
  else if (view === 'host') page = html`<${Host} key=${code} room=${room}/>`;
  else if (view === 'tv') page = html`<${Tv} key=${code} room=${room}/>`;
  else if (view === 'kamera') page = html`<${Kamera} key=${code} room=${room} camKey=${key} table=${Number(route.query.get('tisch')) || 1}/>`;
  else page = html`<${Guest} key=${code} room=${room} query=${route.query}/>`;
  return html`${page}<${Toaster}/>`;
}

render(html`<${App}/>`, document.getElementById('app'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
