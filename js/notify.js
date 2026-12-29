// Mitteilungen auf drei Wegen: Einblendung in der offenen Seite, Systemmeldung
// im Hintergrund und Web-Push (über ntfy) aufs gesperrte Handy.
import config from '../config.js';
import { encrypt, b64, unb64, pushTopic } from './crypto.js';
import { load, save } from './storage.js';

// ---------------------------------------------------------------- Einblendungen

const toastListeners = new Set();
export const onToast = (fn) => { toastListeners.add(fn); return () => toastListeners.delete(fn); };
let toastId = 0;
export const toast = (t) => { for (const fn of toastListeners) fn({ key: ++toastId, kind: 'info', ...t }); };
export const oops = (e) => { if (e?.constructor?.name !== 'RuleError') console.error(e); toast({ kind: 'error', title: e?.message || 'Das hat nicht geklappt.' }); };

// ---------------------------------------------------------------- Klang

let audio;
const unlock = () => {
  try { audio ??= new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); } catch { /* ohne Ton */ }
};
for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, unlock, { passive: true });

function blip(freq, at, len, vol, type = 'sine', to = freq) {
  const t = audio.currentTime + at;
  const osc = audio.createOscillator(); const gain = audio.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, t); osc.frequency.exponentialRampToValueAtTime(to, t + len);
  gain.gain.setValueAtTime(vol, t); gain.gain.exponentialRampToValueAtTime(0.0008, t + len);
  osc.connect(gain).connect(audio.destination); osc.start(t); osc.stop(t + len);
}
const SOUNDS = {
  // Ball springt zweimal auf und landet im Becher.
  plop() { blip(1500, 0, 0.05, 0.25, 'triangle', 1100); blip(1650, 0.17, 0.05, 0.2, 'triangle', 1200); blip(420, 0.3, 0.16, 0.35, 'sine', 160); },
  call() { [523, 659, 784].forEach((f, i) => blip(f, i * 0.13, 0.22, 0.28, 'triangle')); SOUNDS.plop(); blip(1046, 0.42, 0.5, 0.25, 'triangle'); },
  win() { [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => blip(f, i * 0.12, 0.35, 0.22, 'triangle')); },
};
export const muted = () => load('muted', false);
export const setMuted = (v) => save('muted', v);
export function play(name) { if (!muted() && audio?.state === 'running') try { SOUNDS[name](); } catch { /* ohne Ton */ } }

// ---------------------------------------------------------------- Bildschirm wach halten

let lock; let wantLock = false;
const relock = async () => {
  if (!wantLock || lock || document.visibilityState !== 'visible') return;
  try { lock = await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => { lock = null; }); } catch { /* Akku-Sparmodus */ }
};
document.addEventListener('visibilitychange', relock);
export function keepAwake(on) { wantLock = on; if (on) relock(); else { lock?.release(); lock = null; } }

// ---------------------------------------------------------------- Systemmeldungen und Push

export const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const needsInstall = () => isIOS && !isInstalled();
export const canNotify = () => 'Notification' in window && 'serviceWorker' in navigator;
export const permission = () => (canNotify() ? Notification.permission : 'unsupported');

export async function announceEntry(room, f, sound) {
  if (document.visibilityState === 'visible') {
    if (!f.quiet) toast({ kind: f.kind, title: f.title, text: f.text });
    play(sound);
    if (f.kind === 'call' || f.kind === 'soon') navigator.vibrate?.(f.kind === 'call' ? [200, 90, 200, 90, 400] : [120, 80, 120]);
  } else if (permission() === 'granted') {
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification(f.title, { body: f.text, tag: `${room.code}-${f.id}`, icon: 'img/icon-192.png', badge: 'img/badge.png', data: { code: room.code }, vibrate: [200, 90, 200], requireInteraction: f.kind === 'call' });
  }
}

// Meldet neue Feed-Einträge genau einmal pro Gerät. „wants“ darf Felder überschreiben.
export function watchFeed(room, wants, sound) {
  const key = `feed:${room.code}`;
  const seq = (f) => parseInt(f.id.slice(1), 36);
  let last = room.role === 'tv' ? null : load(key);
  return room.on(() => {
    const feed = room.state?.feed;
    if (!feed?.length) { if (room.state && last === null) last = 0; return; }
    const top = seq(feed[feed.length - 1]);
    if (last === null) last = top;
    if (top <= last) return;
    const fresh = feed.filter((f) => seq(f) > last && room.now() - f.at < 600000)
      .map((f) => { const w = wants(f); return w && (w === true ? f : { ...f, ...w }); }).filter(Boolean);
    last = top;
    if (room.role !== 'tv') save(key, last);
    for (const f of fresh.slice(-3)) announceEntry(room, f, sound(f));
  });
}

