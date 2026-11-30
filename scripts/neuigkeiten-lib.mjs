// Hinweis „Neu in Kladdy“ beim Release sammeln (src/lib/neuigkeiten.ts, RELEASE.md, ANLEITUNG §3.2).
// Reine Funktionen ohne Datei- oder Git-Zugriff – getestet in neuigkeiten-lib.test.mjs, benutzt von scripts/neuigkeiten.mjs.
// Die Prüfregeln entsprechen pruefeNeuigkeiten/vergleicheVersion in src/lib/neuigkeiten.ts (die App prüft beim Laden
// noch einmal und verwirft Ungültiges still).

/** Die Datei mit den Einträgen (relativ zum Repository). */
export const NEUIGKEITEN_DATEI = 'src/lib/neuigkeiten.json';

const SEMVER = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

function lies(v) {
  if (typeof v !== 'string') return null;
  const m = SEMVER.exec(v.trim());
  if (!m) return null;
  return { kern: [Number(m[1]), Number(m[2]), Number(m[3])], vorab: m[4] ? m[4].split('.') : [] };
}

/** Gültige Version x.y.z (optional mit Vorabversion)? */
export const istVersion = (v) => lies(v) !== null;

/** Vergleich nach SemVer wie in der App: negativ (a älter), 0, positiv (a neuer); null bei ungültiger Angabe. */
export function vergleicheVersion(a, b) {
  const x = lies(a);
  const y = lies(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.kern[i] !== y.kern[i]) return x.kern[i] - y.kern[i];
  if (!x.vorab.length || !y.vorab.length) return (x.vorab.length ? -1 : 0) + (y.vorab.length ? 1 : 0);
  for (let i = 0; i < Math.max(x.vorab.length, y.vorab.length); i++) {
    const p = x.vorab[i];
    const q = y.vorab[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pz = /^\d+$/.test(p);
    const qz = /^\d+$/.test(q);
    if (pz && qz) return Number(p) - Number(q);
    if (pz !== qz) return pz ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/** Ein Eintrag aus der Datei, geprüft und getrimmt; null, wenn ungültig. */
export function pruefeEintrag(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  if (!istVersion(x.version) || typeof x.titel !== 'string' || !x.titel.trim()) return null;
  if (!Array.isArray(x.punkte) || !x.punkte.every((p) => typeof p === 'string')) return null;
  return { version: x.version.trim(), titel: x.titel.trim(), punkte: x.punkte.map((p) => p.trim()).filter(Boolean) };
}

/** Dateiinhalt lesen. Leerer Text = leere Liste. Wirft bei kaputtem JSON oder wenn es keine Liste ist.
 * Ungültige Einträge werden nicht übernommen, sondern unter `verworfen` gemeldet. */
export function liesListe(text, quelle) {
  if (!String(text ?? '').trim()) return { eintraege: [], verworfen: [] };
  let roh;
  try {
    roh = JSON.parse(text);
  } catch (e) {
    throw new Error(`${quelle}: kein gültiges JSON (${e.message})`);
  }
  if (!Array.isArray(roh)) throw new Error(`${quelle}: erwartet eine Liste [ … ]`);
  const eintraege = [];
  const verworfen = [];
  for (const x of roh) {
    const n = pruefeEintrag(x);
    if (n) eintraege.push(n);
    else verworfen.push(x);
  }
  return { eintraege, verworfen };
}

const glatt = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Die Formularfelder lesen: „Titel“ (fett) und die Felder „Inhalt / Punkt 1“, „Punkt 2“, „Punkt 3“ (je ein Satz).
 * Alles leer ⇒ null (kein neuer Eintrag). Getrimmt, Zeilenumbrüche und mehrfache Leerzeichen zu einem, leere Felder
 * fallen weg. Ein gefülltes Feld zeigt die App als Absatz, mehrere als Aufzählung. Wirft bei Inhalt ohne Titel. */
export function hinweisAusFeldern(titelFeld, punktFelder = []) {
  const titel = glatt(titelFeld);
  const punkte = (Array.isArray(punktFelder) ? punktFelder : [punktFelder]).map(glatt).filter(Boolean);
  if (!titel && !punkte.length) return null;
  if (!titel) {
    throw new Error(`Hinweis ohne Titel (Inhalt: "${punkte.join(' / ')}"). Das Feld „Titel“ ausfüllen oder alle Felder leer lassen.`);
  }
  return { titel, punkte };
}

/** Neueste zuerst (ungültige Versionen gibt es hier nicht mehr). */
export const sortiere = (liste) => [...liste].sort((a, b) => vergleicheVersion(b.version, a.version) ?? 0);

/** Zusammenführen: je Version ein Eintrag. Vorrang: neuer Eintrag aus dem Formular > Arbeitsbaum (main) > vorheriger Tag.
 * Gibt die sortierte Liste und für das Log, woher die Einträge kommen, zurück. */
export function zusammenfuehren({ arbeitsbaum = [], tag = [], neu = null }) {
  const nachVersion = new Map();
  const schluessel = (v) => {
    for (const k of nachVersion.keys()) if (vergleicheVersion(k, v) === 0) return k;
    return v;
  };
  // innerhalb einer Quelle gilt wie in der App der erste Eintrag je Version
  const uebernimm = (liste, quelle) => {
    const schonDa = new Set();
    for (const e of liste) {
      const k = schluessel(e.version);
      if (schonDa.has(k)) continue;
      schonDa.add(k);
      nachVersion.set(k, { ...e, quelle });
    }
  };
  uebernimm(tag, 'tag');
  uebernimm(arbeitsbaum, 'arbeitsbaum');
  let ersetzt = null;
  if (neu) {
    const k = schluessel(neu.version);
    ersetzt = nachVersion.get(k)?.quelle ?? null;
    nachVersion.set(k, { ...neu, quelle: 'hinweis' });
  }
  const mitQuelle = sortiere([...nachVersion.values()]);
  return {
    liste: mitQuelle.map(({ version, titel, punkte }) => ({ version, titel, punkte })),
    quellen: mitQuelle.map(({ version, quelle }) => ({ version, quelle })),
    ersetzt,
  };
}

/** Dateiinhalt: 2 Leerzeichen eingerückt, mit Zeilenende. */
export const formatiere = (liste) => JSON.stringify(liste, null, 2) + '\n';
