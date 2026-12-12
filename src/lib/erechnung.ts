/* E-Rechnung (XML) lesbar zeigen (§2.4, §6.6 Dokument-Vorschau, Entscheidung vom 12.12.2026) – reine Logik.
 * Liest die Kernangaben aus den beiden Syntaxen der EN 16931:
 * - UBL (`Invoice` / `CreditNote`, XRechnung UBL)
 * - UN/CEFACT CII (`CrossIndustryInvoice`, XRechnung CII, ZUGFeRD/Factur-X-XML)
 * Absender, Empfänger, Rechnungsnummer, Datum, Fälligkeit, Netto/Steuer/Gesamt/Zahlbetrag, Positionen.
 * Geparst wird im Webview mit DOMParser (kein eval, keine externen Entitäten); diese Datei arbeitet nur auf einer
 * kleinen Element-Schnittstelle (passt zu DOM-Elementen), damit sie ohne DOM testbar ist (erechnung.test.ts).
 * Beträge als Ganzzahl-Cent aus dem Dezimaltext, nie über Float. Nur Anzeige, nichts wird gespeichert. */
import { formatBetrag } from './money';

/** Was von einem DOM-Element gebraucht wird. */
export interface XmlElement {
  readonly localName: string;
  readonly children: ArrayLike<XmlElement>;
  readonly textContent: string | null;
  getAttribute(name: string): string | null;
}

export interface ERechnungPosition {
  text: string;
  /** Menge als Text, z. B. „2“ bzw. „1,5“ */
  menge: string | null;
  einheit: string | null;
  /** Zeilenbetrag (netto) in Cent */
  betrag_cent: number | null;
}

export interface ERechnung {
  /** z. B. „XRechnung (UBL)“, „ZUGFeRD / Factur-X“ */
  format: string;
  /** „Rechnung“, „Gutschrift“, … */
  art: string;
  nummer: string | null;
  /** 'YYYY-MM-DD' */
  datum: string | null;
  faellig: string | null;
  absender: string | null;
  empfaenger: string | null;
  waehrung: string;
  netto_cent: number | null;
  steuer_cent: number | null;
  gesamt_cent: number | null;
  /** zu zahlen (nach Anzahlungen); null, wenn gleich Gesamt oder nicht angegeben */
  zahlbetrag_cent: number | null;
  positionen: ERechnungPosition[];
}

/* ---------- Baum-Hilfen (nur nach localName, Namensräume egal) ---------- */

const kinder = (e: XmlElement | null | undefined): XmlElement[] => (e ? Array.from(e.children) : []);

/** Erstes direktes Kind mit diesem Namen. */
const kind = (e: XmlElement | null | undefined, name: string): XmlElement | null => kinder(e).find((k) => k.localName === name) ?? null;

/** Pfad aus direkten Kindern, z. B. ['AccountingSupplierParty', 'Party', 'PartyName', 'Name']. */
function pfad(e: XmlElement | null | undefined, ...namen: string[]): XmlElement | null {
  let akt: XmlElement | null = e ?? null;
  for (const n of namen) {
    akt = kind(akt, n);
    if (!akt) return null;
  }
  return akt;
}

const text = (e: XmlElement | null | undefined): string | null => {
  const t = e?.textContent?.replace(/\s+/g, ' ').trim();
  return t ? t : null;
};

const textPfad = (e: XmlElement | null | undefined, ...namen: string[]): string | null => text(pfad(e, ...namen));

/* ---------- Werte ---------- */

