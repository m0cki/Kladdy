import { describe, expect, it } from 'vitest';
import {
  INHALT_FEHLT,
  INHALT_PASST,
  INHALT_VERAENDERT,
  VERAENDERT_TEXT,
  bildMime,
  blaettern,
  buchungHinweis,
  buchungTeile,
  dateiMeta,
  einpassen,
  fehltText,
  inhaltAuspacken,
  istHeic,
  positionText,
  vorschauArt,
  vorschauName,
  zoomSchritt,
  zoomText,
  ZOOM_MAX,
  ZOOM_MIN,
  type VorschauDatei,
} from './dokumentvorschau';

const datei = (o: Partial<VorschauDatei> = {}): VorschauDatei => ({
  id: 7,
  buchung_id: 3,
  pfad: '2026/ab12.pdf',
  originalname: 'Rechnung Bauhaus.pdf',
  mime: 'application/pdf',
  groesse: 348_160,
  erstellt_am: '2026-09-03T10:00:00Z',
  buchung_nummer: '2026-0004',
  typ: 'ausgabe',
  betrag_cent: 4783,
  zahlungsdatum: '2026-09-12',
  beschreibung: 'Material',
  storniert: 0,
  ...o,
});

describe('inhaltAuspacken', () => {
  it('trennt Inhalt und Statusbyte ohne Kopie', () => {
    const puffer = new Uint8Array([37, 80, 68, 70, INHALT_PASST]).buffer;
    const i = inhaltAuspacken(puffer);
    expect(i.status).toBe('passt');
    expect(Array.from(i.daten)).toEqual([37, 80, 68, 70]);
    expect(i.daten.buffer).toBe(puffer);
    expect(inhaltAuspacken(new Uint8Array([1, 2, INHALT_VERAENDERT])).status).toBe('veraendert');
    const f = inhaltAuspacken(new Uint8Array([INHALT_FEHLT]));
    expect(f).toEqual({ status: 'fehlt', daten: new Uint8Array(0) });
  });

  it('wirft bei leerer oder unbekannter Antwort', () => {
    expect(() => inhaltAuspacken(new ArrayBuffer(0))).toThrow();
    expect(() => inhaltAuspacken(new Uint8Array([1, 2, 9]))).toThrow();
  });
});

describe('Art der Vorschau', () => {
  it('nach MIME, sonst nach Endung', () => {
    expect(vorschauArt('a.pdf', 'application/pdf')).toBe('pdf');
    expect(vorschauArt('scan.HEIC', null)).toBe('bild');
    expect(vorschauArt('foto', 'image/jpeg')).toBe('bild');
    expect(vorschauArt('re.xml', 'application/xml')).toBe('xml');
    expect(vorschauArt('notiz.txt', 'text/plain')).toBe('keine');
    expect(vorschauArt('ohne', null)).toBe('keine');
  });

  it('MIME für Bilder, HEIC erkennen', () => {
    expect(bildMime('a.jpg', 'image/jpeg')).toBe('image/jpeg');
    expect(bildMime('a.JPG', null)).toBe('image/jpeg');
    expect(bildMime('a.tif', '')).toBe('image/tiff');
    expect(bildMime('a.bin', null)).toBe('application/octet-stream');
    expect(istHeic('IMG_1.HEIC', null)).toBe(true);
    expect(istHeic('x', 'image/heif')).toBe(true);
    expect(istHeic('x.png', 'image/png')).toBe(false);
  });
});

describe('Blättern', () => {
  it('bleibt an den Enden stehen', () => {
    expect(blaettern(0, 3, 1)).toBe(1);
    expect(blaettern(2, 3, 1)).toBe(2);
    expect(blaettern(0, 3, -1)).toBe(0);
    expect(blaettern(2, 3, -1)).toBe(1);
    expect(blaettern(5, 3, -1)).toBe(1);
    expect(blaettern(0, 1, 1)).toBe(0);
    expect(blaettern(0, 0, 1)).toBe(0);
  });

  it('„1 von 3“, bei einer Datei leer', () => {
    expect(positionText(0, 3)).toBe('1 von 3');
    expect(positionText(2, 3)).toBe('3 von 3');
    expect(positionText(0, 1)).toBe('');
  });
});

describe('Zoom', () => {
  it('Stufen über und unter dem aktuellen Maßstab', () => {
    expect(zoomSchritt(1, 1)).toBe(1.1);
    expect(zoomSchritt(1, -1)).toBe(0.9);
    expect(zoomSchritt(0.83, 1)).toBe(0.9);
    expect(zoomSchritt(0.83, -1)).toBe(0.75);
    expect(zoomSchritt(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
    expect(zoomSchritt(ZOOM_MIN, -1)).toBe(ZOOM_MIN);
    expect(zoomSchritt(Number.NaN, 1)).toBe(1.1);
  });

  it('Text und Einpassen', () => {
    expect(zoomText(1.25)).toBe('125 %');
    expect(zoomText(0.666)).toBe('67 %');
    expect(einpassen(800, 600)).toBeCloseTo(4 / 3);
    expect(einpassen(2000, 500)).toBe(2);
    expect(einpassen(10, 1000)).toBe(ZOOM_MIN);
    expect(einpassen(0, 600)).toBe(1);
  });
});

describe('Texte', () => {
  it('Name und Kopfzeile', () => {
    expect(vorschauName(datei())).toBe('Rechnung Bauhaus.pdf');
    expect(vorschauName(datei({ originalname: ' ' }))).toBe('ab12.pdf');
    expect(dateiMeta(datei())).toMatch(/^340 KB · PDF · abgelegt am 03\.09\.2026$/);
    expect(dateiMeta(datei({ groesse: null, erstellt_am: 'kaputt' }))).toBe('PDF');
  });

  it('Buchung mit echtem Minus bei Ausgaben, Plus bei Einnahmen', () => {
    expect(buchungTeile(datei())).toEqual(['Ausgabe 2026-0004', '12.09.2026', '−47,83\u00a0€', 'Material']);
    expect(buchungTeile(datei({ typ: 'einnahme', beschreibung: null }))).toEqual(['Einnahme 2026-0004', '12.09.2026', '+47,83\u00a0€']);
    expect(buchungTeile(datei({ buchung_id: null, buchung_nummer: null }))).toBeNull();
  });

  it('Hinweise: ohne Buchung, storniert', () => {
    expect(buchungHinweis(datei())).toBeNull();
    expect(buchungHinweis(datei({ storniert: 1 }))).toMatch(/storniert/);
    expect(buchungHinweis(datei({ buchung_id: null, buchung_nummer: null }))).toMatch(/^Ohne Buchung/);
  });

  it('Datei fehlt / verändert: Wortlaut wie „Belegdateien prüfen“', () => {
    expect(fehltText(datei())).toEqual({
      titel: 'Die Datei fehlt in der Belegablage.',
      fund: 'Fehlt: Rechnung Bauhaus.pdf (2026/ab12.pdf)',
      rat: 'Kladdy ändert und löscht dabei nichts. Fehlende Dateien aus einer eigenen Kopie des Ordners zurücklegen.',
    });
    expect(fehltText(datei({ originalname: null })).fund).toBe('Fehlt: 2026/ab12.pdf');
    expect(VERAENDERT_TEXT).toMatch(/Prüfsumme/);
  });
});
