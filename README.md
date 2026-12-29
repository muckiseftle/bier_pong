# Letzter Becher

Bier-Pong-Turniere, live auf jedem Handy. Ohne Anmeldung, ohne Server, kostenlos auf GitHub Pages.

**[muckiseftle.github.io/bier_pong](https://muckiseftle.github.io/bier_pong/)**

## So läuft der Abend

1. **Turnier starten** antippen, Modus und Tische wählen.
2. Gäste scannen den QR-Code, geben ihren Namen ein und sind dabei.
3. **Turnier starten** drücken. Ab jetzt regelt die App den Rest.

Danach ruft sie die Teams an freie Tische, füllt den Turnierbaum und schickt Mitteilungen. Die Teams tippen nur getroffene Becher an. Ist der letzte weg, zählt das Ergebnis von selbst und das nächste Spiel wird aufgerufen.

**Wichtig:** Die Seite des Hosts muss offen bleiben, sie leitet das Turnier. Lädt sie neu oder fällt kurz das Netz aus, geht es an derselben Stelle weiter. Über „Einstellungen → Gerät wechseln“ kann ein anderes Gerät übernehmen.

## Was drinsteckt

- K.-o. mit 2 bis 64 Teams oder Gruppenphase mit Endrunde, dazu Spiel um Platz 3
- Teams beliebig benennen, auswürfeln oder zulosen lassen, 1 bis 8 Personen pro Team
- Bis zu 12 Tische, faire Reihenfolge mit Pausen, geschätzte Uhrzeit für jedes Spiel
- Eigene Ansicht für den Fernseher
- Ansagen an alle, Pause, Team steigt aus, Ergebnis zurücknehmen
- Podest und Auszeichnungen am Ende

## Veröffentlichen

Im Repository unter **Settings → Pages** bei „Source“ **Deploy from a branch** wählen, dann den Branch und den Ordner `/ (root)`. Nach etwa einer Minute ist die Seite online. Es gibt keinen Build-Schritt, jeder Push ist sofort die neue Version.

## Mitteilungen

| Gerät | Seite offen | Handy gesperrt |
|---|---|---|
| Android | ja | ja, nach „Mitteilungen einschalten“ |
| iPhone | ja | nur, wenn die Seite auf dem Home-Bildschirm liegt (iOS 16.4 oder neuer) |

Der Push aufs gesperrte Handy läuft über [ntfy.sh](https://ntfy.sh). Der kostenlose Dienst nimmt etwa zehn Handys pro Internetanschluss an. Hängen mehr Gäste im selben WLAN, hilft es, zum Einschalten kurz auf mobile Daten zu wechseln oder einen eigenen ntfy-Server in `config.js` einzutragen.

## Live-Daten

GitHub Pages liefert nur Dateien aus. Die Spielstände laufen deshalb über zwei öffentliche MQTT-Broker gleichzeitig (HiveMQ und EMQX). Einer reicht, damit alles funktioniert. Eine Garantie geben die Betreiber nicht. Für ein großes Fest lohnt sich ein eigener Zugang, etwa der kostenlose Tarif von HiveMQ Cloud, einzutragen in `config.js`.

- Alles ist mit einem Schlüssel aus dem Turniercode verschlüsselt. Wer den Code hat, kann mitlesen.
- Nur der Host kann den Spielstand ändern, jede Nachricht ist signiert.
- Die Daten verfallen auf den Brokern nach drei Tagen oder sofort über „Einstellungen → Löschen“.

## Entwickeln

```sh
npm start        # http://localhost:8000/bier_pong/
npm test         # Turnierlogik
npm install && npx playwright install chromium
npm run e2e      # ganzer Turnierabend mit Host, fünf Handys und Fernseher
```

| Datei | Aufgabe |
|---|---|
| `js/engine.js` | Turnierlogik ohne Oberfläche |
| `js/room.js`, `js/net.js`, `js/crypto.js` | Host und Gäste, Verbindung, Verschlüsselung |
| `js/notify.js`, `sw.js` | Töne, Einblendungen, Push |
| `js/views/` | Oberfläche für Host, Gäste und Fernseher |
| `config.js` | Broker und Push-Server |
| `brand/` | Marke: [Board](https://muckiseftle.github.io/bier_pong/brand/) und [Text](brand/BRAND.md) |

Fremde Bibliotheken und Schriften: [vendor/LICENSES.md](vendor/LICENSES.md).
