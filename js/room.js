// Host und Gäste teilen sich ein Turnier. Der Host entscheidet, alle anderen
// schicken Aktionen und zeigen den signierten Stand an, den der Host verteilt.
import * as E from './engine.js';
import * as C from './crypto.js';
import { Net } from './net.js';
import { load, save, myIdentity, remember } from './storage.js';
import { pushOut } from './notify.js';
import { teamNames } from './names.js';
import config from '../config.js';

const PULSE = 12000;
const newer = (a, b) => a.epoch > b.epoch || (a.epoch === b.epoch && a.rev > b.rev);

class Room {
  constructor(keys, me) {
    this.keys = keys; this.code = keys.code; this.me = me.id; this.identity = me;
    this.state = null; this.epoch = 0; this.rev = 0; this.offset = 0;
    this.listeners = new Set();
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(); }
  now() { return Date.now() + this.offset; }
  get online() { return this.net?.online ?? 0; }
  get team() { return this.state && E.teamOf(this.state, this.me); }

  listen(kinds) {
    this.net = new Net(this.keys.channel, kinds, {
      onMessage: async (kind, data) => {
        if (kind === 'a' && data.length > 4096) return;
        let msg;
        try { msg = await C.unseal(this.keys, data); } catch { return; }
        this.receive(kind, msg.from, msg.body);
      },
      onStatus: () => this.emit(),
      onConnect: () => this.connected(),
    });
  }

  close() { this.net?.close(); clearInterval(this.timer); this.closed = true; this.listeners.clear(); }
}

// ---------------------------------------------------------------- Host

// Aktionen, die Gäste auslösen dürfen. „who“ stammt aus der Signatur, nicht aus der Nachricht.
const own = (s, who) => { const t = E.teamOf(s, who); if (!t) throw new E.RuleError('Du bist in keinem Team.'); return t; };
const lead = (s, who) => {
  const t = own(s, who);
  if (s.teams[t].members[0].id !== who) throw new E.RuleError('Das kann nur, wer das Team gegründet hat.');
  return t;
};
const ACTIONS = {
  team: (s, who, a) => { E.addTeam(s, { name: a.name, members: [{ id: who, name: a.me }] }); },
  join: (s, who, a) => E.joinTeam(s, a.team, { id: who, name: a.me }),
  solo: (s, who, a) => E.joinSolo(s, { id: who, name: a.me }),
  leave: (s, who) => E.leave(s, who),
  rename: (s, who, a) => E.renameTeam(s, lead(s, who), a.name),
  kick: (s, who, a) => E.kick(s, lead(s, who), a.member),
  cup: (s, who, a, now) => { playing(s, who, a.match); if (!s.cfg.selfReport) throw new E.RuleError('Bei diesem Turnier trägt der Host die Ergebnisse ein.'); E.setCup(s, a.match, a.side, a.i, !!a.gone, now); },
  rerack: (s, who, a, now) => { playing(s, who, a.match); E.rerack(s, a.match, a.side, now); },
  swap: (s, who, a) => { const m = s.matches[a.match]; const cam = m && E.cameraAt(s, m.table); if (cam && (cam.id === who || playing(s, who, a.match))) cam.swap = cam.swap === m.id ? '' : m.id; },
  // Die Kamera weist sich mit dem Schlüssel aus dem QR-Code des Hosts aus, danach mit ihrer Unterschrift.
  cam: (s, who, a, now, host) => {
    const table = Number(a.table);
    if (!Number.isInteger(table) || table < 1 || table > E.LIMITS.tables) throw new E.RuleError('Diesen Tisch gibt es nicht.');
    if (a.off) { if (E.cameraAt(s, table)?.id === who) E.setCamera(s, table, null); return; }
    if (a.key !== host.camKey) throw new E.RuleError('Der Kamera-Zugang stimmt nicht. Scanne den QR-Code beim Host noch einmal.');
    for (const [t, c] of Object.entries(s.cams ?? {})) if (c.id === who && Number(t) !== table) E.setCamera(s, t, null);
    E.setCamera(s, table, { id: who, at: now, view: ['ok', 'wait', 'blind'].includes(a.view) ? a.view : 'wait' });
  },
  count: (s, who, a, now) => {
    const m = s.matches[a.match];
    if (!m || E.cameraAt(s, m.table)?.id !== who) throw new E.RuleError('Diese Kamera gehört nicht zu dem Tisch.');
    E.setCount(s, a.match, { a: a.a, b: a.b }, now);
  },
  close: (s, who, a, now) => { playing(s, who, a.match); E.closeGame(s, a.match, now); },
  report: (s, who, a, now) => E.report(s, a.match, { by: playing(s, who, a.match), winner: a.winner, left: a.left }, now),
  dispute: (s, who, a, now) => E.dispute(s, a.match, playing(s, who, a.match), now),
};
const playing = (s, who, id) => {
  const t = own(s, who); const m = s.matches[id];
  if (!m || (m.a !== t && m.b !== t)) throw new E.RuleError('Das ist nicht euer Spiel.');
  return t;
};

