/* Druckauftrag für den Typst-Satz (ANLEITUNG §7.7, Typst-Umstieg Phase 1, Entscheidung vom 30.11.2026).
 *
 * Gegenstück zu `BelegDruck` in src-tauri/src/typst_beleg.rs (gleiche Feldnamen, Rust lehnt unbekannte Felder ab).
 * Alle Werte sind fertig formatierter Text (de-DE, echtes Minuszeichen, IBAN in Vierergruppen): die Typst-Vorlagen
 * rechnen und formatieren nichts, sie setzen jeden Wert nur als Text. Darum gibt es hier kein Escaping – ein Wert kann
 * in Typst nie Markup oder Code werden. Geld wird nur hier in Integer-Cent gerechnet (money.ts, dokument.ts).
 *
 * Phase 1: Die App druckt weiter mit LaTeX; `belegDruck` und die Befehle (befehle.ts) sind vorbereitet, aber noch an
 * keiner Stelle der Oberfläche angebunden. Phase 2 ersetzt den Baukasten durch feste Designs mit wenigen Einstellungen
 * (`DruckGestaltung`). Tests: druck.test.ts */
import { ibanFormat } from '../firma';
import { girocodePng, QR_STANDARD_MM } from '../girocode/girocode';
import { formatBetrag } from '../money';
import { betragInWorten } from '../latex/zahl-in-worten';
import {
  HINWEIS_19,
  belegSumme,
  belegTitel,
  datumText,
  eigenbelegGrundText,
  empfaenger,
  gebuchtText,
  gedruckterZahlungsweg,
  istEntwurf,
  leistungLabel,
  leistungText,
  mengeText,
  positionBetrag,
  quittiertText,
  quittungFuer,
  unterschriftDatum,
  zahlungswegText,
  zweckOhneNummer,
  type Belegart,
  type BelegDokument,
} from '../vorlagen/dokument';
import { belegAkzent } from '../vorlagen/farbe';
import { metaStandardLabel } from '../vorlagen/meta';
import { designSchluessel } from '../vorlagen/standard';

/** Version des Datenvertrags (typst_beleg.rs `VERSION`). */
export const DRUCK_VERSION = 1;

export type DruckDesign = 'klassisch' | 'formular';

export const EIGENBELEG_UNTERTITEL = 'Ersatzbeleg für eine Betriebsausgabe ohne Originalbeleg';

export interface DruckFirma {
  name: string;
  inhaber: string;
  strasse: string;
  plz: string;
  ort: string;
  email: string;
  telefon: string;
  web: string;
  steuernummer: string;
  ust_idnr: string;
  bank: string;
  /** in Vierergruppen */
  iban: string;
  bic: string;
}

export interface DruckKunde {
  name: string;
  /** Name in der Anschrift (Quittung ohne Namen: „Barverkauf“) */
  anzeige: string;
  zusatz: string;
  strasse: string;
  /** „PLZ Ort“ */
  ort: string;
  nummer: string;
}

export interface DruckPosition {
  beschreibung: string;
  menge: string;
  einheit: string;
  einzelpreis: string;
  gesamt: string;
  /** Steuersatz („19 %“) bei Regelbesteuerung; '' = keine USt-Spalte */
  ust: string;
}

export interface DruckDokument {
  titel: string;
  /** '' = Entwurf oder ohne Nummer ausgestellt */
  nummer: string;
  nummer_label: string;
  datum: string;
  /** 'YYYY-MM-DD' (Dokumentdatum des PDF) */
  datum_iso: string;
  leistung: string;
  leistung_label: string;
  faellig: string;
  betreff: string;
  storno: boolean;
  firma: DruckFirma;
  kunde: DruckKunde;
  positionen: DruckPosition[];
  summen: { zeilen: { label: string; betrag: string }[]; gesamt: string };
  betrag_in_worten: string;
  steuerhinweis: string;
  zahlung: { quittiert: string; verwendungszweck: string };
  zahlungsweg: '' | 'bar' | 'bank' | 'paypal';
  zahlungsweg_text: string;
  quittung: { fuer: string; buchung_nr: string };
  eigenbeleg: { untertitel: string; grund: string; gebucht_als: string };
  unterschrift: { ort_datum: string };
}

export interface BelegDruckGestaltung {
  /** '#rrggbb', für den Druck abgedunkelt (belegAkzent) */
  akzent: string;
  logo: boolean;
  girocode: boolean;
  girocode_mm: number;
  einleitung: string;
  schlusstext: string;
  fusszeile: string;
}

/** Druckauftrag wie Rust ihn erwartet; Bilder als Bytes (für `invoke` in befehle.ts als Zahlenliste). */
export interface BelegDruck {
  version: number;
  art: Belegart;
  design: DruckDesign;
  entwurf: boolean;
  storniert: boolean;
  gestaltung: BelegDruckGestaltung;
  dokument: DruckDokument;
  logo: Uint8Array | null;
  girocode: Uint8Array | null;
}

