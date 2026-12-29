// Zentrale Einstellungen. Nach einer Änderung reicht ein Push auf GitHub.
export default {
  // MQTT-Broker für die Live-Daten. Host und Handys verbinden sich mit allen
  // gleichzeitig: Fällt einer aus, läuft das Turnier über die anderen weiter.
  // Ein eigener Broker (z. B. HiveMQ Cloud) kommt einfach mit in die Liste:
  //   { url: 'wss://…:8884/mqtt', username: '…', password: '…' }
  brokers: [
    { url: 'wss://broker.hivemq.com:8884/mqtt' },
    { url: 'wss://broker.emqx.io:8084/mqtt' },
    { url: 'wss://mqtt.eclipseprojects.io:443/mqtt' },
  ],

  // Push aufs gesperrte Handy läuft über einen ntfy-Server.
  // Eigener Server: Adresse und dessen web-push-public-key eintragen.
  // null schaltet Push ab, Mitteilungen in der offenen Seite bleiben.
  push: {
    server: 'https://ntfy.sh',
    publicKey: 'BEMjM0sNxh41x0a6Lz3YaqkJ7AUhZefxsOQgw-at69i0fM1CybVBcj7-QQXf4N_tPCgFnOXdRbQ5jrSrr9Yg9Lc',
  },
};
