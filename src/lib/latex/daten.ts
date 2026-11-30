/* daten.tex erzeugen (ANLEITUNG §7.1, §7.4): alle Werte eines Belegs als LaTeX-Makros, jedes immer definiert
 * (leer, wenn nicht vorhanden). Jeder Nutzerwert läuft durch escape.ts; Beträge sind fertig formatiert (`1.234,50\,€`).
 * Werte und Layout bleiben getrennt: main.tex (vorlage.ts) enthält keine Daten des Belegs, nur diese Makros.
 *
 * Zusätzlich zu §7.4 (für die Bausteine): \KundeAnzeige (Name, Quittung ohne Namen „Barverkauf“),
 * \KundeAdresseEinzeilig, \FirmaPLZ, \FirmaStadt, \LeistungsdatumLabel, \Zahlungsziel, \AnzahlPositionen,
 * \QuittungFuer, \Quittiert, \EigenbelegGrund, \GebuchtAls, \UnterschriftDatum, \Storniert (1 oder leer),
 * \Entwurf (1 = Entwurf, nummer null – leer auch bei einem ohne Nummer ausgestellten Beleg, dessen \Nummer leer ist),
 * \Verwendungszweck (Nummer, ohne Nummer ausgestellt Kunde und Belegdatum, im Entwurf leer),
 * \ZahlungswegKurz (bar, bank, paypal oder leer – für die Ankreuzfelder der Quittung „Formular“),
 * \GiroCode (`girocode.png` bei offener Rechnung mit gültigen EPC-Daten, sonst leer; die Datei liefert belegAssets).
 * \DatumLang, \LeistungsdatumLang, \FaelligLang: dieselben Daten ausgeschrieben („21. November 2026“) für die Belegdaten.
 * \LogoDatei ist `logo.png`, wenn der Beleg ein Firmenlogo hat (`doc.logo`), sonst leer (§7.4).
 * Tests: latex.test.ts */
import { formatBetrag } from '../money';
import { ibanFormat } from '../firma';
import { LOGO_TEX_DATEI } from '../firmenlogo';
import { girocodeDatei } from '../girocode/girocode';
import {
  ARTEN,
  HINWEIS_19,
  belegSumme,
  belegTitel,
  datumLang,
  datumText,
  eigenbelegGrundText,
  empfaenger,
  ersetzen,
  gebuchtText,
  gedruckterZahlungsweg,
  istEntwurf,
  leistungLabel,
  leistungText,
  mengeText,
  platzhalterWerte,
  positionBetrag,
  quittiertText,
  quittungFuer,
  unterschriftDatum,
  zahlungswegText,
  zweckOhneNummer,
  type BelegDokument,
} from '../vorlagen/dokument';
import { betragInWorten } from './zahl-in-worten';
import { betragLatex, escapeLatex } from './escape';

/** Einzeiliger Wert (Namen, Nummern, Adressteile): Umbrüche werden Leerzeichen, damit er auch in Tabellenzellen passt. */
const e1 = (s: string | null | undefined) => escapeLatex(s, { umbruch: 'einzeilig' });
/** Mehrzeiliger Text (Einleitung, Schlusstext …): Umbrüche ⇒ `\\{}`. */
const em = (s: string | null | undefined) => escapeLatex(s);

/** Reihenfolge wie §7.4, danach die Zusätze. */
export const MAKRO_NAMEN = [
  'Belegart', 'Nummer', 'Datum', 'Leistungsdatum', 'Faellig',
  'Firma', 'FirmaInhaber', 'FirmaStrasse', 'FirmaOrt', 'FirmaEmail', 'FirmaTelefon', 'FirmaWeb', 'Steuernummer', 'Bank', 'IBAN', 'BIC', 'LogoDatei',
  'KundeName', 'KundeZusatz', 'KundeStrasse', 'KundeOrt', 'Kundennummer',
  'Betreff', 'Einleitung', 'Positionen', 'Gesamt', 'BetragInWorten', 'Zahlungsart', 'Steuerhinweis', 'Zahlungshinweis',
  'Schlusstext', 'Gruss',
  'KundeAnzeige', 'KundeAdresseEinzeilig', 'FirmaPLZ', 'FirmaStadt', 'LeistungsdatumLabel', 'Zahlungsziel', 'AnzahlPositionen',
  'QuittungFuer', 'Quittiert', 'EigenbelegGrund', 'GebuchtAls', 'BuchungsNr', 'UnterschriftDatum', 'Storniert', 'GiroCode',
  'ZahlungswegKurz', 'DatumLang', 'LeistungsdatumLang', 'FaelligLang', 'Entwurf', 'Verwendungszweck',
] as const;

export type MakroName = (typeof MAKRO_NAMEN)[number];

/** Folge von \Position{Nr}{Beschreibung}{Menge}{Einheit}{Einzelpreis}{Gesamt} (§7.4). */
export function positionenTex(doc: Pick<BelegDokument, 'positionen'>): string {
  return doc.positionen
    .map((p, i) =>
      `  \\Position{${i + 1}}{${escapeLatex(p.beschreibung, { umbruch: 'newline' })}}{${mengeText(p.menge)}}{${e1(p.einheit)}}` +
      `{${betragLatex(p.einzelpreis_cent)}}{${betragLatex(positionBetrag(p))}}%`,
    )
    .join('\n');
}

