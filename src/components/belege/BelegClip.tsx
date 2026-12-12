/* Büroklammer in der Liste Ein- & Ausgänge (§6.3, Spalte Beleg-Nr.) und in der Kundenkartei: öffnet die Dateien der
 * Buchung in der Dokument-Vorschau (§6.6, Entscheidung vom 12.12.2026); bei mehreren blättert man dort (‹ ›, ←/→),
 * ein Auswahlmenü gibt es nicht mehr. Die Zeile ignoriert Klicks auf Knöpfe (sonst öffnete sie die Schublade). */
import { Paperclip } from 'lucide-react';
import { dokumentVorschauZuBuchung } from './DokumentVorschau';

export function BelegClip({ buchungId, anzahl }: { buchungId: number; anzahl: number }) {
  const titel = anzahl === 1 ? 'Beleg ansehen' : `${anzahl} Belege ansehen`;
  return (
    <button
      type="button"
      className="bu-clip"
      title={titel}
      aria-label={titel}
      aria-haspopup="dialog"
      onClick={(e) => void dokumentVorschauZuBuchung(buchungId, e.currentTarget)}
    >
      <Paperclip />
    </button>
  );
}
