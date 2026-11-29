/* Einstellungen › Nummernkreise (§5, §6.10 „Muster mit Vorschau“). Oben der Schalter „Belegnummern automatisch
 * vergeben“ (Standard aus: Belegnummern trägt man beim Ausstellen ein, die Kreise liefern dann nur den Vorschlag;
 * Buchungs- und Kundennummern vergibt Kladdy immer). `NummernkreisEinzeln` bettet einen Kreis ein (Seite Vorlagen,
 * Schublade „Nummernformat“). Pro Kreis: Muster mit Live-Vorschau der nächsten Nummer und „Nächste laufende Nummer“
 * setzen, auch senken: Schon vergebene Nummern werden übersprungen. Die Vorschau zeigt die wirklich nächste Nummer
 * (naechsteFreieNummer).
 * Prüfungen in lib/numbering.ts, Speichern samt Protokoll in lib/queries/nummernkreise.ts. Vergeben wird hier nichts. */
import { useEffect, useState, type KeyboardEvent } from 'react';
import { Check, Hash, Info, RotateCcw } from 'lucide-react';
import { Switch } from '../../components/ui/Switch';
import {
  HINWEIS_EINDEUTIG,
  KREIS_REIHENFOLGE,
  NUMMER_NAMEN,
  STANDARD_MUSTER,
  ZAEHLER_MAX,
  istJahresabhaengig,
  kreisVorschau,
  laufendeLesen,
  musterFehler,
  musterWechselFehler,
  naechsteFreieNummer,
  zaehlerSetzen,
  type Nummernkreis,
  type NummernkreisId,
} from '../../lib/numbering';
import {
  ladeBelegnummernAuto,
  ladeNummernkreise,
  nachbarn,
  nummernTabelle,
  speichereBelegnummernAuto,
  speichereMuster,
  speichereZaehler,
  vergebeneInTabelle,
  vergebeneNummern,
} from '../../lib/queries/nummernkreise';
import { useUi } from '../../store/ui';
import { Ladeansicht, fehlerText, useLaden } from './Laden';
import { SetCard } from './SetRow';

const diesesJahr = () => new Date().getFullYear();
const zahl = (n: number) => n.toLocaleString('de-DE');
const ladeSeite = async () => {
  const [kreise, auto] = await Promise.all([ladeNummernkreise(), ladeBelegnummernAuto()]);
  return { kreise, auto };
};
const BELEGKREISE: readonly NummernkreisId[] = ['quittung', 'rechnung', 'angebot', 'eigenbeleg'];

export default function Nummernkreise() {
  const { zustand, neuLaden, erneut } = useLaden(ladeSeite);
  const toast = useUi((s) => s.toast);
  if (zustand.status !== 'ok') return <Ladeansicht zustand={zustand} icon={Hash} was="Die Nummernkreise" erneut={erneut} />;
  const { kreise, auto } = zustand.daten;
  const jahr = diesesJahr();
  const umschalten = async (an: boolean) => {
    try {
      await speichereBelegnummernAuto(an);
      toast(an ? 'Belegnummern werden automatisch vergeben' : 'Belegnummern trägst du beim Ausstellen ein');
      await neuLaden();
    } catch (e) {
      toast(`Speichern ging nicht: ${fehlerText(e)}`, 'warn');
    }
  };

  return (
    <>
      <SetCard title="Nummernkreise" i={1}>
        <div className="toggle-row" data-setting="belegnummern-auto">
          <span>
            Belegnummern automatisch vergeben
            <small>
              {auto
                ? 'Quittung, Rechnung, Angebot und Eigenbeleg bekommen beim Ausstellen die nächste Nummer; eine eigene lässt sich trotzdem eintragen.'
                : 'Aus: Die Belegnummer trägst du beim Ausstellen selbst ein, mit Vorschlag aus dem Nummernkreis. Buchungs- und Kundennummern vergibt Kladdy immer.'}
            </small>
          </span>
          <Switch checked={auto} onChange={(an) => void umschalten(an)} label="Belegnummern automatisch vergeben" />
        </div>
        <div className="set-note">
          <Info />
          <span>
            {HINWEIS_EINDEUTIG} Eine schon vorhandene Nummer oder ungewöhnliche Zeichen zeigt Kladdy nur als Hinweis an –
            die Verantwortung für eindeutige Rechnungsnummern (§ 14 UStG) liegt bei dir.
          </span>
        </div>
        <div className="set-row" data-setting="nummernkreise">
          <MusterLegende jahr={jahr} auto={auto} />
        </div>
      </SetCard>

      <SetCard title="Muster und nächste Nummer" i={2}>
        {kreise.map((k) => (
          <KreisZeile key={k.id} kreis={k} alle={kreise} jahr={jahr} neuLaden={neuLaden} vorschlag={!auto && BELEGKREISE.includes(k.id)} />
        ))}
        {kreise.length < KREIS_REIHENFOLGE.length ? (
          <p className="hint warn">Nicht alle Nummernkreise wurden gefunden. Bitte die App neu starten.</p>
        ) : null}
      </SetCard>
    </>
  );
}

