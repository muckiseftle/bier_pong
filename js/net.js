// Live-Verbindung über mehrere MQTT-Broker gleichzeitig plus BroadcastChannel
// für Tabs im selben Browser. Kanäle: s = Zustand (retained), a = Aktionen, h = Puls.
import config from '../config.js';
import { randomId } from './crypto.js';

const EXPIRY = 3 * 24 * 3600; // Nach drei Tagen löschen die Broker den Turnierstand.

export class Net {
  constructor(channel, kinds, { onMessage, onStatus, onConnect }) {
    this.base = `letzterbecher/1/${channel}/`;
    this.kinds = kinds;
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.onConnect = onConnect;
    this.clients = [];
    this.closed = false;
    this.lastSeen = Date.now();
    if ('BroadcastChannel' in window) {
      this.bc = new BroadcastChannel(this.base);
      this.bc.onmessage = (e) => { if (kinds.includes(e.data.kind)) this.receive(e.data.kind, e.data.data); };
    }
    this.connect();
    this.wake = () => { if (document.visibilityState === 'visible') this.revive(); };
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
    window.addEventListener('pageshow', this.wake);
  }

  get online() { return this.clients.filter((c) => c.connected).length; }

  receive(kind, data) {
    this.lastSeen = Date.now();
    this.onMessage(kind, data);
  }

  async connect() {
    try { this.mqtt = (await import('../vendor/mqtt.js')).default; } catch { setTimeout(() => !this.closed && this.connect(), 5000); return; }
    if (!this.closed) this.clients = config.brokers.map((b) => this.open(b));
  }

  open(broker) {
    const { url, username, password } = broker;
    const c = this.mqtt.connect(url, {
      clientId: `lb_${randomId(8)}`, username, password, protocolVersion: 5, clean: true,
      keepalive: 25, connectTimeout: 10000, reconnectPeriod: 3000, queueQoSZero: false, resubscribe: false,
    });
    c.broker = broker;
    c.on('connect', () => {
      c.subscribe(this.kinds.map((k) => this.base + k), { qos: 1 }, () => { if (!this.closed) this.onConnect(); });
      this.onStatus();
    });
    c.on('message', (topic, payload) => { if (payload.length) this.receive(topic.slice(this.base.length), payload); });
    c.on('close', () => this.onStatus());
    c.on('error', () => {}); // Ein ausgefallener Broker ist normal, die anderen tragen weiter.
    return c;
  }

  send(kind, data, { retain = false } = {}) {
    this.bc?.postMessage({ kind, data });
    const properties = retain && data.length ? { messageExpiryInterval: EXPIRY } : undefined;
    for (const c of this.clients) if (c.connected) c.publish(this.base + kind, data, { qos: 1, retain, properties }, () => {});
  }

  // Handys kappen Verbindungen beim Sperren, ohne dass die Seite es merkt.
  // Kam lange nichts mehr an, werden alle Leitungen frisch aufgebaut.
  revive() {
    if (this.closed) return;
    if (Date.now() - this.lastSeen > 30000) {
      this.lastSeen = Date.now();
      this.clients = this.clients.map((c) => { c.end(true); return this.open(c.broker); });
    } else this.onConnect();
  }

  close() {
    this.closed = true;
    this.bc?.close();
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    window.removeEventListener('pageshow', this.wake);
    for (const c of this.clients) c.end();
  }
}
