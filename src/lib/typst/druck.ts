/* Druckauftrag für den Typst-Satz (ANLEITUNG §7.7 und §7.8, Entscheidung vom 30.11.2026).
 *
 * Gegenstück zu `BelegDruck` in src-tauri/src/typst_beleg.rs (gleiche Feldnamen, Rust lehnt unbekannte Felder ab).
 * Alle Werte sind fertig formatierter Text (de-DE, echtes Minuszeichen, IBAN in Vierergruppen): die Typst-Vorlagen
 * rechnen und formatieren nichts, sie setzen jeden Wert nur als Text. Darum gibt es hier kein Escaping: ein Wert kann
 * in Typst nie Markup oder Code werden. Geld wird nur hier in Integer-Cent gerechnet (money.ts, dokument.ts).
 *
 * Version 2: Die Vorlage (`BelegVorlage`, vorlagen/abschnitte.ts) kommt als geordnete Liste der sichtbaren Abschnitte.
 * Platzhalter in deren Texten werden hier aufgelöst (`ersetzteZeilen`), Formatierung (fett, kursiv, unterstrichen)
 * geht als Schalter je Textteil mit. Tests: druck.test.ts */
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
  ersetzen,
  gebuchtText,
  gedruckterZahlungsweg,
  istEntwurf,
  leistungLabel,
  leistungText,
  luecken,
  mengeText,
  platzhalterWerte,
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
import { ABSCHNITTE, abschnittErlaubt, normalisieren, type AbschnittTyp, type BelegVorlage } from '../vorlagen/abschnitte';
import { ersetzteZeilen } from '../vorlagen/formatierung';
import { metaStandardLabel } from '../vorlagen/meta';
import { designSchluessel } from '../vorlagen/standard';
import { heute } from '../zeitraum';

/** Version des Datenvertrags (typst_beleg.rs `VERSION`). */
export const DRUCK_VERSION = 2;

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
  girocode_mm: number;
  fusszeile: string;
}

/** Ein Stück aufgelöster Text (typst_beleg.rs `Lauf`). */
export interface DruckLauf {
  text: string;
  fett: boolean;
  kursiv: boolean;
  unterstrichen: boolean;
  /** fehlende Nummer im Entwurf: grau „Entwurf“ */
  entwurf: boolean;
  /** Blanko-Formular: Platzhalter mit einem Wert des Belegs wird eine kurze Schreiblinie (`text` leer) */
  luecke: boolean;
}

/** Ein sichtbarer Abschnitt (typst_beleg.rs `Abschnitt`). */
export interface DruckAbschnitt {
  typ: AbschnittTyp;
  text: DruckLauf[];
  girocode: boolean;
}

/** Druckauftrag wie Rust ihn erwartet; Bilder als Bytes (für `invoke` in befehle.ts als Zahlenliste). */
export interface BelegDruck {
  version: number;
  art: Belegart;
  design: DruckDesign;
  entwurf: boolean;
  storniert: boolean;
  /** Blanko-Formular zum Ausfüllen von Hand: Schreiblinien statt Werten, kein Wasserzeichen, nie abgelegt */
  blanko: boolean;
  gestaltung: BelegDruckGestaltung;
  abschnitte: DruckAbschnitt[];
  dokument: DruckDokument;
  logo: Uint8Array | null;
  girocode: Uint8Array | null;
}

/** Was nicht in der Vorlage steht: Akzentfarbe der App (gilt, wenn die Vorlage keine eigene hat), Logo-Bytes
 *  (firmenlogo_lesen), Größe des GiroCodes. */
export interface DruckOptionen {
  /** '#rrggbb' (wird wie in Vorschau und LaTeX abgedunkelt) */
  akzent: string;
  logo?: Uint8Array | null;
  girocodeMm?: number;
  /** 'YYYY-MM-DD': Dokumentdatum des PDF beim Blanko-Formular (hat kein Belegdatum); fehlt ⇒ heute */
  heute?: string;
}

const t = (s: string | null | undefined): string => (s ?? '').trim();

/** Zahlungsaufforderung ohne Fälligkeit: „ bis zum {faellig}“ entfällt (wie bisher im Satz). */
const OHNE_FAELLIG = / bis zum \{faellig\}/g;

/**
 * Sichtbare Abschnitte der Vorlage mit aufgelösten Texten, in Druckreihenfolge. Ausgeschaltete und für die Art nicht
 * vorgesehene Abschnitte fehlen; Texte, die leer aufgelöst werden (z. B. Betreff ohne Betreff), auch. Die Zahlung
 * steht nur auf Rechnungen, nie auf einem Storno; ihr Text darf leer sein (dann nur Bankverbindung).
 */