/** Werte aller Makros (schon LaTeX, also escaped). */
export function makroWerte(doc: BelegDokument): Record<MakroName, string> {
  const F = doc.firma;
  const k = doc.kunde;
  const emp = empfaenger(doc);
  const s = belegSumme(doc);
  const werte = platzhalterWerte(doc);
  const rechnungOffen = doc.art === 'rechnung' && !doc.quittiert;
  const firmaOrt = [F.plz.trim(), F.ort.trim()].filter(Boolean).join(' ');
  return {
    Belegart: e1(belegTitel(doc)),
    Nummer: e1(doc.nummer),
    Datum: e1(datumText(doc.datum)),
    Leistungsdatum: e1(leistungText(doc)),
    Faellig: e1(datumText(doc.faellig_am)),
    Firma: e1(F.name),
    FirmaInhaber: e1(F.inhaber),
    FirmaStrasse: e1(F.strasse),
    FirmaOrt: e1(firmaOrt),
    FirmaEmail: e1(F.email),
    FirmaTelefon: e1(F.telefon),
    FirmaWeb: e1(F.web),
    Steuernummer: e1(F.steuernummer),
    Bank: e1(F.bank),
    IBAN: e1(F.iban ? ibanFormat(F.iban) : ''),
    BIC: e1(F.bic),
    // fester Dateiname (kein Nutzerwert); belegTex setzt ihn nur mit den Bytes des Logos, belegAssets liefert die Datei
    LogoDatei: doc.logo ? LOGO_TEX_DATEI : '',
    KundeName: e1(k?.name),
    KundeZusatz: e1(k?.zusatz),
    KundeStrasse: e1(k?.strasse),
    KundeOrt: e1(emp.ort),
    Kundennummer: e1(emp.nummer),
    Betreff: em(doc.betreff),
    Einleitung: em(doc.einleitung),
    Positionen: positionenTex(doc),
    Gesamt: betragLatex(s),
    BetragInWorten: e1(betragInWorten(s)),
    Zahlungsart: e1(zahlungswegText(doc.quittiert?.zahlungsweg ?? doc.zahlungsweg)),
    Steuerhinweis: doc.ust_modus === 'klein' ? e1(HINWEIS_19) : '',
    Zahlungshinweis: rechnungOffen
      ? em(ersetzen('Bitte überweisen Sie den Betrag bis zum {faellig} unter Angabe der Rechnungsnummer.', werte))
      : '',
    Schlusstext: em(doc.schlusstext),
    Gruss: em(ersetzen('Mit freundlichen Grüßen\n{inhaber}', werte, doc.nummer == null)),
    KundeAnzeige: e1(emp.anzeige),
    KundeAdresseEinzeilig: e1(emp.zeilen.join(', ')),
    FirmaPLZ: e1(F.plz),
    FirmaStadt: e1(F.ort),
    LeistungsdatumLabel: e1(leistungLabel(doc)),
    Zahlungsziel: e1(werte.zahlungsziel),
    AnzahlPositionen: String(doc.positionen.length),
    QuittungFuer: em(quittungFuer(doc)),
    Quittiert: e1(quittiertText(doc)),
    EigenbelegGrund: e1(eigenbelegGrundText(doc)),
    GebuchtAls: e1(gebuchtText(doc)),
    BuchungsNr: e1(doc.buchung_nr ?? ''),
    UnterschriftDatum: e1(unterschriftDatum(doc)),
    Storniert: doc.storniert ? '1' : '',
    // fester Schalter (kein Nutzerwert): Wasserzeichen ENTWURF und graues „Entwurf“ statt der Nummer
    Entwurf: istEntwurf(doc) ? '1' : '',
    Verwendungszweck: e1(doc.nummer || (doc.nummer === '' ? zweckOhneNummer(doc) : '')),
    // fester Dateiname (kein Nutzerwert); belegAssets liefert die Datei, sobald main.tex sie einbindet
    GiroCode: girocodeDatei(doc),
    // fester Schlüssel (kein Nutzerwert): welches Kästchen angekreuzt wird
    ZahlungswegKurz: gedruckterZahlungsweg(doc) ?? '',
    // Belegdaten mit Datumsformat „lang“ (Baustein „Anschrift & Belegdaten“, meta.ts): „21. November 2026“
    DatumLang: e1(datumLang(doc.datum)),
    LeistungsdatumLang: e1(leistungText(doc, 'lang')),
    FaelligLang: e1(datumLang(doc.faellig_am)),
  };
}

/** Inhalt von daten.tex. */
export function datenTex(doc: BelegDokument): string {
  const w = makroWerte(doc);
  const zeilen = MAKRO_NAMEN.map((n) =>
    n === 'Positionen'
      ? w.Positionen
        ? `\\newcommand{\\Positionen}{%\n${w.Positionen}\n}`
        : '\\newcommand{\\Positionen}{}'
      : `\\newcommand{\\${n}}{${w[n]}}`,
  );
  return `% automatisch erzeugt – nicht bearbeiten (Kladdy, ${ARTEN[doc.art].label}, Summe ${formatBetrag(belegSumme(doc), { waehrung: false })})\n${zeilen.join('\n')}\n`;
}
