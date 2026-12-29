// Alles, was auf diesem Gerät bleibt: Identität, eigene Turniere, letzter Stand.
import { exportIdentity, importIdentity, newIdentity } from './crypto.js';

export const load = (key, dflt = null) => {
  try { return JSON.parse(localStorage.getItem(`lb:${key}`)) ?? dflt; } catch { return dflt; }
};
export const save = (key, value) => {
  try { localStorage.setItem(`lb:${key}`, JSON.stringify(value)); } catch { /* Privatmodus oder voll: läuft ohne Speicher weiter */ }
};
export const drop = (key) => { try { localStorage.removeItem(`lb:${key}`); } catch { /* siehe oben */ } };

let mine;
export async function myIdentity() {
  if (mine) return mine;
  const stored = load('me');
  try { if (stored) mine = await importIdentity(stored); } catch { /* beschädigt: neu anlegen */ }
  if (!mine) { mine = await newIdentity(); save('me', exportIdentity(mine)); }
  return mine;
}
export async function adoptIdentity(text) {
  mine = await importIdentity(text);
  save('me', exportIdentity(mine));
}

export function remember(entry) {
  const list = load('recent', []).filter((r) => r.code !== entry.code);
  const old = load('recent', []).find((r) => r.code === entry.code);
  const host = entry.role === 'host' || old?.role === 'host';
  save('recent', [{ ...entry, role: host ? 'host' : entry.role, at: Date.now() }, ...list].slice(0, 12));
}
export function forget(code) {
  save('recent', load('recent', []).filter((r) => r.code !== code));
  for (const k of ['host', 'room', 'feed']) drop(`${k}:${code}`);
}