// Der Service Worker kann Push nur entschlüsseln, wenn er den Schlüssel kennt.
const withStore = (mode, fn) => new Promise((resolve, reject) => {
  const open = indexedDB.open('letzter-becher', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('topics');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const tx = open.result.transaction('topics', mode);
    fn(tx.objectStore('topics'));
    tx.oncomplete = () => { open.result.close(); resolve(); };
    tx.onerror = () => reject(tx.error);
  };
});

async function register(room, team) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && b64(sub.options.applicationServerKey) !== config.push.publicKey) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64(config.push.publicKey) });
  const topics = await Promise.all([team, 'all'].map((t) => pushTopic(room.keys, t)));
  await withStore('readwrite', (s) => { s.clear(); topics.forEach((t) => s.put({ key: room.keys.rawKey, code: room.code }, t)); });
  const { endpoint, keys } = sub.toJSON();
  const res = await fetch(`${config.push.server}/v1/webpush`, { method: 'POST', body: JSON.stringify({ endpoint, auth: keys.auth, p256dh: keys.p256dh, topics }) });
  if (res.ok) return;
  throw new Error(res.status === 429
    ? 'Über dieses WLAN sind schon zu viele Handys angemeldet. Schalte kurz auf mobile Daten und tippe noch einmal.'
    : 'Der Push-Dienst antwortet gerade nicht.');
}

// Fragt nach Erlaubnis und meldet das Handy für Team- und Turniermeldungen an.
export async function enablePush(room, team) {
  if (!canNotify()) throw new Error('Dieser Browser kann keine Mitteilungen.');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Mitteilungen sind blockiert. Erlaube sie in den Einstellungen des Browsers.');
  save('push', { code: room.code, team, ok: false });
  if (!config.push || !('PushManager' in window)) return false;
  await register(room, team);
  save('push', { code: room.code, team, ok: true });
  await room.send('push', { on: true });
  return true;
}

export const pushState = (room) => {
  const p = load('push');
  if (permission() !== 'granted' || p?.code !== room.code) return 'off';
  return p.ok ? 'push' : 'page';
};

// Nach einem Teamwechsel zieht die Push-Anmeldung mit um.
export async function followTeam(room, team) {
  const p = load('push');
  if (!p?.ok || p.code !== room.code || !team || p.team === team) return;
  save('push', { ...p, team });
  try { await register(room, team); } catch (e) { console.warn(e); }
}

export async function disablePush(room) {
  save('push', null);
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager?.getSubscription();
  if (sub) {
    const { endpoint, keys } = sub.toJSON();
    await fetch(`${config.push.server}/v1/webpush`, { method: 'DELETE', body: JSON.stringify({ endpoint, auth: keys.auth }) }).catch(() => {});
    await sub.unsubscribe();
  }
  await room.send('push', { on: false });
}

// Host-Seite: verschlüsselte Meldung an alle Handys eines Teams.
const outbox = []; let sending = false; let retryAt = 0;
export function pushOut(keys, target, note) { outbox.push({ keys, target, note, at: Date.now() }); drain(); }
async function drain() {
  if (sending) return;
  sending = true;
  while (outbox.length) {
    const wait = retryAt - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const { keys, target, note, at } = outbox.shift();
    if (Date.now() - at > 90000) continue; // Ein alter Aufruf verwirrt mehr, als er hilft.
    try {
      const body = b64(await encrypt(keys.key, JSON.stringify(note)));
      const res = await fetch(`${config.push.server}/${await pushTopic(keys, target)}`, { method: 'POST', body, headers: { 'X-Cache': 'no', 'X-Firebase': 'no', 'X-Priority': '4' } });
      if (res.status === 429) { retryAt = Date.now() + 15000; outbox.unshift({ keys, target, note, at }); }
    } catch (e) { console.warn('Push nicht zugestellt', e); }
  }
  sending = false;
}
