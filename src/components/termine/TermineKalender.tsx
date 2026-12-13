/* Termine › Kalender (§6.5, Entscheidung vom 13.12.2026): Monatsansicht in derselben Karte wie die Liste. Kopf ‹ Monat ›
 * und „Heute“ statt der Reiter; Raster ab Montag mit KW, Nachbartage gedimmt, heute als gefüllter Kreis
 * (aria-current="date"). Je Tag die Termine nach Uhrzeit (alle, unabhängig von den Reitern der Liste), höchstens drei
 * Zeilen, sonst „+N weitere“ (klappt den Tag auf). Zustand wie in der Liste (`zeilenStatus`): erledigt ✓, nachtragen bzw.
 * Beleg fehlt ⚠, abgesagt durchgestrichen. Klick auf einen Termin öffnet die Termin-Schublade, Klick auf freie Fläche
 * bzw. „+“ die eine Termin-Schublade mit dem Tag vorbelegt. Schmal: Punkte wie im Wochenstreifen.
 * Logik in lib/termine-kalender.ts. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Plus, TriangleAlert } from 'lucide-react';
import { punktArt, tagLang, type Termin } from '../../lib/termine';
import {
  KALENDER_ZEILEN,
  WOCHENTAGE_KURZ,
  kalenderEintrag,
  leerHinweis,
  mehrText,
  monatAnker,
  monatSchritt,
  monatTitel,
  monatsRaster,
  tagAuszug,
  termineImMonat,
  type KalenderTag,
} from '../../lib/termine-kalender';
import { terminNeu, terminOeffnen, useTerminSchublade } from '../../lib/termin-schublade';
import { heute } from '../../lib/zeitraum';
import { useUi } from '../../store/ui';
import { reveal } from '../ui/PageHead';

export function TermineKalender({ termine, monat, onMonat }: { termine: Termin[]; monat: string; onMonat: (anker: string) => void }) {
  const h = heute();
  const raster = useMemo(() => monatsRaster(monat, termine, h), [monat, termine, h]);
  const anzahl = termineImMonat(raster);
  const aktuell = monatAnker(h);

  // aufgeklappter Tag („+N weitere“); beim Blättern wieder zu
  const [auf, setAuf] = useState<string | null>(null);
  useEffect(() => setAuf(null), [monat]);

  // ausgewählt = der Termin in der offenen Schublade
  const schubladeOffen = useUi((s) => s.drawer === 'termin');
  const auftrag = useTerminSchublade((s) => s.auftrag);
  const ausgewaehlt = schubladeOffen && auftrag && auftrag.art !== 'neu' ? auftrag.id : null;

  // nach einer Aktion kurz hervorheben (wie in der Liste)
  const flash = useTerminSchublade((s) => s.flash);
  const [blink, setBlink] = useState<number | null>(null);
  useEffect(() => {
    if (!flash || Date.now() - flash.zeit > 3000) return;
    setBlink(flash.id);
    const tm = setTimeout(() => setBlink(null), 2400);
    return () => clearTimeout(tm);
  }, [flash]);
  // gespeicherter Termin außerhalb der sichtbaren Wochen (z. B. neu im nächsten Monat): dorthin blättern
  const gesprungen = useRef(0);
  const erster = raster[0].tage[0].datum;
  const letzter = raster[raster.length - 1].tage[6].datum;
  useEffect(() => {
    if (!flash || gesprungen.current === flash.n || Date.now() - flash.zeit > 5000) return;
    const t = termine.find((x) => x.id === flash.id);
    if (!t) return; // neue Daten kommen erst nach dem Neuladen
    gesprungen.current = flash.n;
    if (t.datum < erster || t.datum > letzter) onMonat(monatAnker(t.datum));
  }, [flash, termine, erster, letzter, onMonat]);

  return (
    <section className="card flush tm-liste tm-kal reveal" style={reveal(1)} aria-label={`Kalender ${monatTitel(monat)}`}>
      <div className="tm-bar tm-kal-bar">
        <div className="period-nav">
          <button type="button" className="icon-btn sm" title="Vorheriger Monat" aria-label="Vorheriger Monat" onClick={() => onMonat(monatSchritt(monat, -1))}>
            <ChevronLeft />
          </button>
          <b aria-live="polite">{monatTitel(monat)}</b>
          <button type="button" className="icon-btn sm" title="Nächster Monat" aria-label="Nächster Monat" onClick={() => onMonat(monatSchritt(monat, 1))}>
            <ChevronRight />
          </button>
        </div>
        <button type="button" className="btn ghost tm-btn" disabled={monat === aktuell} onClick={() => onMonat(aktuell)}>
          Heute
        </button>
      </div>
      <div className="tm-kal-raster">
        <div className="tm-kal-kopf" aria-hidden="true">
          <span className="tm-kal-kw">KW</span>
          {WOCHENTAGE_KURZ.map((w, i) => (
            <span key={w} className={i >= 5 ? 'we' : undefined}>
              {w}
            </span>
          ))}
        </div>
        {raster.map((w) => (
          <div key={w.tage[0].datum} className="tm-kal-woche">
            <span className="tm-kal-kw" title={`Kalenderwoche ${w.kw}`}>
              {w.kw}
            </span>
            {w.tage.map((d) => (
              <Tag
                key={d.datum}
                d={d}
                h={h}
                aufgeklappt={auf === d.datum}
                onAuf={(ja) => setAuf(ja ? d.datum : null)}
                ausgewaehlt={ausgewaehlt}
                blink={blink}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="tm-kal-fuss">
        {anzahl ? null : <span>{leerHinweis(monat)}</span>}
        <p className="tm-legende tm-kal-legende" aria-hidden="true">
          <span><i /> geplant</span>
          <span><i className="erledigt" /> erledigt</span>
          <span><i className="nach" /> nachtragen</span>
        </p>
      </div>
    </section>
  );
}

function Tag({
  d,
  h,
  aufgeklappt,
  onAuf,
  ausgewaehlt,
  blink,
}: {
  d: KalenderTag;
  h: string;
  aufgeklappt: boolean;
  onAuf: (ja: boolean) => void;
  ausgewaehlt: number | null;
  blink: number | null;
}) {
  const lang = tagLang(d.datum, h);
  const { zeigen, mehr } = tagAuszug(d.termine, aufgeklappt);
  return (
    <div
      className={`tm-kal-tag ${d.imMonat ? '' : 'aus'} ${d.heute ? 'heute' : ''} ${d.wochenende ? 'we' : ''} ${d.vorbei ? 'vorbei' : ''}`}
      role="group"
      aria-label={`${lang}: ${d.termine.length} ${d.termine.length === 1 ? 'Termin' : 'Termine'}`}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button')) return; // Termine, „+“ und „weitere“ nicht abfangen
        terminNeu({ datum: d.datum });
      }}
    >
      <div className="tm-kal-h">
        <span className="tm-kal-nr" aria-current={d.heute ? 'date' : undefined}>
          {d.tag}
        </span>
        <button type="button" className="icon-btn sm tm-kal-neu" title={`Termin am ${lang} eintragen`} aria-label={`Termin am ${lang} eintragen`} onClick={() => terminNeu({ datum: d.datum })}>
          <Plus />
        </button>
      </div>
      {d.termine.length ? (
        <ul className="tm-kal-liste">
          {zeigen.map((t) => {
            const e = kalenderEintrag(t, h);
            return (
              <li key={t.id}>
                <button
                  type="button"
                  className={`tm-kal-t s-${e.status} ${ausgewaehlt === t.id ? 'selected' : ''} ${blink === t.id ? 'tm-flash' : ''}`}
                  title={e.label}
                  aria-label={e.label}
                  onClick={() => terminOeffnen(t.id)}
                >
                  <i className={`tm-kal-dot ${punktArt(t, h)}`} aria-hidden="true" />
                  {e.status === 'erledigt' ? <Check aria-hidden="true" /> : null}
                  {e.status === 'nach' || e.status === 'fehlt' ? <TriangleAlert aria-hidden="true" /> : null}
                  {t.von ? <span className="tm-kal-zeit">{t.von}</span> : null}
                  <span className="tm-kal-name">{e.name}</span>
                </button>
              </li>
            );
          })}
          {mehr ? (
            <li>
              <button type="button" className="tm-kal-mehr" aria-expanded={false} aria-label={`${mehrText(mehr)} am ${lang} anzeigen`} onClick={() => onAuf(true)}>
                <span className="lang">{mehrText(mehr)}</span>
                <span className="kurz">+{mehr}</span>
              </button>
            </li>
          ) : null}
          {aufgeklappt && d.termine.length > KALENDER_ZEILEN ? (
            <li>
              <button type="button" className="tm-kal-mehr" aria-expanded={true} onClick={() => onAuf(false)}>
                weniger
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