export class HostRoom extends Room {
  static async create(name, cfg) {
    const code = C.newCode();
    const key = await C.newIdentity();
    save(`host:${code}`, { key: C.exportIdentity(key), epoch: Date.now(), rev: 1, state: E.newTournament({ code, name, cfg }, Date.now()), pushers: {} });
    remember({ code, name: E.clean(name, 40), role: 'host' });
    return code;
  }

  static async open(code, hostKey) {
    const saved = load(`host:${code}`);
    const keyText = hostKey || saved?.key;
    if (!keyText) return null;
    const room = new HostRoom(await C.openRoom(code), await myIdentity());
    room.hostKey = await C.importIdentity(keyText);
    room.keyText = keyText;
    room.camKey = await C.shortHash(`kamera:${keyText}`);
    room.role = 'host';
    room.inst = C.randomId(6);
    room.acks = []; room.buckets = new Map(); room.active = false; room.handled = new Set();
    room.pushers = saved?.pushers ?? {};
    if (saved) { room.state = saved.state; room.epoch = saved.epoch; room.rev = saved.rev; }
    room.listen(['s', 'a', 'h']);
    // Kurz horchen, ob ein anderes Gerät schon weiter ist, dann übernehmen.
    room.starting = setTimeout(() => room.takeOver(), saved ? 1800 : 9000);
    room.timer = setInterval(() => room.beat(), 2000);
    return room;
  }

  takeOver() {
    clearTimeout(this.starting);
    if (this.closed || this.active) return;
    if (!this.state) { this.missing = true; return this.emit(); }
    this.active = true; this.missing = false;
    this.epoch = Math.max(this.epoch + 1, Date.now());
    this.rev += 1;
    this.lastPush = this.state.seq;
    this.commit();
  }

  receive(kind, from, body) {
    if (kind === 'a') return this.handle(from, body);
    if (from !== this.hostKey.id || body.inst === this.inst) return;
    if (kind === 's' && newer(body, this)) {
      this.active = false;
      Object.assign(this, { state: body.state, epoch: body.epoch, rev: body.rev, missing: false });
      this.persist(); this.emit();
      if (this.starting && !this.wasActive) { clearTimeout(this.starting); this.starting = setTimeout(() => this.takeOver(), 300); }
    } else if (kind === 'h' && this.active && body.epoch > this.epoch) {
      this.active = false; this.emit();
    }
  }

  connected() { if (this.active) this.publish(); }

  beat() {
    if (!this.active) return;
    const now = Date.now();
    const draft = structuredClone(this.state);
    if (E.tick(draft, now, teamNames())) { this.state = draft; this.commit(); }
    if (now - (this.lastBeat ?? 0) > PULSE) {
      this.lastBeat = now;
      this.broadcast('h', { epoch: this.epoch, rev: this.rev, inst: this.inst, ts: now });
    }
  }

  // Führt eine Änderung aus. Wirft die Regel einen Fehler, bleibt alles beim Alten.
  run(fn) {
    if (!this.active) throw new E.RuleError('Das Turnier läuft gerade auf einem anderen Gerät.');
    const draft = structuredClone(this.state);
    const now = Date.now();
    const result = fn(draft, now);
    E.tick(draft, now, teamNames());
    this.state = draft;
    this.commit();
    return result;
  }

  // Der Host kann selbst mitspielen und benutzt dafür dieselben Aktionen.
  async send(type, data = {}) { return this.run((s, now) => ACTIONS[type](s, this.me, data, now, this)); }

  allowed(from) {
    const now = Date.now();
    const b = this.buckets.get(from) ?? { n: 25, t: now };
    b.n = Math.min(25, b.n + (now - b.t) / 200); b.t = now;
    this.buckets.set(from, b);
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  }

  handle(from, a) {
    if (!this.active || !a || typeof a.id !== 'string') return;
    if (a.type === 'sync') { if (Date.now() - (this.lastSync ?? 0) > 1000) { this.lastSync = Date.now(); this.publish(); } return; }
    if (this.handled.has(a.id)) return;
    if (!this.allowed(from)) return;
    this.handled.add(a.id);
    let err = 0;
    if (a.type === 'push') { if (a.on) this.pushers[from] = 1; else delete this.pushers[from]; }
    else if (!Object.hasOwn(ACTIONS, a.type)) err = 'Das kennt der Host nicht. Lade die Seite neu.';
    else {
      try { this.run((s, now) => ACTIONS[a.type](s, from, a, now, this)); } catch (e) {
        if (!(e instanceof E.RuleError)) console.error(e);
        err = e instanceof E.RuleError ? e.message : 'Das hat nicht geklappt.';
      }
    }
    this.acks = [...this.acks, [a.id, err]].slice(-40);
    this.commit();
  }