/** Ein Nummernkreis allein, z. B. in der Schublade „Nummernformat“ der Seite Vorlagen: dieselbe Zeile (Prüfung,
 *  Speichern, Protokoll) wie oben, darunter die Legende. `onGeaendert` nach jedem Speichern. */
export function NummernkreisEinzeln({ id, onGeaendert }: { id: NummernkreisId; onGeaendert?: () => void }) {
  const { zustand, neuLaden, erneut } = useLaden(ladeSeite);
  if (zustand.status !== 'ok') return <Ladeansicht zustand={zustand} icon={Hash} was="Die Nummernkreise" erneut={erneut} />;
  const { kreise, auto } = zustand.daten;
  const kreis = kreise.find((k) => k.id === id);
  const jahr = diesesJahr();
  const nachSpeichern = async () => {
    await neuLaden();
    onGeaendert?.();
  };
  return (
    <>
      <section>
        {kreis ? (
          <KreisZeile kreis={kreis} alle={kreise} jahr={jahr} neuLaden={nachSpeichern} vorschlag={!auto && BELEGKREISE.includes(kreis.id)} />
        ) : (
          <p className="hint warn">Der Nummernkreis wurde nicht gefunden. Bitte die App neu starten.</p>
        )}
      </section>
      <section>
        <h3>So ist ein Muster aufgebaut</h3>
        <MusterLegende jahr={jahr} auto={auto} />
      </section>
    </>
  );
}

/** Platzhalter im Muster und die Regeln der Vergabe (`auto`: „Belegnummern automatisch vergeben“) */
function MusterLegende({ jahr, auto }: { jahr: number; auto: boolean }) {
  return (
    <>
      <dl className="facts">
        <div className="fact">
          <dt className="mono">{'{JJJJ}'}</dt>
          <dd>Jahr, z. B. {jahr}</dd>
        </div>
        <div className="fact">
          <dt className="mono">{'{JJ}'}</dt>
          <dd>Jahr zweistellig, z. B. {String(jahr % 100).padStart(2, '0')}</dd>
        </div>
        <div className="fact">
          <dt className="mono">{'{NNN}'}</dt>
          <dd>laufende Nummer, mit Nullen auf so viele Stellen, wie N dastehen (1 bis 8), z. B. 001</dd>
        </div>
        <div className="fact">
          <dt>Übrige Zeichen</dt>
          <dd>Buchstaben, Ziffern und - _ / . (keine Leerzeichen)</dd>
        </div>
      </dl>
      <div className="set-note">
        <Info />
        <span>
          <b>Nummern gibt es erst beim Ausstellen; Entwürfe haben keine.</b> Mit Jahr im Muster beginnt ein Kreis jedes
          Jahr wieder bei 1, ohne Jahr (Kundennummer) läuft er immer weiter. Die nächste Nummer lässt sich höher oder
          niedriger setzen, etwa beim Umstieg aus einem anderen Programm; schon vergebene Nummern werden dabei
          übersprungen.{' '}
          {auto
            ? 'Einem einzelnen Beleg lässt sich beim Ausstellen auch eine eigene Nummer geben („Eigene Nummer“), z. B. die vom Quittungsblock.'
            : 'Belegnummern trägst du beim Ausstellen ein – die Muster für Quittung, Rechnung, Angebot und Eigenbeleg liefern dafür nur den Vorschlag.'}
        </span>
      </div>
    </>
  );
}

interface ZeileProps {
  kreis: Nummernkreis;
  alle: readonly Nummernkreis[];
  jahr: number;
  neuLaden: () => Promise<void>;
  /** Belegkreis ohne automatische Vergabe: Muster und Zähler liefern nur den Vorschlag */
  vorschlag?: boolean;
}

