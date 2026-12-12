import { describe, expect, it } from 'vitest';
import { datumLesen, dezimalZuCent, eBetrag, eRechnungLesen, einheitText, mengeText, xmlKodierung, xmlText, type XmlElement } from './erechnung';

/* Kleiner XML-Leser nur für die Tests (Vitest läuft ohne DOM; in der App liest DOMParser). */
interface TestElement extends XmlElement {
  readonly children: TestElement[];
  teile: (TestElement | string)[];
}

function element(name: string, attr: Record<string, string>): TestElement {
  const e: TestElement = {
    localName: name.includes(':') ? name.slice(name.indexOf(':') + 1) : name,
    children: [],
    teile: [],
    get textContent(): string {
      return e.teile.map((t) => (typeof t === 'string' ? t : t.textContent)).join('');
    },
    getAttribute: (n: string) => attr[n] ?? null,
  };
  return e;
}

function parse(xml: string): TestElement {
  const ohne = xml.replace(/<\?[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  const stapel: TestElement[] = [];
  let wurzel: TestElement | null = null;
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g;
  for (let m = re.exec(ohne); m; m = re.exec(ohne)) {
    const [, zu, name, attrText, selbst, txt] = m;
    if (txt !== undefined) {
      stapel[stapel.length - 1]?.teile.push(txt.replace(/&amp;/g, '&').replace(/&lt;/g, '<'));
      continue;
    }
    if (zu) {
      stapel.pop();
      continue;
    }
    const attr: Record<string, string> = {};
    for (const a of attrText.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attr[a[1]] = a[2];
    const e = element(name, attr);
    const eltern = stapel[stapel.length - 1];
    if (eltern) {
      eltern.children.push(e);
      eltern.teile.push(e);
    } else wurzel = e;
    if (!selbst) stapel.push(e);
  }
  if (!wurzel) throw new Error('kein Element');
  return wurzel;
}

const UBL = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ID>RE-2026-0815</cbc:ID>
  <cbc:IssueDate>2026-09-12</cbc:IssueDate>
  <cbc:DueDate>2026-09-26</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty><cac:Party>
    <cac:PartyName><cbc:Name>Bauhaus</cbc:Name></cac:PartyName>
    <cac:PartyLegalEntity><cbc:RegistrationName>Bauhaus GmbH &amp; Co. KG</cbc:RegistrationName></cac:PartyLegalEntity>
  </cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party>
    <cac:PartyName><cbc:Name>Paul Muster</cbc:Name></cac:PartyName>
  </cac:Party></cac:AccountingCustomerParty>
  <cac:TaxTotal><cbc:TaxAmount currencyID="EUR">7.64</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">40.19</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">40.19</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">47.83</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">47.83</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="C62">2.000</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">30.00</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>Schrauben 4x40</cbc:Name></cac:Item>
  </cac:InvoiceLine>
  <cac:InvoiceLine>
    <cbc:ID>2</cbc:ID>
    <cbc:InvoicedQuantity unitCode="KGM">1.5</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">10.19</cbc:LineExtensionAmount>
    <cac:Item><cbc:Description>Gips</cbc:Description></cac:Item>
  </cac:InvoiceLine>
</ubl:Invoice>`;

const CII = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>471102</ram:ID>
    <ram:TypeCode>381</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261103</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:SpecifiedTradeProduct><ram:Name>Wartung Heizung</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="HUR">1.25</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>100.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty><ram:Name>Lieferant GmbH</ram:Name></ram:SellerTradeParty>
      <ram:BuyerTradeParty><ram:Name>Kunde AG</ram:Name></ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradePaymentTerms><ram:Description>14 Tage</ram:Description></ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime><udt:DateTimeString format="102">20261117</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>100.00</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>100.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="USD">20.00</ram:TaxTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">19.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>119.00</ram:GrandTotalAmount>
        <ram:TotalPrepaidAmount>50.00</ram:TotalPrepaidAmount>
        <ram:DuePayableAmount>69.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

describe('eRechnungLesen', () => {
  it('liest XRechnung UBL', () => {
    const r = eRechnungLesen(parse(UBL));
    expect(r).toEqual({
      format: 'XRechnung (UBL)',
      art: 'Rechnung',
      nummer: 'RE-2026-0815',
      datum: '2026-09-12',
      faellig: '2026-09-26',
      absender: 'Bauhaus GmbH & Co. KG',
      empfaenger: 'Paul Muster',
      waehrung: 'EUR',
      netto_cent: 4019,
      steuer_cent: 764,
      gesamt_cent: 4783,
      zahlbetrag_cent: null,
      positionen: [
        { text: 'Schrauben 4x40', menge: '2', einheit: 'Stk.', betrag_cent: 3000 },
        { text: 'Gips', menge: '1,5', einheit: 'kg', betrag_cent: 1019 },
      ],
    });
  });

  it('liest CII (ZUGFeRD/Factur-X): Steuer in Rechnungswährung, Fälligkeit, Zahlbetrag nach Anzahlung', () => {
    const r = eRechnungLesen(parse(CII));
    expect(r).toMatchObject({
      format: 'ZUGFeRD / Factur-X',
      art: 'Gutschrift',
      nummer: '471102',
      datum: '2026-11-03',
      faellig: '2026-11-17',
      absender: 'Lieferant GmbH',
      empfaenger: 'Kunde AG',
      netto_cent: 10000,
      steuer_cent: 1900,
      gesamt_cent: 11900,
      zahlbetrag_cent: 6900,
    });
    expect(r?.positionen).toEqual([{ text: 'Wartung Heizung', menge: '1,25', einheit: 'Std.', betrag_cent: 10000 }]);
  });

  it('XRechnung CII und Gutschrift UBL', () => {
    const xr = CII.replace('urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended', 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0');
    expect(eRechnungLesen(parse(xr))?.format).toBe('XRechnung (CII)');
    const gs = `<CreditNote><ID>G-1</ID><IssueDate>2026-01-02</IssueDate>
      <CreditNoteLine><CreditedQuantity unitCode="XYZ">3</CreditedQuantity><LineExtensionAmount>-9.99</LineExtensionAmount><Item><Name>Rückgabe</Name></Item></CreditNoteLine>
    </CreditNote>`;
    const r = eRechnungLesen(parse(gs));
    expect(r).toMatchObject({ format: 'E-Rechnung (UBL)', art: 'Gutschrift', nummer: 'G-1', waehrung: 'EUR', absender: null, gesamt_cent: null });
    expect(r?.positionen).toEqual([{ text: 'Rückgabe', menge: '3', einheit: 'XYZ', betrag_cent: -999 }]);
  });

  it('andere XML-Dateien sind keine E-Rechnung', () => {
    expect(eRechnungLesen(parse('<Bestellung><ID>1</ID></Bestellung>'))).toBeNull();
    expect(eRechnungLesen(null)).toBeNull();
  });
});

describe('Werte', () => {
  it('dezimalZuCent rechnet ohne Float und rundet kaufmännisch', () => {
    expect(dezimalZuCent('47.83')).toBe(4783);
    expect(dezimalZuCent('100')).toBe(10000);
    expect(dezimalZuCent('0.1')).toBe(10);
    expect(dezimalZuCent('.5')).toBe(50);
    expect(dezimalZuCent('-3.00')).toBe(-300);
    expect(dezimalZuCent('1.995')).toBe(200);
    expect(dezimalZuCent('1.9949')).toBe(199);
    expect(dezimalZuCent('-1.005')).toBe(-101);
    expect(dezimalZuCent(' 12.5 ')).toBe(1250);
    expect(dezimalZuCent('-0.00')).toBe(0);
    for (const x of ['', '1,5', 'abc', '1.2.3', null, undefined]) expect(dezimalZuCent(x)).toBeNull();
  });

  it('Menge, Datum, Einheit, Betrag', () => {
    expect(mengeText('2.000')).toBe('2');
    expect(mengeText('0.50')).toBe('0,5');
    expect(mengeText('-1')).toBe('−1');
    expect(mengeText('')).toBeNull();
    expect(datumLesen('2026-09-12')).toBe('2026-09-12');
    expect(datumLesen('20261103')).toBe('2026-11-03');
    expect(datumLesen('12.09.2026')).toBeNull();
    expect(einheitText('c62')).toBe('Stk.');
    expect(einheitText('ZZZ')).toBe('ZZZ');
    expect(einheitText('')).toBeNull();
    expect(eBetrag(-4783, 'EUR')).toBe('−47,83\u00a0€');
    expect(eBetrag(1200, 'usd')).toBe('12,00 USD');
    expect(eBetrag(null, 'EUR')).toBe('—');
  });

  it('Zeichenkodierung aus BOM und Deklaration', () => {
    const enc = (s: string) => new TextEncoder().encode(s);
    expect(xmlKodierung(enc('<?xml version="1.0"?><a/>'))).toBe('utf-8');
    expect(xmlKodierung(enc('<?xml version="1.0" encoding="ISO-8859-1"?><a/>'))).toBe('windows-1252');
    expect(xmlKodierung(new Uint8Array([0xef, 0xbb, 0xbf, 0x3c]))).toBe('utf-8');
    expect(xmlKodierung(new Uint8Array([0xff, 0xfe, 0x3c, 0]))).toBe('utf-16le');
    // „Müller“ in Latin-1
    const latin1 = new Uint8Array([...enc('<?xml version="1.0" encoding="iso-8859-1"?><a>M'), 0xfc, ...enc('ller</a>')]);
    expect(xmlText(latin1)).toContain('Müller');
    expect(xmlText(enc('<?xml version="1.0" encoding="gibt-es-nicht"?><a>ö</a>'))).toContain('ö');
  });
});
