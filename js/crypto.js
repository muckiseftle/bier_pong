// Der Turniercode ist zugleich der Schlüssel: Aus ihm entstehen Kanalname und
// AES-Schlüssel. Die Broker sehen nur verschlüsselte Daten auf einem Zufallskanal.
// Jede Nachricht ist signiert, damit niemand für den Host oder ein anderes Team spricht.

const te = new TextEncoder();
const td = new TextDecoder();
const EC = { name: 'ECDSA', namedCurve: 'P-256' };
const SIG = { name: 'ECDSA', hash: 'SHA-256' };

export const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const CODE_LENGTH = 6;

export const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const randomId = (n = 12) => hex(crypto.getRandomValues(new Uint8Array(n)));

export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (x) => ALPHABET[x % 32]).join('');
// Verwechselbare Zeichen kommen im Code nicht vor und werden beim Tippen umgedeutet.
const LOOKALIKE = { 0: 'Q', O: 'Q', 1: 'L', I: 'L' };
export const normalizeCode = (s) => [...String(s ?? '').toUpperCase()].map((c) => LOOKALIKE[c] ?? c)
  .filter((c) => ALPHABET.includes(c)).join('').slice(0, CODE_LENGTH);
export const isCode = (s) => s.length === CODE_LENGTH && [...s].every((c) => ALPHABET.includes(c));

const sha = async (text) => hex(await crypto.subtle.digest('SHA-256', te.encode(text)));
export const shortHash = async (text) => (await sha(text)).slice(0, 12);

export async function openRoom(code) {
  const base = await crypto.subtle.importKey('raw', te.encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: te.encode('letzter-becher/v1'), iterations: 200000 }, base, 512));
  const rawKey = bits.slice(0, 32);
  return {
    code,
    channel: hex(bits.slice(32, 48)),
    rawKey,
    secret: hex(bits.slice(48)),
    key: await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt', 'decrypt']),
  };
}

export const pushTopic = async (room, target) => `lb${(await sha(`${room.secret}/${target}`)).slice(0, 40)}`;

export async function encrypt(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(text)));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return out;
}
export const decrypt = async (key, buf) =>
  td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12)));

// ---------------------------------------------------------------- Identität

async function identityFrom({ x, y, d }) {
  const pub = { kty: 'EC', crv: 'P-256', x, y };
  return {
    x, y, d,
    id: (await sha(`${x}.${y}`)).slice(0, 16),
    priv: await crypto.subtle.importKey('jwk', { ...pub, d }, EC, false, ['sign']),
  };
}
export async function newIdentity() {
  const pair = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']);
  return identityFrom(await crypto.subtle.exportKey('jwk', pair.privateKey));
}
export const exportIdentity = (i) => [i.x, i.y, i.d].join('.');
export const importIdentity = (s) => { const [x, y, d] = String(s).split('.'); return identityFrom({ x, y, d }); };

export async function seal(room, who, body) {
  const p = JSON.stringify(body);
  const sig = await crypto.subtle.sign(SIG, who.priv, te.encode(`${room.channel}\n${p}`));
  return encrypt(room.key, JSON.stringify({ p, k: `${who.x}.${who.y}`, s: b64(sig) }));
}

const pubKeys = new Map();
export async function unseal(room, buf) {
  const { p, k, s } = JSON.parse(await decrypt(room.key, new Uint8Array(buf)));
  if (!pubKeys.has(k)) {
    const [x, y] = k.split('.');
    pubKeys.set(k, {
      id: (await sha(k)).slice(0, 16),
      key: await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y }, EC, false, ['verify']),
    });
  }
  const { id, key } = pubKeys.get(k);
  if (!(await crypto.subtle.verify(SIG, key, unb64(s), te.encode(`${room.channel}\n${p}`)))) throw new Error('Signatur ungültig');
  return { from: id, body: JSON.parse(p) };
}
