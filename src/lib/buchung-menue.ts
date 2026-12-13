/* Ein- & Ausgänge: „⋯“-Menü je Zeile (ANLEITUNG §6.3, Entscheidung vom 13.12.2026) – ersetzt die Symbolleiste beim
 * Überfahren. Hier nur, WELCHE Einträge eine Buchung bekommt (reine Logik, buchung-menue.test.ts); ausgeführt wird in
 * pages/EinAusgaenge.tsx, gezeigt mit components/ui/MehrMenue.tsx (dasselbe Menü wie auf „Termine“).
 * Reihenfolge: Bearbeiten bzw. Ansehen · Beleg anhängen … · Beleg erstellen · wiederkehrende Zahlung · Trenner ·
 * Stornieren … · Löschen … · bei gesperrten Einträgen eine Infozeile mit dem Grund. Stornierte Zeilen: nur „Löschen …“. */
import { belegNachholbar, kannStornieren, sperre, SPERR_TEXT, type BuchungZeile } from './buchungen';
import { vielleichtLoeschbar } from './loeschen';

export type BuchungAktion = 'bearbeiten' | 'ansehen' | 'anhaengen' | 'beleg' | 'wk-anlegen' | 'wk-loesen' | 'stornieren' | 'loeschen';

export interface BuchungMenuePunkt {
  aktion: BuchungAktion;
  label: string;
  sub?: string;
  neg?: boolean;
}

export type BuchungMenueEintrag = BuchungMenuePunkt | { trenner: true } | { info: string };

/** Einträge des „⋯“-Menüs einer Zeile; leer = kein „⋯“. */
export function buchungMenue(b: BuchungZeile): BuchungMenueEintrag[] {
  const s = sperre(b);
  if (s === 'storniert') {
    return vielleichtLoeschbar(b) ? [{ aktion: 'loeschen', label: 'Löschen …', sub: 'Buchung und Storno-Buchung gemeinsam', neg: true }] : [];
  }
  const gegenbuchung = b.storno_von_id != null;
  const oben: BuchungMenueEintrag[] = [s ? { aktion: 'ansehen', label: 'Ansehen' } : { aktion: 'bearbeiten', label: 'Bearbeiten', sub: 'Änderungen landen im Protokoll' }];
  if (!gegenbuchung) oben.push({ aktion: 'anhaengen', label: 'Beleg anhängen …' });
  if (belegNachholbar(b)) oben.push({ aktion: 'beleg', label: 'Beleg erstellen', sub: 'Quittung oder Rechnung zu dieser Einnahme – bucht nichts doppelt' });
  // wiederkehrende Zahlung: nur echte Zahlungen, keine Gegenbuchungen
  if (b.art === 'zahlung' && !gegenbuchung) {
    if (b.wiederkehrend_id == null) {
      oben.push({
        aktion: 'wk-anlegen',
        label: 'Als wiederkehrend anlegen …',
        sub: s ? 'Neue wiederkehrende Zahlung in den Einstellungen, vorbelegt – diese Buchung bleibt, wie sie ist' : 'Unter „Wiederholen“ Rhythmus wählen oder einer vorhandenen zuordnen',
      });
    } else if (!b.festgeschrieben) {
      oben.push({ aktion: 'wk-loesen', label: 'Verknüpfung lösen', sub: `Gehört zu „${b.wiederkehrend_name ?? 'gelöschte Zahlung'}“ – die Zahlung bleibt, wie sie ist` });
    }
  }
  const unten: BuchungMenueEintrag[] = [];
  if (kannStornieren(b)) unten.push({ aktion: 'stornieren', label: 'Stornieren …', sub: 'Gegenbuchung statt Löschen (GoBD)', neg: true });
  if (vielleichtLoeschbar(b)) unten.push({ aktion: 'loeschen', label: 'Löschen …', neg: true });
  if (s === 'beleg' || s === 'festgeschrieben' || s === 'modul') {
    unten.push({ info: s === 'beleg' && b.rechnung_id != null ? `Gehört zu ${b.rechnung_nummer || 'einem Beleg ohne Nr.'}. ${SPERR_TEXT.beleg}` : SPERR_TEXT[s] });
  }
  return unten.length ? [...oben, { trenner: true }, ...unten] : oben;
}
