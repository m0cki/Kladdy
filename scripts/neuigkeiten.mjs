#!/usr/bin/env node
// Hinweis „Neu in Kladdy“ beim Release sammeln (Aufruf aus .github/workflows/release.yml, Ablauf in RELEASE.md).
//   node scripts/neuigkeiten.mjs sammeln --version 1.3.0 --vorher v1.2.4 --titel="Titel" --punkt="Punkt 1" --punkt="Punkt 2"
// - liest src/lib/neuigkeiten.json aus dem Arbeitsbaum (Stand main, evtl. von Hand gepflegte Einträge),
// - liest dieselbe Datei aus dem vorherigen Tag (`git show <tag>:…`; fehlt Tag oder Datei ⇒ leer). Nötig, weil die
//   Release-Commits nicht auf main landen: Einträge aus früheren Releases stehen nur in deren Tags.
// - führt beides zusammen (je Version ein Eintrag, der Arbeitsbaum gewinnt) und setzt den Eintrag aus --titel/--punkt für
//   --version ein (ersetzt einen vorhandenen für dieselbe Version; beide leer ⇒ kein neuer Eintrag),
// - schreibt die Datei sortiert (neueste zuerst) zurück und protokolliert, was passiert ist.
// --titel/--punkt besser als `--titel=…` übergeben, dann darf der Text auch mit „-“ beginnen.
// Nur Node-Standardbibliothek. Reine Funktionen in neuigkeiten-lib.mjs.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { NEUIGKEITEN_DATEI, formatiere, istVersion, liesListe, hinweisAusFeldern, zusammenfuehren } from './neuigkeiten-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const AUFRUF = 'Aufruf: node scripts/neuigkeiten.mjs sammeln --version X.Y.Z [--vorher vX.Y.Z] [--titel="Titel"] [--punkt="Satz" …]';

function fail(msg) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${msg.replace(/\n/g, ' ')}` : msg);
  process.exit(1);
}

const eintraege = (n, dativ = false) => `${n} ${n === 1 ? 'Eintrag' : dativ ? 'Einträgen' : 'Einträge'}`;

function warne(msg) {
  console.log(process.env.GITHUB_ACTIONS ? `::warning::${msg}` : `Warnung: ${msg}`);
}

/** Datei aus einem Tag; null, wenn es den Tag oder die Datei dort nicht gibt. */
function ausTag(tag) {
  try {
    execFileSync('git', ['rev-parse', '-q', '--verify', `refs/tags/${tag}`], { cwd: root, stdio: 'ignore' });
  } catch {
    return { text: null, grund: `Tag ${tag} nicht gefunden` };
  }
  try {
    const text = execFileSync('git', ['show', `refs/tags/${tag}:${NEUIGKEITEN_DATEI}`], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return { text, grund: null };
  } catch {
    return { text: null, grund: `${NEUIGKEITEN_DATEI} gibt es in ${tag} noch nicht` };
  }
}

function lies(text, quelle) {
  try {
    const { eintraege, verworfen } = liesListe(text, quelle);
    for (const x of verworfen) warne(`${quelle}: ungültiger Eintrag übersprungen: ${JSON.stringify(x)}`);
    return eintraege;
  } catch (e) {
    return fail(e.message);
  }
}

function sammeln(argv) {
  let werte;
  try {
    ({ values: werte } = parseArgs({
      args: argv,
      options: { version: { type: 'string' }, vorher: { type: 'string', default: '' }, titel: { type: 'string', default: '' }, punkt: { type: 'string', multiple: true, default: [] } },
      strict: true,
      allowPositionals: false,
    }));
  } catch (e) {
    return fail(`${e.message}\n${AUFRUF}`);
  }
  const version = (werte.version ?? '').trim();
  if (!istVersion(version) || version.startsWith('v')) fail(`Keine gültige Version (erwartet X.Y.Z): "${version}"\n${AUFRUF}`);
  const vorher = werte.vorher.trim();

  let neu;
  try {
    const h = hinweisAusFeldern(werte.titel, werte.punkt);
    neu = h ? { version, ...h } : null;
  } catch (e) {
    return fail(e.message);
  }

  const pfad = join(root, NEUIGKEITEN_DATEI);
  const arbeitsbaum = existsSync(pfad) ? lies(readFileSync(pfad, 'utf8'), `${NEUIGKEITEN_DATEI} (Arbeitsbaum)`) : [];
  console.log(`Arbeitsbaum: ${eintraege(arbeitsbaum.length)} in ${NEUIGKEITEN_DATEI}${existsSync(pfad) ? '' : ' (Datei fehlt)'}`);

  let tag = [];
  if (vorher) {
    const { text, grund } = ausTag(vorher);
    if (text === null) console.log(`Vorheriger Tag: ${grund}, nichts zu übernehmen`);
    else {
      tag = lies(text, `${NEUIGKEITEN_DATEI} in ${vorher}`);
      console.log(`Vorheriger Tag ${vorher}: ${eintraege(tag.length)}`);
    }
  } else console.log('Vorheriger Tag: keiner angegeben, nichts zu übernehmen');

  const { liste, quellen, ersetzt } = zusammenfuehren({ arbeitsbaum, tag, neu });
  if (neu) {
    const art = ersetzt ? `ersetzt den Eintrag aus ${ersetzt === 'tag' ? `Tag ${vorher}` : 'dem Arbeitsbaum'}` : 'neu';
    console.log(`Hinweis für ${version} (${art}): „${neu.titel}“${neu.punkte.map((p) => `\n  - ${p}`).join('')}`);
  } else {
    const vorhanden = quellen.find((q) => q.version === version);
    console.log(`Kein Hinweis angegeben${vorhanden ? ` (Eintrag für ${version} aus ${vorhanden.quelle === 'tag' ? `Tag ${vorher}` : 'dem Arbeitsbaum'} bleibt)` : ''}`);
  }

  writeFileSync(pfad, formatiere(liste));
  const uebersicht = quellen.map((q) => `${q.version} (${{ tag: 'Tag', arbeitsbaum: 'main', hinweis: 'neu' }[q.quelle]})`);
  console.log(`Geschrieben: ${NEUIGKEITEN_DATEI} mit ${eintraege(liste.length, true)}${uebersicht.length ? `: ${uebersicht.join(', ')}` : ''}`);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'sammeln') sammeln(rest);
else fail(AUFRUF);