/** Einstellungen der festen Designs (Phase 2: Einstellungen › Belege). Texte fehlen ⇒ die des Belegs. */
export interface DruckGestaltung {
  design: string;
  /** Akzentfarbe der App '#rrggbb' (wird wie in Vorschau und LaTeX abgedunkelt) */
  akzent: string;
  logo: boolean;
  girocode: boolean;
  girocodeMm?: number;
  einleitung?: string;
  schlusstext?: string;
  fusszeile?: string;
}

const t = (s: string | null | undefined): string => (s ?? '').trim();

/** Beleg ⇒ Druckauftrag. `logo` = Bytes des Firmenlogos (firmenlogo_lesen), nur gedruckt mit `gestaltung.logo`. */
export function belegDruck(doc: BelegDokument, gestaltung: DruckGestaltung, logo: Uint8Array | null = null): BelegDruck {
  if (doc.blanko) throw new Error('Blanko-Formulare druckt der Typst-Satz noch nicht (Phase 2).');
  const F = doc.firma;
  const emp = empfaenger(doc);
  const summeCent = belegSumme(doc);
  const weg = gedruckterZahlungsweg(doc);
  const regel = doc.ust_modus === 'regel';
  const druckLogo = gestaltung.logo && logo && logo.length ? logo : null;
  const girocode = gestaltung.girocode ? girocodePng(doc) : null;
  return {
    version: DRUCK_VERSION,
    art: doc.art,
    design: designSchluessel(doc.art, gestaltung.design) as DruckDesign,
    entwurf: istEntwurf(doc),
    storniert: doc.storniert,
    gestaltung: {
      akzent: '#' + belegAkzent(gestaltung.akzent).toLowerCase(),
      logo: !!druckLogo,
      girocode: !!girocode,
      girocode_mm: Math.max(18, Math.min(45, Math.round(gestaltung.girocodeMm ?? QR_STANDARD_MM))),
      einleitung: t(gestaltung.einleitung ?? doc.einleitung),
      schlusstext: t(gestaltung.schlusstext ?? doc.schlusstext),
      fusszeile: t(gestaltung.fusszeile),
    },
    dokument: {
      titel: belegTitel(doc),
      nummer: doc.nummer ?? '',
      nummer_label: metaStandardLabel('nr', doc.art),
      datum: datumText(doc.datum),
      datum_iso: doc.datum,
      leistung: leistungText(doc),
      leistung_label: leistungLabel(doc),
      faellig: datumText(doc.faellig_am),
      betreff: t(doc.betreff),
      storno: !!doc.storno_von,
      firma: {
        name: t(F.name),
        inhaber: t(F.inhaber),
        strasse: t(F.strasse),
        plz: t(F.plz),
        ort: t(F.ort),
        email: t(F.email),
        telefon: t(F.telefon),
        web: t(F.web),
        steuernummer: t(F.steuernummer),
        ust_idnr: t(F.ust_idnr),
        bank: t(F.bank),
        iban: F.iban ? ibanFormat(F.iban) : '',
        bic: t(F.bic),
      },
      kunde: {
        name: emp.name,
        anzeige: emp.anzeige,
        zusatz: t(doc.kunde?.zusatz),
        strasse: t(doc.kunde?.strasse),
        ort: emp.ort,
        nummer: emp.nummer,
      },
      positionen: doc.positionen.map((p) => ({
        beschreibung: p.beschreibung.trim(),
        menge: mengeText(p.menge),
        einheit: t(p.einheit),
        einzelpreis: formatBetrag(p.einzelpreis_cent),
        gesamt: formatBetrag(positionBetrag(p)),
        // Positionen haben noch keinen Steuersatz: auch bei Regelbesteuerung keine USt-Spalte (Phase 2)
        ust: '',
      })),
      summen: { zeilen: [], gesamt: formatBetrag(summeCent) },
      betrag_in_worten: betragInWorten(summeCent),
      // der Eigenbeleg ist keine Rechnung: kein Steuerhinweis
      steuerhinweis: !regel && doc.art !== 'eigenbeleg' ? HINWEIS_19 : '',
      zahlung: {
        quittiert: quittiertText(doc),
        verwendungszweck: doc.nummer || (doc.nummer === '' ? zweckOhneNummer(doc) : ''),
      },
      zahlungsweg: weg ?? '',
      zahlungsweg_text: zahlungswegText(weg),
      quittung: { fuer: quittungFuer(doc), buchung_nr: t(doc.buchung_nr) },
      eigenbeleg:
        doc.art === 'eigenbeleg'
          ? { untertitel: EIGENBELEG_UNTERTITEL, grund: eigenbelegGrundText(doc), gebucht_als: gebuchtText(doc) }
          : { untertitel: '', grund: '', gebucht_als: '' },
      unterschrift: { ort_datum: [t(F.ort), unterschriftDatum(doc)].filter(Boolean).join(', ') },
    },
    logo: druckLogo,
    girocode,
  };
}
