import { describe, expect, it } from 'vitest';
import {
  ALT_STORNIERTE_AUS_KEY,
  STORNIERTE_ANZEIGEN_KEY,
  ausgeblendetText,
  istStornoPaar,
  stornierteAnzeigenLaden,
  stornierteAnzeigenMerken,
} from './stornierte';

const speicher = (start: Record<string, string> = {}) => {
  const daten = new Map(Object.entries(start));
  return { daten, getItem: (k: string) => daten.get(k) ?? null, setItem: (k: string, v: string) => void daten.set(k, v) };
};

describe('Stornierte anzeigen', () => {
  it('istStornoPaar: Original mit Gegenbuchung und die Gegenbuchung selbst', () => {
    expect(istStornoPaar({ storniert: 1 })).toBe(true);
    expect(istStornoPaar({ storniert: 0, storno_von_id: 7 })).toBe(true);
    expect(istStornoPaar({ storniert: 0, storno_von_id: null })).toBe(false);
    expect(istStornoPaar({})).toBe(false);
  });

  it('Standard aus, je Liste und Gerät gemerkt', () => {
    const s = speicher();
    expect(stornierteAnzeigenLaden(s, 'buchungen')).toBe(false);
    expect(stornierteAnzeigenLaden(s, 'belege')).toBe(false);
    stornierteAnzeigenMerken(s, 'buchungen', true);
    expect(s.daten.get(STORNIERTE_ANZEIGEN_KEY.buchungen)).toBe('1');
    expect(stornierteAnzeigenLaden(s, 'buchungen')).toBe(true);
    expect(stornierteAnzeigenLaden(s, 'belege')).toBe(false);
    stornierteAnzeigenMerken(s, 'buchungen', false);
    expect(stornierteAnzeigenLaden(s, 'buchungen')).toBe(false);
    expect(stornierteAnzeigenLaden(undefined, 'belege')).toBe(false);
  });

  it('Belege übernehmen den alten Schalter „Stornierte ausblenden“, bis ein neuer Wert gemerkt ist', () => {
    // bewusst ausgeschaltet ⇒ Stornierte weiter sichtbar
    expect(stornierteAnzeigenLaden(speicher({ [ALT_STORNIERTE_AUS_KEY]: '0' }), 'belege')).toBe(true);
    // ausblenden an (alter Standard) ⇒ aus
    expect(stornierteAnzeigenLaden(speicher({ [ALT_STORNIERTE_AUS_KEY]: '1' }), 'belege')).toBe(false);
    // gilt nur für Belege
    expect(stornierteAnzeigenLaden(speicher({ [ALT_STORNIERTE_AUS_KEY]: '0' }), 'buchungen')).toBe(false);
    // neuer Wert hat Vorrang
    const s = speicher({ [ALT_STORNIERTE_AUS_KEY]: '0' });
    stornierteAnzeigenMerken(s, 'belege', false);
    expect(stornierteAnzeigenLaden(s, 'belege')).toBe(false);
  });

  it('gesperrter Speicher: Standard aus, kein Fehler', () => {
    const kaputt = {
      getItem: (): string | null => {
        throw new Error('gesperrt');
      },
      setItem: () => {
        throw new Error('gesperrt');
      },
    };
    expect(stornierteAnzeigenLaden(kaputt, 'belege')).toBe(false);
    expect(() => stornierteAnzeigenMerken(kaputt, 'belege', true)).not.toThrow();
  });

  it('Hinweis im Tabellenfuß', () => {
    expect(ausgeblendetText(2)).toBe('2 stornierte ausgeblendet');
    expect(ausgeblendetText(1)).toBe('1 stornierter Eintrag ausgeblendet');
    expect(ausgeblendetText(1, 'stornierter Beleg')).toBe('1 stornierter Beleg ausgeblendet');
    expect(ausgeblendetText(1200)).toBe('1.200 stornierte ausgeblendet');
  });
});