  commit() {
    this.wasActive = true;
    this.rev += 1;
    this.persist();
    this.emit();
    clearTimeout(this.pending);
    this.pending = setTimeout(() => this.publish(), 60);
    this.pushNews();
  }

  persist() {
    save(`host:${this.code}`, { key: this.keyText, epoch: this.epoch, rev: this.rev, state: this.state, pushers: this.pushers });
    remember({ code: this.code, name: this.state.name, role: 'host' });
  }

  async broadcast(kind, body, opts) { this.net.send(kind, await C.seal(this.keys, this.hostKey, body), opts); }
  publish() {
    return this.broadcast('s', { epoch: this.epoch, rev: this.rev, inst: this.inst, ts: Date.now(), state: this.state, acks: this.acks }, { retain: true });
  }

  // Schickt neue Meldungen zusätzlich als Push, aber nur an Teams, in denen jemand Push eingeschaltet hat.
  pushNews() {
    const s = this.state;
    const fresh = s.feed.filter((f) => parseInt(f.id.slice(1), 36) > this.lastPush);
    this.lastPush = s.seq;
    if (!config.push) return;
    const reach = new Set(Object.keys(this.pushers).map((id) => E.teamOf(s, id)).filter(Boolean));
    if (!reach.size) return;
    for (const f of fresh.filter((x) => x.push)) {
      const targets = f.to ? f.to.filter((t) => reach.has(t)) : ['all'];
      for (const t of targets) pushOut(this.keys, t, { id: f.id, kind: f.kind, title: f.title, text: f.text, code: this.code });
    }
  }

  async erase() {
    this.active = false;
    this.net.send('s', new Uint8Array(0), { retain: true });
    await new Promise((r) => setTimeout(r, 400));
    this.close();
  }
}

// ---------------------------------------------------------------- Gast

export class GuestRoom extends Room {
  static async open(code) {
    const room = new GuestRoom(await C.openRoom(code), await myIdentity());
    room.role = 'guest'; room.waiting = new Map(); room.hostSeen = 0; room.opened = Date.now();
    const saved = load(`room:${code}`);
    if (saved) Object.assign(room, { host: saved.host, state: saved.state, epoch: saved.epoch, rev: saved.rev });
    room.listen(['s', 'h']);
    room.timer = setInterval(() => room.check(), 3000);
    return room;
  }

  get hostOnline() { return Date.now() - this.hostSeen < PULSE * 3.4; }
  get missing() { return !this.state && Date.now() - this.opened > 9000; }

  receive(kind, from, body) {
    if (this.host && from !== this.host) return;
    if (kind === 'h') {
      this.hostSeen = Date.now();
      this.offset = body.ts - Date.now();
      if (newer(body, this)) this.behind = (this.behind ?? 0) + 1; else this.behind = 0;
      if (this.behind > 0) setTimeout(() => this.behind && this.ask(), 1500);
      return this.emit();
    }
    if (kind !== 's') return;
    for (const [id, err] of body.acks ?? []) this.settle(id, err);
    if (Date.now() - body.ts < 15000) this.hostSeen = Date.now();
    if (!newer(body, this)) return;
    this.host = from; this.behind = 0;
    Object.assign(this, { state: body.state, epoch: body.epoch, rev: body.rev });
    save(`room:${this.code}`, { host: from, state: body.state, epoch: body.epoch, rev: body.rev });
    remember({ code: this.code, name: body.state.name, role: 'guest' });
    this.emit();
  }

  connected() { setTimeout(() => this.ask(), this.state && this.hostOnline ? 1500 : 200); }
  ask() { this.post({ id: C.randomId(6), type: 'sync' }); }
  async post(body) { if (!this.closed) this.net.send('a', await C.seal(this.keys, this.identity, body)); }

  // Wiederholt, bis der Host bestätigt. Doppelte Zustellung erkennt er an der ID.
  send(type, data = {}) {
    const body = { ...data, id: C.randomId(8), type };
    return new Promise((resolve, reject) => {
      this.waiting.set(body.id, { body, resolve, reject, since: Date.now() });
      this.post(body);
      this.emit();
    });
  }

  settle(id, err) {
    const w = this.waiting.get(id);
    if (!w) return;
    this.waiting.delete(id);
    if (err) w.reject(new E.RuleError(err)); else w.resolve();
  }

  check() {
    for (const [id, w] of this.waiting) {
      if (Date.now() - w.since > 24000) this.settle(id, 'Der Host ist gerade nicht erreichbar. Versuch es gleich noch einmal.');
      else this.post(w.body);
    }
    this.emit();
  }
}