/** Dezimaltext der E-Rechnung („1234.5“, „-3.00“, „0.125“) ⇒ Cent, kaufmännisch gerundet; null wenn unlesbar. */
export function dezimalZuCent(s: string | null | undefined): number | null {
  const t = (s ?? '').trim();
  const m = /^([+-]?)(\d+)(?:\.(\d*))?$/.exec(t) ?? /^([+-]?)()\.(\d+)$/.exec(t);
  if (!m) return null;
  const [, vz, ganz, nach = ''] = m;
  const cent2 = (nach + '00').slice(0, 2);
  let wert = Number((ganz || '0') + cent2);
  if (nach.length > 2 && Number(nach[2]) >= 5) wert += 1;
  if (!Number.isSafeInteger(wert)) return null;
  return vz === '-' && wert !== 0 ? -wert : wert;
}

/** Menge „2.000“ ⇒ „2“, „1.5“ ⇒ „1,5“ (Anzeige de-DE, ohne Rechnen). */
export function mengeText(s: string | null | undefined): string | null {
  const t = (s ?? '').trim();
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(t);
  if (!m) return t || null;
  const [, vz, ganz, nach = ''] = m;
  const rest = nach.replace(/0+$/, '');
  return `${vz === '-' ? '−' : ''}${ganz.replace(/^0+(?=\d)/, '')}${rest ? `,${rest}` : ''}`;
}