function KreisZeile({ kreis, alle, jahr, neuLaden, vorschlag = false }: ZeileProps) {
  const toast = useUi((s) => s.toast);
  const id = `nk-${kreis.id}`;
  // Stand des Zählers (ohne Überspringen) – das steht im Feld; die Vorschau zeigt die wirklich vergebene Nummer
  const aktuell = kreisVorschau(kreis, kreis.muster, jahr);
  const minimum = 'laufend' in aktuell ? aktuell.laufend : null;
  const [vergebene, setVergebene] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    let aktiv = true;
    vergebeneInTabelle(nummernTabelle(kreis.id))
      .then((v) => {
        if (aktiv) setVergebene(v);
      })
      .catch(() => {
        if (aktiv) setVergebene(null);
      });
    return () => {
      aktiv = false;
    };
  }, [kreis.id, kreis.jahr, kreis.naechste]);

  const [muster, setMuster] = useState(kreis.muster);
  const [musterMeldung, setMusterMeldung] = useState<string | null>(null);
  const [zaehler, setZaehler] = useState(minimum === null ? '' : String(minimum));
  const [zaehlerMeldung, setZaehlerMeldung] = useState<string | null>(null);
  const [beschaeftigt, setBeschaeftigt] = useState(false);

  // Nach dem Speichern (neuer Stand aus der Datenbank) die Felder angleichen
  useEffect(() => {
    setMuster(kreis.muster);
    setMusterMeldung(null);
    setZaehler(minimum === null ? '' : String(minimum));
    setZaehlerMeldung(null);
  }, [kreis.muster, kreis.jahr, kreis.naechste, minimum]);

  const vorschau = kreisVorschau(kreis, muster.trim(), jahr, vergebene ?? undefined);

  const musterSpeichern = async (eingabe: string) => {
    const neu = eingabe.trim();
    setMuster(neu);
    if (neu === kreis.muster) {
      setMusterMeldung(null);
      return;
    }
    const fehler = musterFehler(neu);
    if (fehler) {
      setMusterMeldung(fehler);
      return;
    }
    setBeschaeftigt(true);
    try {
      const nummern = await vergebeneNummern(kreis.id);
      const wechsel = musterWechselFehler(kreis, neu, jahr, nummern, nachbarn(alle, kreis.id));
      if (wechsel) {
        setMusterMeldung(wechsel);
        return;
      }
      await speichereMuster(kreis, neu);
      toast(`Muster für die ${NUMMER_NAMEN[kreis.id]} gespeichert`);
      await neuLaden();
    } catch (e) {
      setMusterMeldung(fehlerText(e));
    } finally {
      setBeschaeftigt(false);
    }
  };

  const onMusterKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    if (e.key === 'Escape') {
      e.preventDefault(); // nicht die Einstellungen verlassen
      setMuster(kreis.muster);
      setMusterMeldung(null);
    }
  };

  /* Nächste laufende Nummer: höher oder niedriger; die Vorschau überspringt schon vergebene Nummern wie die Vergabe. */
  const gewuenscht = laufendeLesen(zaehler);
  const zaehlerPruefung =
    minimum === null || gewuenscht === null || gewuenscht === minimum ? null : zaehlerSetzen(kreis, gewuenscht, jahr);
  const kannSetzen = !!zaehlerPruefung && 'stand' in zaehlerPruefung && !beschaeftigt;
  const weiterMit = (stand: Pick<Nummernkreis, 'jahr' | 'naechste'>, v: ReadonlySet<string> | undefined) =>
    naechsteFreieNummer({ muster: kreis.muster, ...stand }, jahr, v).nummer;

  const zaehlerHinweis = (): { text: string; art: 'neg' | '' } => {
    if (zaehlerMeldung) return { text: zaehlerMeldung, art: 'neg' };
    if (minimum === null) return { text: '', art: '' };
    if (gewuenscht === null) return { text: `Bitte eine ganze Zahl von 1 bis ${zahl(ZAEHLER_MAX)} eintragen.`, art: 'neg' };
    if (zaehlerPruefung && 'fehler' in zaehlerPruefung) return { text: zaehlerPruefung.fehler, art: 'neg' };
    if (zaehlerPruefung && 'stand' in zaehlerPruefung) {
      const ab = weiterMit(zaehlerPruefung.stand, vergebene ?? undefined);
      if (zaehlerPruefung.senkt) {
        return { text: `Nächste Nummer wäre ${ab}. Schon vergebene Nummern werden übersprungen – keine Nummer wird doppelt vergeben.`, art: '' };
      }
      const luecke = gewuenscht - minimum === 1 ? `Die Nummer ${zahl(minimum)} wird` : `Die Nummern ${zahl(minimum)} bis ${zahl(gewuenscht - 1)} werden`;
      return { text: `Nächste Nummer wäre ${ab}. ${luecke} übersprungen.`, art: '' };
    }
    if ('nummer' in aktuell && 'nummer' in vorschau && vorschau.nummer !== aktuell.nummer && muster.trim() === kreis.muster) {
      return { text: `${aktuell.nummer} ist schon vergeben und wird übersprungen.`, art: '' };
    }
    return { text: '', art: '' };
  };

  const setzen = async () => {
    if (gewuenscht === null) return;
    setBeschaeftigt(true);
    try {
      const r = zaehlerSetzen(kreis, gewuenscht, jahr);
      if ('fehler' in r) {
        setZaehlerMeldung(r.fehler);
        return;
      }
      const v = await vergebeneInTabelle(nummernTabelle(kreis.id));
      await speichereZaehler(kreis, r.stand);
      toast(`${NUMMER_NAMEN[kreis.id]}: weiter mit ${weiterMit(r.stand, v)}`);
      await neuLaden();
    } catch (e) {
      setZaehlerMeldung(fehlerText(e));
    } finally {
      setBeschaeftigt(false);
    }
  };

  const hinweis = zaehlerHinweis();
  const standard = STANDARD_MUSTER[kreis.id];

  return (
    <div className="set-row nk-row" data-setting={id}>
      <div className="set-label">
        <span>
          {NUMMER_NAMEN[kreis.id]}
          {vorschlag ? <small> · für Vorschläge</small> : null}
        </span>
        {'nummer' in vorschau ? (
          <span className="nk-next">
            {vorschlag ? 'Vorschlag' : 'nächste'}
            <span className="chip strong">{vorschau.nummer}</span>
          </span>
        ) : null}
      </div>
      <div className="form-grid">
        <div className="field">
          <label htmlFor={`${id}-muster`}>Muster</label>
          <input
            id={`${id}-muster`}
            className={`input mono ${musterMeldung || 'fehler' in vorschau ? 'invalid' : ''}`}
            value={muster}
            disabled={beschaeftigt}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={musterMeldung || 'fehler' in vorschau ? true : undefined}
            aria-describedby={`${id}-muster-hint`}
            onChange={(e) => {
              setMuster(e.target.value);
              setMusterMeldung(null);
            }}
            onBlur={() => void musterSpeichern(muster)}
            onKeyDown={onMusterKey}
          />
          {musterMeldung || 'fehler' in vorschau ? (
            <p className="hint neg" id={`${id}-muster-hint`} role="alert">
              {musterMeldung ?? ('fehler' in vorschau ? vorschau.fehler : '')}
            </p>
          ) : (
            <p className="hint" id={`${id}-muster-hint`}>
              {istJahresabhaengig(muster) ? 'Beginnt jedes Jahr wieder bei 1.' : 'Läuft über alle Jahre weiter.'}
              {kreis.muster !== standard ? (
                <>
                  {' '}
                  <button type="button" className="nk-std" disabled={beschaeftigt} onClick={() => void musterSpeichern(standard)}>
                    <RotateCcw />
                    Standard {standard}
                  </button>
                </>
              ) : null}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor={`${id}-zaehler`}>{vorschlag ? 'Nächste laufende Nummer für Vorschläge' : 'Nächste laufende Nummer'}</label>
          <div className="row">
            <input
              id={`${id}-zaehler`}
              className={`input num ${hinweis.art === 'neg' ? 'invalid' : ''}`}
              type="number"
              min={1}
              max={ZAEHLER_MAX}
              step={1}
              value={zaehler}
              disabled={beschaeftigt || minimum === null}
              aria-describedby={`${id}-zaehler-hint`}
              onChange={(e) => {
                setZaehler(e.target.value);
                setZaehlerMeldung(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && kannSetzen) void setzen();
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setZaehler(minimum === null ? '' : String(minimum));
                  setZaehlerMeldung(null);
                }
              }}
            />
            <button type="button" className="btn ghost" disabled={!kannSetzen} onClick={() => void setzen()}>
              <Check />
              Übernehmen
            </button>
          </div>
          {hinweis.text ? (
            <p className={`hint ${hinweis.art}`} id={`${id}-zaehler-hint`} role={hinweis.art === 'neg' ? 'alert' : undefined}>
              {hinweis.text}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
