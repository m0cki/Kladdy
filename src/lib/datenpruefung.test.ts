import { describe, expect, it } from 'vitest';
import { dateiBerichtText, fundText, sperreAbwarten, sperreZeigen, sperrTitel, useSperre, verlustText, type Sperre } from './datenpruefung';

const sperre = (teil: Partial<Sperre> = {}): Sperre => ({
  art: 'pruefung',
  text: 'Nach dem Datenbank-Update fehlen Daten.',
  sicherung: { name: 'vor-migration/kladdy-vor-migration-0013-20261130-101500.db', zeitpunkt: '2026-11-30T10:15:00Z' },
  verluste: [],
  integritaet: [],
  ...teil,
});

describe('verlustText', () => {
  it('nennt vorher und nachher mit deutschen Tausenderpunkten', () => {
    expect(verlustText({ tabelle: 'buchungen', vorher: 1200, nachher: 1198 })).toBe('buchungen: 1.200 ⇒ 1.198');
    expect(verlustText({ tabelle: 'kunden', vorher: 3, nachher: null })).toBe('kunden: 3 ⇒ Tabelle fehlt');
  });
});

describe('dateiBerichtText', () => {
  const f = { id: 1, pfad: '2026/ab.pdf', originalname: 'Rechnung.pdf' };
  it('alles in Ordnung', () => {
    expect(dateiBerichtText({ belege: 1, logos: 0, fehlend: [], veraendert: [] })).toBe(
      '1 Belegdatei und 0 Logos geprüft: alle vorhanden und unverändert.',
    );
  });
  it('zählt fehlende und veränderte Dateien', () => {
    expect(dateiBerichtText({ belege: 1500, logos: 1, fehlend: [f, f], veraendert: [f] })).toBe(
      '1.500 Belegdateien und 1 Logo geprüft: 2 fehlen, 1 wurde verändert.',
    );
    expect(dateiBerichtText({ belege: 2, logos: 2, fehlend: [f], veraendert: [f, f] })).toBe(
      '2 Belegdateien und 2 Logos geprüft: 1 fehlt, 2 wurden verändert.',
    );
  });
  it('fundText zeigt Originalnamen und Pfad', () => {
    expect(fundText(f)).toBe('Rechnung.pdf (2026/ab.pdf)');
    expect(fundText({ ...f, originalname: null })).toBe('2026/ab.pdf');
  });
});

describe('Sperrseite', () => {
  it('Titel je Art', () => {
    expect(sperrTitel('neuer')).toBe('Daten aus einer neueren Kladdy-Version');
    expect(sperrTitel('pruefung')).toBe('Nach dem Update fehlen Daten');
    expect(sperrTitel('abgebrochen')).toBe('Datenbank-Update nicht abgeschlossen');
    expect(sperrTitel('fehlgeschlagen')).toBe('Datenbank-Update nicht abgeschlossen');
  });

  it('feste Sperre ohne „Trotzdem öffnen“', () => {
    sperreZeigen(sperre({ art: 'neuer', sicherung: null }));
    expect(useSperre.getState().sperre?.art).toBe('neuer');
    expect(useSperre.getState().freigeben).toBeNull();
    useSperre.setState({ sperre: null, freigeben: null });
  });

  it('„Trotzdem öffnen“ gibt die wartende Verbindung frei', async () => {
    let frei = false;
    const warten = sperreAbwarten(sperre()).then(() => {
      frei = true;
    });
    await Promise.resolve();
    expect(frei).toBe(false);
    const { freigeben } = useSperre.getState();
    expect(freigeben).not.toBeNull();
    freigeben?.();
    await warten;
    expect(frei).toBe(true);
    expect(useSperre.getState().sperre).toBeNull();
  });
});
