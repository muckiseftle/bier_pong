// Vorschläge für Teamnamen, damit niemand am QR-Code grübeln muss.
import { shuffle } from './engine.js';

const NAMES = ['Die Schaumschläger', 'Promillepiraten', 'Rand & Band', 'Bouncer', 'Die Nachwerfer', 'Kellerkinder', 'Plopp Stars',
  'Zielwasser', 'Tischkantenhelden', 'Die Daneben', 'Hopfen & Bangen', 'Malz & Schmalz', 'Die Letzten Becher', 'Ellbogenfrei',
  'Ping & Pils', 'Prost Malone', 'Beer Grylls', 'Die Glücksritter', 'Volltreffer GmbH', 'Kronkorkenclub', 'Die Ungeworfenen',
  'Bierathleten', 'Schluckspechte', 'Die Abstauber', 'Doppelbounce', 'Einwurf Ost', 'Fass ohne Boden', 'Die Rückhand',
  'Team Schräglage', 'Becherbande', 'Flugkurve', 'Die Unterhopften', 'Luftnummer', 'Streuwurf', 'Die Zapfhähne', 'Netzroller',
  'Kurz vor Zwölf', 'Pils & Pfiff', 'Die Trockenwerfer', 'Halbe Portion', 'Abgezapft', 'Die Schiefen Türme', 'Wurfgeschwister',
  'Letzte Runde', 'Weizenstolz', 'Die Kippenden', 'Goldener Arm', 'Kiste Leer', 'Bierdeckelbund', 'Zitterhand', 'Die Unberechenbaren'];

export const teamNames = () => shuffle(NAMES);
export const suggestName = (s, not) => {
  const taken = new Set(s ? s.order.map((id) => s.teams[id].name.toLowerCase()) : []);
  return teamNames().find((n) => n !== not && !taken.has(n.toLowerCase())) ?? `Team ${taken.size + 1}`;
};