export function druckAbschnitte(doc: BelegDokument, vorlage: Pick<BelegVorlage, 'abschnitte'>): DruckAbschnitt[] {
  const werte = platzhalterWerte(doc);
  const lk = luecken(doc);
  const entwurf = doc.nummer == null;
  const out: DruckAbschnitt[] = [];
  for (const a of normalisieren(doc.art, vorlage.abschnitte)) {
    if (!a.an || !abschnittErlaubt(doc.art, a.typ)) continue;
    if (a.typ === 'zahlung' && (doc.art !== 'rechnung' || doc.storno_von)) continue;
    let text: DruckLauf[] = [];
    if (ABSCHNITTE[a.typ].text) {
      let markup = a.text ?? '';
      if (a.typ === 'zahlung' && !werte.faellig) markup = markup.replace(OHNE_FAELLIG, '');
      const zeilen = ersetzteZeilen(markup, werte, lk, entwurf);
      if (!zeilen && a.typ !== 'zahlung') continue;
      text = (zeilen ?? []).flatMap((zeile, i) => [
        ...(i > 0 ? [{ text: '\n', fett: false, kursiv: false, unterstrichen: false, entwurf: false, luecke: false }] : []),
        ...zeile.map((s) => ({ text: s.text, fett: s.fett, kursiv: s.kursiv, unterstrichen: s.unterstrichen, entwurf: s.entwurf, luecke: !!s.luecke })),
      ]);
    }
    // Blanko-Formular: kein GiroCode (es gibt keinen Betrag)
    out.push({ typ: a.typ, text, girocode: a.typ === 'zahlung' && !!a.girocode && !doc.blanko });
  }
  return out;
}

/** Beleg mit Vorlage ⇒ Druckauftrag. Das Logo wird nur mit `vorlage.gestaltung.logo` und vorhandenen Bytes gedruckt,
 *  der GiroCode nur mit eingeschaltetem GiroCode im Abschnitt „Zahlung“ auf offenen Rechnungen. */
export function belegDruck(doc: BelegDokument, vorlage: BelegVorlage, optionen: DruckOptionen): BelegDruck {
  const d = belegDruckVoll(doc, vorlage, optionen);
  return doc.blanko ? blankoDruck(d, optionen.heute ?? heute()) : d;
}

/**
 * Blanko-Formular (Vorlagen-Seite, §7.8 Phase 2b): Firmendaten, Titel, Steuerhinweis und Texte bleiben, alle Werte des
 * Belegs sind leer; die Designs drucken an ihrer Stelle Schreiblinien (`blanko`). Kein Wasserzeichen, keine Nummer,
 * kein GiroCode. Dokumentdatum des PDF = heute (das Formular hat kein Belegdatum).
 */
function blankoDruck(d: BelegDruck, heuteIso: string): BelegDruck {
  const k = d.dokument;
  return {
    ...d,
    blanko: true,
    entwurf: false,
    storniert: false,
    girocode: null,
    dokument: {
      ...k,
      nummer: '',
      datum: '',
      datum_iso: heuteIso,
      leistung: '',
      faellig: '',
      betreff: '',
      storno: false,
      kunde: { name: '', anzeige: '', zusatz: '', strasse: '', ort: '', nummer: '' },
      positionen: [],
      summen: { zeilen: [], gesamt: '' },
      betrag_in_worten: '',
      zahlung: { quittiert: '', verwendungszweck: '' },
      zahlungsweg: '',
      zahlungsweg_text: '',
      quittung: { fuer: '', buchung_nr: '' },
      eigenbeleg: { ...k.eigenbeleg, grund: '', gebucht_als: '' },
      unterschrift: { ort_datum: '' },
    },
  };
}

function belegDruckVoll(doc: BelegDokument, vorlage: BelegVorlage, optionen: DruckOptionen): BelegDruck {
  const F = doc.firma;
  const emp = empfaenger(doc);
  const summeCent = belegSumme(doc);
  const weg = gedruckterZahlungsweg(doc);
  const regel = doc.ust_modus === 'regel';
  const logo = optionen.logo;
  const druckLogo = vorlage.gestaltung.logo && logo && logo.length ? logo : null;
  const abschnitte = druckAbschnitte(doc, vorlage);
  // druckAbschnitte lässt die Zahlung auf anderen Arten und auf dem Storno schon weg
  const girocode = abschnitte.some((a) => a.typ === 'zahlung' && a.girocode) ? girocodePng(doc) : null;
  return {
    version: DRUCK_VERSION,
    art: doc.art,
    design: designSchluessel(doc.art, vorlage.design) as DruckDesign,
    entwurf: istEntwurf(doc),
    storniert: doc.storniert,
    blanko: false,
    gestaltung: {
      akzent: '#' + belegAkzent(vorlage.gestaltung.akzent ?? optionen.akzent).toLowerCase(),
      logo: !!druckLogo,
      girocode_mm: Math.max(18, Math.min(45, Math.round(optionen.girocodeMm ?? QR_STANDARD_MM))),
      fusszeile: ersetzen(t(vorlage.gestaltung.fusszeile), platzhalterWerte(doc), doc.nummer == null),
    },
    abschnitte,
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
