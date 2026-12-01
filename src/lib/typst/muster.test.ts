/* Alte Vorlagen (Bausteine, bloecke_json) übersetzt und als Typst-Druckauftrag (ANLEITUNG §7.8).
 * Immer: Jede Übersetzung ergibt einen gültigen Auftrag mit allen Pflichtabschnitten der Art.
 * Mit KLADDY_TYPST_MUSTER=/pfad zusätzlich die Aufträge nach /pfad/auftraege/*.json schreiben; daraus setzt
 * `KLADDY_TYPST_MUSTER=/pfad cargo test muster_pdfs -- --ignored` (typst_beleg/tests.rs) je ein PDF gleichen Namens. */
import { describe, expect, it } from 'vitest';
import { bausteineAusJson, type Baustein } from '../vorlagen/bausteine';
import { BEISPIEL_FIRMA, beispielbeleg, testbeleg } from '../vorlagen/beispiel';
import { ARTEN, type Belegart, type BelegDokument } from '../vorlagen/dokument';
import { PFLICHT_ABSCHNITTE, ausBausteinen } from '../vorlagen/abschnitte';
import { designsFuer, standardVorlage } from '../vorlagen/standard';
import { druckNutzlast } from './befehle';
import { belegDruck } from './druck';

type Fs = { mkdirSync(p: string, o: { recursive: true }): void; writeFileSync(p: string, daten: string): void };
const proc = (globalThis as unknown as { process: { getBuiltinModule(id: string): Fs; env: Record<string, string | undefined> } }).process;
const ZIEL = proc.env.KLADDY_TYPST_MUSTER;

const HEUTE = '2026-11-30';
const NUMMER: Record<Belegart, string> = { rechnung: 'RE-2026-014', angebot: 'AN-2026-003', quittung: 'QU-2026-105', eigenbeleg: 'EB-2026-002' };

/** Eigene Vorlagen, wie sie Nutzer im alten Baukasten gebaut haben (wie in der Fixture kladdy-v0013). */
const ALTE: { name: string; art: Belegart; json: string }[] = [
  {
    name: 'alt-quittungsblock',
    art: 'quittung',
    json: '[{"typ":"rahmen","linie":"gestrichelt"},{"typ":"firmenblock","logo":false,"versal":true,"text":"{strasse} · {plz} {ort}\\nSteuernr. {steuernummer}\\n{telefon}\\n{email}"},{"typ":"titel","versal":true},{"typ":"quittung_felder","stil":"formular","worte":false},{"typ":"steuerhinweis"},{"typ":"text","text":"Danke für Ihren Einkauf!"},{"typ":"unterschrift"}]',
  },
  {
    name: 'alt-rechnung-mit-gruss',
    art: 'rechnung',
    json: '[{"typ":"kopf","logo":true},{"typ":"absenderzeile"},{"typ":"anschrift_meta"},{"typ":"titel"},{"typ":"betreff","text":"Betreff: {betreff}"},{"typ":"text","text":"Hallo {kunde},\\n{einleitung}"},{"typ":"positionen"},{"typ":"summe"},{"typ":"steuerhinweis"},{"typ":"zahlung","text":"Zahlbar bis {faellig}.","qr":false},{"typ":"text","text":"<b>Wichtig:</b> Termine bitte 24 h vorher absagen."},{"typ":"gruss","text":"Viele Grüße\\n{inhaber}"},{"typ":"datenschutz","aus":true},{"typ":"fusszeile"}]',
  },
  { name: 'alt-rechnung-minimal', art: 'rechnung', json: '[{"typ":"kopf","logo":true},{"typ":"positionen"},{"typ":"fuss","text":"Danke & Gruß"}]' },
  { name: 'alt-quittung-nur-titel', art: 'quittung', json: '[{"typ":"titel"}]' },
  {
    name: 'alt-eigenbeleg-umsortiert',
    art: 'eigenbeleg',
    json: '[{"typ":"titel"},{"typ":"text","text":"Parkgebühr ohne Beleg, Automat defekt."},{"typ":"eigenbeleg_felder","worte":true},{"typ":"unterschrift"}]',
  },
  {
    name: 'alt-angebot-mit-gueltigkeit',
    art: 'angebot',
    json: '[{"typ":"kopf","logo":false},{"typ":"anschrift_meta"},{"typ":"titel"},{"typ":"betreff"},{"typ":"text","text":"{einleitung}"},{"typ":"positionen"},{"typ":"summe"},{"typ":"betrag_worte"},{"typ":"text","text":"Dieses Angebot gilt bis {faellig}."},{"typ":"gruss"},{"typ":"fusszeile"}]',
  },
];

/** Rechnung und Quittung mit den Testdaten (Sonderzeichen, Kunde), Angebot und Eigenbeleg mit dem Beispielbeleg der Art */
const dokument = (art: Belegart): BelegDokument => ({
  ...(art === 'rechnung' || art === 'quittung' ? testbeleg(art, BEISPIEL_FIRMA, 'klein', HEUTE) : beispielbeleg(art, BEISPIEL_FIRMA, 'klein', HEUTE)),
  nummer: NUMMER[art],
});

/** alle Fälle: die mitgelieferten alten Designs und die eigenen Vorlagen oben */
const faelle = (): { name: string; art: Belegart; bausteine: Baustein[] }[] => [
  ...(Object.keys(ARTEN) as Belegart[]).flatMap((art) =>
    designsFuer(art).map((d) => ({ name: `alt-standard-${art}-${d.schluessel}`, art, bausteine: standardVorlage(art, d.schluessel) })),
  ),
  ...ALTE.map((a) => ({ name: a.name, art: a.art, bausteine: bausteineAusJson(a.json) })),
];

describe('alte Vorlagen als Typst-Auftrag', () => {
  it.each(faelle())('$name: gültig, Pflichtabschnitte gedruckt', ({ art, bausteine, name }) => {
    const vorlage = ausBausteinen(art, bausteine);
    const d = belegDruck(dokument(art), vorlage, { akzent: '#5052c5' });
    expect(d.entwurf).toBe(false);
    const typen = d.abschnitte.map((a) => a.typ);
    for (const p of PFLICHT_ABSCHNITTE[art]) expect(typen).toContain(p);
    expect(new Set(typen.filter((t) => t !== 'freitext')).size).toBe(typen.filter((t) => t !== 'freitext').length);
    if (ZIEL) {
      const fs = proc.getBuiltinModule('node:fs');
      fs.mkdirSync(`${ZIEL}/auftraege`, { recursive: true });
      fs.writeFileSync(`${ZIEL}/auftraege/${name}.json`, JSON.stringify(druckNutzlast(d), null, 2) + '\n');
    }
  });

  it('Quittungsblock (Rahmen + Firmenkopf in Versalien) wird Design „Formular“', () => {
    const v = ausBausteinen('quittung', bausteineAusJson(ALTE[0].json));
    expect(v.design).toBe('formular');
    expect(belegDruck(dokument('quittung'), v, { akzent: '#5052c5' }).design).toBe('formular');
  });
});
