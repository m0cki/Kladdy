/* Daten für „Beleg zum Ertrag“ in der Erfassen-Schublade (§6.4): alles, was die Beleg-Maske zum Ausstellen braucht
 * (Firma, Kunden mit Anschrift, Nummernkreise samt vergebener Nummern, Kennwerte, Vorlagen von Quittung und Rechnung,
 * Einstellungen › Belege) plus die offenen Rechnungen zum Zuordnen. Nur lesen; ausgestellt wird über beleg_ausstellen bzw. beleg_bezahlt. */
import type { ErtragKontext, ErtragsArt } from '../ertrag';
import type { BelegZeile } from '../rechnungen';
import { ladeBelegEinstellungen, ladeFirma, ladeUstModus } from './einstellungen';
import { ladeFirmenlogo } from './firmenlogo';
import { ladeBelegnummernAuto, ladeNummernkreise, vergebeneInTabelle, vorhandeneBelege } from './nummernkreise';
import { ladeKundenAnschrift, ladeOffeneRechnungen, ladePositionsVorschlaege } from './rechnungen';
import { ladeKennwerte } from './steuer';
import { ladeVorlagenFuerArt } from './vorlagen';

export interface ErtragStamm extends Omit<ErtragKontext, 'heute'> {
  /** Einstellung „Beleg bei Einnahmen“ */
  belegArt: ErtragsArt;
  /** Einstellung „Neue Einnahme“: Beleg gleich ausstellen oder nur buchen */
  einnahmeWeg: 'beleg' | 'ohne';
  offene: BelegZeile[];
  /** bisherige Positionstexte mit Einheit und Preis (Vorschläge in der Positionen-Liste) */
  vorschlaege: { beschreibung: string; einheit: string | null; einzelpreis_cent: number }[];
}

export async function ladeErtragStamm(): Promise<ErtragStamm> {
  const [kunden, firma, ustModus, kreise, kennwerte, einstellungen, quittung, rechnung, offene, logo, vorschlaege, rechnungen, buchungen, belegnummernAuto] = await Promise.all([
    ladeKundenAnschrift(),
    ladeFirma(),
    ladeUstModus(),
    ladeNummernkreise(),
    ladeKennwerte(),
    ladeBelegEinstellungen(),
    ladeVorlagenFuerArt('quittung'),
    ladeVorlagenFuerArt('rechnung'),
    ladeOffeneRechnungen(),
    ladeFirmenlogo(),
    // Vorschläge sind nur eine Hilfe – fehlen sie, geht das Erfassen trotzdem
    ladePositionsVorschlaege().catch(() => []),
    // vergebene Nummern: nur für die Vorschau (nächste Nummer, eigene Nummer); geprüft wird beim Ausstellen in Rust
    vorhandeneBelege().catch(() => new Map<string, { art: string; datum: string | null }>()),
    vergebeneInTabelle('buchungen').catch(() => new Set<string>()),
    ladeBelegnummernAuto(),
  ]);
  return {
    kunden,
    firma,
    ustModus,
    logo,
    kreise,
    kennwerte,
    vorlagen: { quittung, rechnung },
    zahlungszielTage: einstellungen.zahlungsziel_tage,
    belegArt: einstellungen.beleg_art,
    einnahmeWeg: einstellungen.einnahme_weg,
    offene,
    vorschlaege,
    vergebene: { rechnungen, buchungen },
    belegnummernAuto,
  };
}