/** Datum: UBL „2026-09-12“, CII Format 102 „20260912“ ⇒ 'YYYY-MM-DD'. */
export function datumLesen(s: string | null | undefined): string | null {
  const t = (s ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(t);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Häufige Einheiten (UN/ECE Rec. 20) ⇒ deutsch; sonst der Code. */
const EINHEITEN: Readonly<Record<string, string>> = {
  C62: 'Stk.',
  H87: 'Stk.',
  XPP: 'Stk.',
  EA: 'Stk.',
  HUR: 'Std.',
  MIN: 'Min.',
  DAY: 'Tag',
  WEE: 'Woche',
  MON: 'Monat',
  ANN: 'Jahr',
  KGM: 'kg',
  GRM: 'g',
  MTR: 'm',
  MTK: 'm²',
  MTQ: 'm³',
  LTR: 'l',
  KMT: 'km',
  KWH: 'kWh',
  LS: 'pauschal',
  SET: 'Satz',
  PR: 'Paar',
};

export const einheitText = (code: string | null | undefined): string | null => {
  const c = (code ?? '').trim();
  return c ? (EINHEITEN[c.toUpperCase()] ?? c) : null;
};

/** Art nach UNTDID 1001 (häufige Codes). */
const ARTEN: Readonly<Record<string, string>> = {
  '380': 'Rechnung',
  '381': 'Gutschrift',
  '383': 'Belastungsanzeige',
  '384': 'Korrigierte Rechnung',
  '386': 'Vorauszahlungsrechnung',
  '389': 'Gutschrift (Selbstfakturierung)',
  '326': 'Teilrechnung',
  '875': 'Teilrechnung (Bau)',
  '876': 'Teilschlussrechnung (Bau)',
  '877': 'Schlussrechnung (Bau)',
};

const artText = (code: string | null, standard: string): string => (code ? (ARTEN[code] ?? standard) : standard);

/** Betrag mit Währung: EUR wie überall („1.234,56 €“, echtes Minus), andere mit Code („12,00 USD“). */
export function eBetrag(cent: number | null, waehrung: string): string {
  if (cent == null) return '—';
  if (!waehrung || waehrung.toUpperCase() === 'EUR') return formatBetrag(cent);
  return `${formatBetrag(cent, { waehrung: false })} ${waehrung.toUpperCase()}`;
}

/** Betrag eines Elements – bei mehreren gleichnamigen (CII: TaxTotalAmount je Währung) das in `waehrung`. */
function betragAus(e: XmlElement | null | undefined, name: string, waehrung: string): number | null {
  const alle = kinder(e).filter((k) => k.localName === name);
  const passend = alle.find((k) => (k.getAttribute('currencyID') ?? waehrung).toUpperCase() === waehrung.toUpperCase()) ?? alle[0];
  return passend ? dezimalZuCent(text(passend)) : null;
}

const formatName = (kennung: string | null, syntax: 'UBL' | 'CII'): string => {
  const k = (kennung ?? '').toLowerCase();
  if (k.includes('xrechnung')) return `XRechnung (${syntax})`;
  if (k.includes('factur-x') || k.includes('zugferd')) return 'ZUGFeRD / Factur-X';
  return `E-Rechnung (${syntax})`;
};

const zahlbetrag = (zahl: number | null, gesamt: number | null): number | null => (zahl != null && zahl !== gesamt ? zahl : null);

/* ---------- UBL ---------- */

function ublPartei(root: XmlElement, rolle: 'AccountingSupplierParty' | 'AccountingCustomerParty'): string | null {
  const partei = pfad(root, rolle, 'Party');
  return textPfad(partei, 'PartyLegalEntity', 'RegistrationName') ?? textPfad(partei, 'PartyName', 'Name');
}

function ubl(root: XmlElement): ERechnung {
  const gutschrift = root.localName === 'CreditNote';
  const waehrung = textPfad(root, 'DocumentCurrencyCode') ?? 'EUR';
  const summen = kind(root, 'LegalMonetaryTotal');
  const steuern = kinder(root).filter((k) => k.localName === 'TaxTotal');
  const steuer = steuern.map((t) => betragAus(t, 'TaxAmount', waehrung)).find((v) => v != null) ?? null;
  const gesamt = betragAus(summen, 'TaxInclusiveAmount', waehrung);
  const zeile = gutschrift ? 'CreditNoteLine' : 'InvoiceLine';
  const mengeName = gutschrift ? 'CreditedQuantity' : 'InvoicedQuantity';
  const positionen = kinder(root)
    .filter((k) => k.localName === zeile)
    .map((z): ERechnungPosition => {
      const menge = kind(z, mengeName);
      return {
        text: textPfad(z, 'Item', 'Name') ?? textPfad(z, 'Item', 'Description') ?? textPfad(z, 'Note') ?? '—',
        menge: mengeText(text(menge)),
        einheit: einheitText(menge?.getAttribute('unitCode')),
        betrag_cent: betragAus(z, 'LineExtensionAmount', waehrung),
      };
    });
  const typCode = textPfad(root, gutschrift ? 'CreditNoteTypeCode' : 'InvoiceTypeCode');
  return {
    format: formatName(textPfad(root, 'CustomizationID'), 'UBL'),
    art: artText(typCode, gutschrift ? 'Gutschrift' : 'Rechnung'),
    nummer: textPfad(root, 'ID'),
    datum: datumLesen(textPfad(root, 'IssueDate')),
    faellig: datumLesen(textPfad(root, 'DueDate') ?? textPfad(root, 'PaymentMeans', 'PaymentDueDate')),
    absender: ublPartei(root, 'AccountingSupplierParty'),
    empfaenger: ublPartei(root, 'AccountingCustomerParty'),
    waehrung,
    netto_cent: betragAus(summen, 'TaxExclusiveAmount', waehrung),
    steuer_cent: steuer,
    gesamt_cent: gesamt,
    zahlbetrag_cent: zahlbetrag(betragAus(summen, 'PayableAmount', waehrung), gesamt),
    positionen,
  };
}

/* ---------- CII (ZUGFeRD / Factur-X / XRechnung CII) ---------- */

function cii(root: XmlElement): ERechnung {
  const dok = kind(root, 'ExchangedDocument');
  const handel = kind(root, 'SupplyChainTradeTransaction');
  const vereinbarung = kind(handel, 'ApplicableHeaderTradeAgreement');
  const abrechnung = kind(handel, 'ApplicableHeaderTradeSettlement');
  const waehrung = textPfad(abrechnung, 'InvoiceCurrencyCode') ?? 'EUR';
  const summen = kind(abrechnung, 'SpecifiedTradeSettlementHeaderMonetarySummation');
  const gesamt = betragAus(summen, 'GrandTotalAmount', waehrung);
  const positionen = kinder(handel)
    .filter((k) => k.localName === 'IncludedSupplyChainTradeLineItem')
    .map((z): ERechnungPosition => {
      const menge = pfad(z, 'SpecifiedLineTradeDelivery', 'BilledQuantity');
      return {
        text: textPfad(z, 'SpecifiedTradeProduct', 'Name') ?? textPfad(z, 'SpecifiedTradeProduct', 'Description') ?? '—',
        menge: mengeText(text(menge)),
        einheit: einheitText(menge?.getAttribute('unitCode')),
        betrag_cent: betragAus(
          pfad(z, 'SpecifiedLineTradeSettlement', 'SpecifiedTradeSettlementLineMonetarySummation'),
          'LineTotalAmount',
          waehrung,
        ),
      };
    });
  const faellig = kinder(abrechnung)
    .filter((k) => k.localName === 'SpecifiedTradePaymentTerms')
    .map((t) => datumLesen(textPfad(t, 'DueDateDateTime', 'DateTimeString')))
    .find((d) => d != null);
  return {
    format: formatName(textPfad(root, 'ExchangedDocumentContext', 'GuidelineSpecifiedDocumentContextParameter', 'ID'), 'CII'),
    art: artText(textPfad(dok, 'TypeCode'), 'Rechnung'),
    nummer: textPfad(dok, 'ID'),
    datum: datumLesen(textPfad(dok, 'IssueDateTime', 'DateTimeString')),
    faellig: faellig ?? null,
    absender: textPfad(vereinbarung, 'SellerTradeParty', 'Name'),
    empfaenger: textPfad(vereinbarung, 'BuyerTradeParty', 'Name'),
    waehrung,
    netto_cent: betragAus(summen, 'TaxBasisTotalAmount', waehrung),
    steuer_cent: betragAus(summen, 'TaxTotalAmount', waehrung),
    gesamt_cent: gesamt,
    zahlbetrag_cent: zahlbetrag(betragAus(summen, 'DuePayableAmount', waehrung), gesamt),
    positionen,
  };
}

/** Kernangaben einer E-Rechnung; null, wenn das Wurzelelement keine bekannte E-Rechnung ist. */
export function eRechnungLesen(root: XmlElement | null | undefined): ERechnung | null {
  if (!root) return null;
  if (root.localName === 'Invoice' || root.localName === 'CreditNote') return ubl(root);
  if (root.localName === 'CrossIndustryInvoice') return cii(root);
  return null;
}

/* ---------- Zeichenkodierung ---------- */

/** Kodierung aus BOM bzw. XML-Deklaration (Standard UTF-8), passend für TextDecoder. */
export function xmlKodierung(daten: Uint8Array): string {
  if (daten[0] === 0xef && daten[1] === 0xbb && daten[2] === 0xbf) return 'utf-8';
  if (daten[0] === 0xff && daten[1] === 0xfe) return 'utf-16le';
  if (daten[0] === 0xfe && daten[1] === 0xff) return 'utf-16be';
  let kopf = '';
  for (let i = 0; i < Math.min(daten.length, 200); i++) kopf += String.fromCharCode(daten[i]);
  const m = /^<\?xml[^>]*\bencoding\s*=\s*["']([A-Za-z0-9._-]+)["']/.exec(kopf);
  if (!m) return 'utf-8';
  const k = m[1].toLowerCase();
  return k === 'latin1' || k === 'iso-8859-1' || k === 'iso8859-1' ? 'windows-1252' : k;
}

/** Bytes ⇒ Text in der angegebenen Kodierung (unbekannte Kodierung ⇒ UTF-8). */
export function xmlText(daten: Uint8Array): string {
  try {
    return new TextDecoder(xmlKodierung(daten)).decode(daten);
  } catch {
    return new TextDecoder('utf-8').decode(daten);
  }
}
