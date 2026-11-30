//! Nummernkreise (ANLEITUNG §5 Tabelle nummernkreise, §6 „Laufende Nummern“).
//! Port der reinen Logik aus src/lib/numbering.ts (`musterFehler`, `istJahresabhaengig`, `formatNummer`,
//! `naechsteNummer`) plus die atomare Vergabe in einer laufenden Transaktion. Beide Seiten müssen gleich rechnen:
//! Das Frontend zeigt die Vorschau („erhält Nr. …“), vergeben wird nur hier.
//!
//! Platzhalter im Muster: {JJJJ} Jahr vierstellig · {JJ} Jahr zweistellig · {N…} laufende Nummer, mit Nullen auf so viele
//! Stellen aufgefüllt, wie N dastehen (1–8). Größere Nummern werden nicht abgeschnitten (RE-2026-1000).
//! Kreise mit Jahr im Muster beginnen jedes Jahr wieder bei 1; Kreise ohne Jahr (Kunde) laufen weiter, jahr bleibt 0.
//!
//! Belegnummern (Quittung, Rechnung, Angebot, Eigenbeleg) trägt man standardmäßig selbst ein (§6.6, Entscheidung vom
//! 29.11.2026); automatisch vergeben werden sie nur mit der Einstellung `belegnummern_auto` (`automatisch`). Eine eigene
//! Nummer darf ungewöhnliche Zeichen enthalten und schon vorkommen – das ist nur ein Hinweis (Protokoll
//! `nummer_doppelt`), rechnungen.nummer ist seit Migration 0013 nicht mehr eindeutig. Gesperrt sind nur
//! Steuerzeichen/Zeilenumbrüche und mehr als `MAX_NUMMER` Zeichen (`eigene_nummer_fehler`). Bleibt das Feld ohne
//! Automatik leer, wird der Beleg ohne Nummer ausgestellt: rechnungen.nummer = '' (NULL heißt weiter Entwurf, darauf
//! bauen die Trigger aus 0007 auf); Anzeige dann „ohne Nr.“ (`nummer_anzeige`). Der Zähler bleibt dabei unberührt.
//! Buchungs- und Kundennummern sowie Stornobelege werden immer automatisch vergeben, und die automatische Vergabe
//! vergibt nie eine Nummer doppelt, auch wenn der Zähler gesenkt wurde (Einstellungen › Nummernkreise) oder ein Beleg
//! eine eigene Nummer bekam: Sie überspringt Nummern, die es in der Zieltabelle schon gibt oder gab
//! (`nummer_vergeben`), Lücken werden nie rückwärts gefüllt. Eine eigene Nummer, die zum Muster passt und nicht unter
//! dem Zähler liegt, stellt den Zähler dahinter (`stand_nach_eigener`, `eigene_uebernehmen`; wie `standNachEigener` in
//! numbering.ts).

use sqlx::SqliteConnection;

use crate::datenbank::db_fehler;

const MAX_LAENGE: usize = 40;
/// Längste eigene Belegnummer (wie MAX_NUMMER in numbering.ts und maxLength im Nummernfeld).
pub const MAX_NUMMER: usize = 60;
/// Einstellung „Belegnummern automatisch vergeben“ (JSON `true`; fehlt sie oder ist sie etwas anderes ⇒ aus).
pub const EINSTELLUNG_AUTO: &str = "belegnummern_auto";

/// Belegnummer für Meldungen: ein ohne Nummer ausgestellter Beleg (nummer '') heißt „ohne Nr.“ (wie `nummerText` in
/// numbering.ts).
pub fn nummer_anzeige(nummer: &str) -> &str {
    if nummer.is_empty() {
        "ohne Nr."
    } else {
        nummer
    }
}

/// Ein Stück des Musters: einzelnes Zeichen außerhalb der Platzhalter oder Platzhalter-Name (ohne Klammern).
enum Teil<'a> {
    Zeichen(char),
    Platzhalter(&'a str),
}

/// Zerlegt wie der reguläre Ausdruck `\{([^{}]*)\}` (global) in numbering.ts: Ein `{` beginnt nur dann einen
/// Platzhalter, wenn bis zum nächsten `}` keine weitere Klammer steht.
fn zerlegen(muster: &str) -> Vec<Teil<'_>> {
    let mut teile = Vec::new();
    let mut i = 0;
    while i < muster.len() {
        let rest = &muster[i..];
        let c = rest.chars().next().unwrap_or_default();
        if c == '{' {
            let innen = &rest[1..];
            if let Some(ende) = innen.find(['{', '}'])
                && innen.as_bytes()[ende] == b'}'
            {
                teile.push(Teil::Platzhalter(&innen[..ende]));
                i += 1 + ende + 1;
                continue;
            }
        }
        teile.push(Teil::Zeichen(c));
        i += c.len_utf8();
    }
    teile
}

fn ist_nummer_platzhalter(name: &str) -> bool {
    (1..=8).contains(&name.len()) && name.bytes().all(|b| b == b'N')
}

/// Prüft ein Muster. Fehlermeldung (deutsch) oder `None`; dieselben Texte wie `musterFehler` in numbering.ts.
pub fn muster_fehler(muster: &str) -> Option<String> {
    if muster.trim().is_empty() {
        return Some("Das Muster darf nicht leer sein.".into());
    }
    if muster.chars().count() > MAX_LAENGE {
        return Some(format!(
            "Das Muster darf höchstens {MAX_LAENGE} Zeichen lang sein."
        ));
    }
    let teile = zerlegen(muster);
    let mut nummern = 0;
    for t in &teile {
        if let Teil::Platzhalter(name) = t {
            if ist_nummer_platzhalter(name) {
                nummern += 1;
            } else if *name != "JJJJ" && *name != "JJ" {
                return Some(format!(
                    "Unbekannter Platzhalter {{{name}}}. Erlaubt: {{JJJJ}}, {{JJ}}, {{NNN}} …"
                ));
            }
        }
    }
    if nummern == 0 {
        return Some("Das Muster braucht eine laufende Nummer, z. B. {NNN}.".into());
    }
    if nummern > 1 {
        return Some("Das Muster darf nur eine laufende Nummer enthalten.".into());
    }
    let zeichen = teile.iter().filter_map(|t| match t {
        Teil::Zeichen(c) => Some(*c),
        Teil::Platzhalter(_) => None,
    });
    let mut erlaubt = true;
    for c in zeichen {
        if c == '{' || c == '}' {
            return Some("Geschweifte Klammern nur für Platzhalter verwenden.".into());
        }
        if !(c.is_alphabetic() || c.is_ascii_digit() || matches!(c, '-' | '_' | '/' | '.')) {
            erlaubt = false;
        }
    }
    if !erlaubt {
        return Some("Erlaubt sind Buchstaben, Ziffern und - _ / . (keine Leerzeichen).".into());
    }
    None
}

/// Enthält das Muster ein Jahr? Dann beginnt der Kreis jedes Jahr neu.
pub fn ist_jahresabhaengig(muster: &str) -> bool {
    zerlegen(muster)
        .iter()
        .any(|t| matches!(t, Teil::Platzhalter("JJJJ" | "JJ")))
}

/// Nummer nach Muster, z. B. `format_nummer("RE-{JJJJ}-{NNN}", 2026, 14)` = `RE-2026-014`.
pub fn format_nummer(muster: &str, jahr: i64, laufend: i64) -> Result<String, String> {
    if let Some(f) = muster_fehler(muster) {
        return Err(format!("Ungültiges Muster „{muster}“: {f}"));
    }
    if laufend < 1 {
        return Err(format!("Laufende Nummer {laufend} ist ungültig"));
    }
    if ist_jahresabhaengig(muster) && !(1000..=9999).contains(&jahr) {
        return Err(format!("Jahr {jahr} ist ungültig"));
    }
    let mut aus = String::new();
    for t in zerlegen(muster) {
        match t {
            Teil::Zeichen(c) => aus.push(c),
            Teil::Platzhalter("JJJJ") => aus.push_str(&jahr.to_string()),
            Teil::Platzhalter("JJ") => aus.push_str(&format!("{:02}", jahr % 100)),
            Teil::Platzhalter(n) => aus.push_str(&format!("{laufend:0>breite$}", breite = n.len())),
        }
    }
    Ok(aus)
}

/// Zeile aus der Tabelle nummernkreise (ohne id).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Kreis {
    pub muster: String,
    /// 0 = noch nie benutzt bzw. jahresunabhängig
    pub jahr: i64,
    pub naechste: i64,
}

/// Ergebnis von `naechste_nummer`: die Nummer und der neue Stand (jahr, naechste) des Kreises.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Vergabe {
    pub nummer: String,
    pub laufend: i64,
    pub jahr: i64,
    pub naechste: i64,
}

/// Nächste Nummer eines Kreises im Jahr `jahr_jetzt`, ohne etwas zu speichern (wie `naechsteNummer` in numbering.ts).
/// - Jahresabhängig und neues Jahr ⇒ beginnt bei 1, jahr wird gesetzt.
/// - Jahresabhängig und älteres Jahr als der Kreis ⇒ Fehler (ein Kreis hat nur einen Stand).
/// - Ohne Jahr im Muster ⇒ jahr bleibt 0, es wird weitergezählt.
pub fn naechste_nummer(kreis: &Kreis, jahr_jetzt: i64) -> Result<Vergabe, String> {
    if kreis.naechste < 1 {
        return Err(format!(
            "Nummernkreis-Stand {} ist ungültig",
            kreis.naechste
        ));
    }
    if !ist_jahresabhaengig(&kreis.muster) {
        let laufend = kreis.naechste;
        return Ok(Vergabe {
            nummer: format_nummer(&kreis.muster, jahr_jetzt, laufend)?,
            laufend,
            jahr: 0,
            naechste: laufend + 1,
        });
    }
    if jahr_jetzt < kreis.jahr {
        return Err(format!(
            "Der Nummernkreis steht schon auf {}; für {jahr_jetzt} kann keine Nummer mehr vergeben werden",
            kreis.jahr
        ));
    }
    let laufend = if jahr_jetzt > kreis.jahr {
        1
    } else {
        kreis.naechste
    };
    Ok(Vergabe {
        nummer: format_nummer(&kreis.muster, jahr_jetzt, laufend)?,
        laufend,
        jahr: jahr_jetzt,
        naechste: laufend + 1,
    })
}

/// Vergibt die nächste Nummer des Kreises `kreis_id` im Jahr `jahr` und speichert den neuen Stand.
/// Muss in einer offenen Transaktion laufen (zusammen mit dem Datensatz, der die Nummer bekommt): Schlägt danach
/// etwas fehl, wird auch der Zähler zurückgerollt, und es entsteht keine Lücke.
/// Das UPDATE prüft den gelesenen Stand mit (jahr und naechste wie gelesen); hat ihn inzwischen jemand anderes
/// verändert, bricht die Vergabe ab, statt eine Nummer doppelt zu vergeben.
pub async fn vergeben(
    conn: &mut SqliteConnection,
    kreis_id: &str,
    jahr: i64,
) -> Result<String, String> {
    vergeben_mit(conn, kreis_id, jahr, false).await
}

/// Wie `vergeben`, aber nie rückwärts: Jahr = max(Jahr des Kreises, `jahr_heute`).
/// Regel für Buchungsnummern: Maßgeblich ist das heutige (lokale) Datum, nicht das Zahlungsdatum. Wird im Januar
/// noch eine Zahlung vom Dezember erfasst, bekommt sie eine Nummer des neuen Jahres; das schlägt nie fehl, und die
/// Nummern laufen nie zurück (auch wenn die Uhr des Rechners einmal falsch ging).
pub async fn vergeben_fortlaufend(
    conn: &mut SqliteConnection,
    kreis_id: &str,
    jahr_heute: i64,
) -> Result<String, String> {
    vergeben_mit(conn, kreis_id, jahr_heute, true).await
}

async fn vergeben_mit(
    conn: &mut SqliteConnection,
    kreis_id: &str,
    jahr: i64,
    nie_rueckwaerts: bool,
) -> Result<String, String> {
    let zeile: Option<(String, i64, i64)> =
        sqlx::query_as("SELECT muster, jahr, naechste FROM nummernkreise WHERE id = ?")
            .bind(kreis_id)
            .fetch_optional(&mut *conn)
            .await
            .map_err(db_fehler)?;
    let Some((muster, alt_jahr, alt_naechste)) = zeile else {
        return Err(format!("Den Nummernkreis „{kreis_id}“ gibt es nicht."));
    };
    let kreis = Kreis {
        muster,
        jahr: alt_jahr,
        naechste: alt_naechste,
    };
    let jahr = if nie_rueckwaerts {
        jahr.max(alt_jahr)
    } else {
        jahr
    };
    // schon vergebene Nummern überspringen (gesenkter Zähler, eigene Nummern): nie doppelt, Lücken bleiben Lücken
    let mut v = naechste_nummer(&kreis, jahr)?;
    while nummer_vergeben(conn, kreis_id, &v.nummer).await? {
        let weiter = Kreis {
            muster: kreis.muster.clone(),
            jahr: v.jahr,
            naechste: v.naechste,
        };
        v = naechste_nummer(&weiter, jahr)?;
    }
    let geaendert = sqlx::query(
        "UPDATE nummernkreise SET jahr = ?, naechste = ? WHERE id = ? AND jahr = ? AND naechste = ?",
    )
    .bind(v.jahr)
    .bind(v.naechste)
    .bind(kreis_id)
    .bind(alt_jahr)
    .bind(alt_naechste)
    .execute(&mut *conn)
    .await
    .map_err(db_fehler)?
    .rows_affected();
    if geaendert != 1 {
        return Err(format!(
            "Der Nummernkreis „{kreis_id}“ wurde gleichzeitig verändert. Bitte noch einmal versuchen."
        ));
    }
    Ok(v.nummer)
}

/// Tabelle, in der die Nummern eines Kreises stehen (wie `nummernTabelle` in src/lib/queries/nummernkreise.ts).
/// Alle Belegarten teilen sich rechnungen.nummer (die automatische Vergabe meidet Nummern aller Arten), Stornobelege
/// zählen im Kreis ihres Originals.
pub fn nummern_tabelle(kreis_id: &str) -> &'static str {
    match kreis_id {
        "buchung" => "buchungen",
        "kunde" => "kunden",
        _ => "rechnungen",
    }
}

/// Gibt es die Nummer in der Tabelle des Kreises – oder gab es sie (gelöschte Buchung bzw. gelöschter Kunde, im
/// Protokoll mit der ganzen Zeile)? Dann wird sie nie (wieder) vergeben.
pub async fn nummer_vergeben(
    conn: &mut SqliteConnection,
    kreis_id: &str,
    nummer: &str,
) -> Result<bool, String> {
    let t = nummern_tabelle(kreis_id);
    let sql = format!(
        "SELECT EXISTS (SELECT 1 FROM {t} WHERE nummer = ?)
             OR EXISTS (SELECT 1 FROM protokoll WHERE tabelle = '{t}' AND aktion = 'geloescht'
                          AND json_valid(alt_json) AND json_extract(alt_json, '$.nummer') = ?)"
    );
    sqlx::query_scalar(&sql)
        .bind(nummer)
        .bind(nummer)
        .fetch_one(&mut *conn)
        .await
        .map_err(db_fehler)
}

/* ---------- Eigene Nummer für einen Beleg (Beleg-Maske, Erfassen) ---------- */

/// Prüft eine selbst eingetragene Belegnummer: keine Steuerzeichen (Zeilenumbruch, Tab …), höchstens `MAX_NUMMER`
/// Zeichen. Alles andere (Leerzeichen, #, Umlaute, eine schon vorhandene Nummer) ist erlaubt und im Frontend nur ein
/// Hinweis. Leer kommt hier nicht an (das Ausstellen macht daraus „ohne Nummer“ bzw. die automatische Nummer) und wird
/// als Fehler gemeldet, falls doch. Dieselben Texte wie `eigeneNummerFehler` in numbering.ts.
pub fn eigene_nummer_fehler(nummer: &str) -> Option<String> {
    let n = nummer.trim();
    if n.is_empty() {
        return Some("Bitte eine Belegnummer eintragen.".into());
    }
    if n.chars().count() > MAX_NUMMER {
        return Some(format!(
            "Die Nummer darf höchstens {MAX_NUMMER} Zeichen lang sein."
        ));
    }
    if n.chars().any(char::is_control) {
        return Some("Die Nummer darf keine Zeilenumbrüche oder Steuerzeichen enthalten.".into());
    }
    None
}

/// Werden Belegnummern automatisch vergeben (Einstellungen › Nummernkreise)? Standard: nein, man trägt sie selbst ein.
/// In der Transaktion des Ausstellens gelesen.
pub async fn automatisch(conn: &mut SqliteConnection) -> Result<bool, String> {
    let wert: Option<String> =
        sqlx::query_scalar("SELECT wert FROM einstellungen WHERE schluessel = ?")
            .bind(EINSTELLUNG_AUTO)
            .fetch_optional(&mut *conn)
            .await
            .map_err(db_fehler)?;
    Ok(matches!(
        wert.as_deref()
            .map(serde_json::from_str::<serde_json::Value>),
        Some(Ok(serde_json::Value::Bool(true)))
    ))
}

/// Größte laufende Nummer, die eine eigene Nummer in den Zähler übernehmen kann (wie ZAEHLER_MAX in numbering.ts).
pub const ZAEHLER_MAX: i64 = 99_999_999;

/// Laufender Teil einer Nummer, wenn sie genau zum Muster im Jahr `jahr` passt (wie `musterRegex` in numbering.ts:
/// Text und Jahr wörtlich, die laufende Nummer mit mindestens so vielen Ziffern, wie N dastehen). None, wenn sie nicht
/// passt, 0 ist oder über ZAEHLER_MAX liegt.
pub fn laufende_aus_nummer(muster: &str, jahr: i64, nummer: &str) -> Option<i64> {
    if muster_fehler(muster).is_some() {
        return None;
    }
    if ist_jahresabhaengig(muster) && !(1000..=9999).contains(&jahr) {
        return None;
    }
    // Text vor und nach der laufenden Nummer, mit eingesetztem Jahr
    let mut vorn = String::new();
    let mut hinten = String::new();
    let mut stellen = 0;
    for t in zerlegen(muster) {
        let ziel = if stellen == 0 { &mut vorn } else { &mut hinten };
        match t {
            Teil::Zeichen(c) => ziel.push(c),
            Teil::Platzhalter("JJJJ") => ziel.push_str(&jahr.to_string()),
            Teil::Platzhalter("JJ") => ziel.push_str(&format!("{:02}", jahr % 100)),
            Teil::Platzhalter(n) => stellen = n.len(),
        }
    }
    let mitte = nummer.strip_prefix(&vorn)?.strip_suffix(&hinten)?;
    if mitte.len() < stellen || !mitte.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let ziffern = mitte.trim_start_matches('0');
    if ziffern.len() > 8 {
        return None;
    }
    let laufend: i64 = if ziffern.is_empty() {
        0
    } else {
        ziffern.parse().ok()?
    };
    (1..=ZAEHLER_MAX).contains(&laufend).then_some(laufend)
}

/// Neuer Stand (jahr, naechste) des Kreises nach einer eigenen Nummer für einen Beleg vom Jahr `jahr_beleg`, damit die
/// automatische Vergabe nie mit ihr zusammenstößt; None = Zähler bleibt (passt nicht zum Muster, liegt darunter und
/// füllt eine Lücke, oder gehört zu einem älteren Jahr). Wie `standNachEigener` in numbering.ts.
pub fn stand_nach_eigener(kreis: &Kreis, jahr_beleg: i64, nummer: &str) -> Option<(i64, i64)> {
    let laufend = laufende_aus_nummer(&kreis.muster, jahr_beleg, nummer)?;
    if !ist_jahresabhaengig(&kreis.muster) {
        return (laufend >= kreis.naechste).then_some((0, laufend + 1));
    }
    if jahr_beleg > kreis.jahr {
        return Some((jahr_beleg, laufend + 1));
    }
    (jahr_beleg == kreis.jahr && laufend >= kreis.naechste).then_some((kreis.jahr, laufend + 1))
}

/// Ergebnis von `eigene_uebernehmen`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EigeneNummer {
    /// die bereinigte Nummer (ohne Leerraum außen)
    pub nummer: String,
    /// neuer Stand (jahr, naechste) des Kreises, falls er weitergestellt wurde
    pub stand: Option<(i64, i64)>,
    /// die Nummer gab es schon (nur ein Hinweis, fürs Protokoll)
    pub doppelt: bool,
}

/// Eigene Nummer übernehmen (in der Transaktion des Ausstellens): prüfen (leer, Steuerzeichen, Länge – eine schon
/// vorhandene Nummer ist erlaubt und wird nur gemeldet) und, wenn sie zum Muster passt und nicht unter dem Zähler
/// liegt, den Zähler dahinter stellen – mit demselben Schutz wie `vergeben` (UPDATE nur auf den gelesenen Stand) und
/// einem Protokolleintrag für den Kreis.
pub async fn eigene_uebernehmen(
    conn: &mut SqliteConnection,
    kreis_id: &str,
    jahr_beleg: i64,
    nummer: &str,
    zeitpunkt: &str,
) -> Result<EigeneNummer, String> {
    let nummer = nummer.trim();
    if let Some(f) = eigene_nummer_fehler(nummer) {
        return Err(format!("Eigene Nummer: {f}"));
    }
    let doppelt = nummer_vergeben(conn, kreis_id, nummer).await?;
    let zeile: Option<(String, i64, i64)> =
        sqlx::query_as("SELECT muster, jahr, naechste FROM nummernkreise WHERE id = ?")
            .bind(kreis_id)
            .fetch_optional(&mut *conn)
            .await
            .map_err(db_fehler)?;
    let Some((muster, alt_jahr, alt_naechste)) = zeile else {
        return Err(format!("Den Nummernkreis „{kreis_id}“ gibt es nicht."));
    };
    let kreis = Kreis {
        muster,
        jahr: alt_jahr,
        naechste: alt_naechste,
    };
    let stand = stand_nach_eigener(&kreis, jahr_beleg, nummer);
    if let Some((jahr, naechste)) = stand {
        let geaendert = sqlx::query(
            "UPDATE nummernkreise SET jahr = ?, naechste = ? WHERE id = ? AND jahr = ? AND naechste = ?",
        )
        .bind(jahr)
        .bind(naechste)
        .bind(kreis_id)
        .bind(alt_jahr)
        .bind(alt_naechste)
        .execute(&mut *conn)
        .await
        .map_err(db_fehler)?
        .rows_affected();
        if geaendert != 1 {
            return Err(format!(
                "Der Nummernkreis „{kreis_id}“ wurde gleichzeitig verändert. Bitte noch einmal versuchen."
            ));
        }
        // Stammdaten mit Textschlüssel: datensatz_id 0, Kreis-ID in `schluessel` (Migration 0003)
        let alt = serde_json::json!({ "jahr": alt_jahr, "naechste": alt_naechste }).to_string();
        let neu =
            serde_json::json!({ "jahr": jahr, "naechste": naechste, "eigene_nummer": nummer })
                .to_string();
        sqlx::query(
            "INSERT INTO protokoll (zeitpunkt, tabelle, datensatz_id, aktion, alt_json, neu_json, schluessel)
             VALUES (?, 'nummernkreise', 0, 'geaendert', ?, ?, ?)",
        )
        .bind(zeitpunkt)
        .bind(alt)
        .bind(neu)
        .bind(kreis_id)
        .execute(&mut *conn)
        .await
        .map_err(db_fehler)?;
    }
    Ok(EigeneNummer {
        nummer: nummer.to_string(),
        stand,
        doppelt,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::datenbank::testhilfe::test_db;

    fn kreis(muster: &str, jahr: i64, naechste: i64) -> Kreis {
        Kreis {
            muster: muster.into(),
            jahr,
            naechste,
        }
    }

    #[test]
    fn standardmuster_wie_in_der_anleitung() {
        assert_eq!(
            format_nummer("QU-{JJJJ}-{NNN}", 2026, 105).unwrap(),
            "QU-2026-105"
        );
        assert_eq!(
            format_nummer("RE-{JJJJ}-{NNN}", 2026, 14).unwrap(),
            "RE-2026-014"
        );
        assert_eq!(
            format_nummer("{JJJJ}-{NNNN}", 2026, 1).unwrap(),
            "2026-0001"
        );
        assert_eq!(format_nummer("K-{NNNN}", 0, 12).unwrap(), "K-0012");
    }

    #[test]
    fn schneidet_grosse_nummern_nicht_ab() {
        assert_eq!(
            format_nummer("RE-{JJJJ}-{NNN}", 2026, 1000).unwrap(),
            "RE-2026-1000"
        );
        assert_eq!(format_nummer("K-{NNNN}", 0, 123456).unwrap(), "K-123456");
    }

    #[test]
    fn zweistelliges_jahr_und_beliebige_stellen() {
        assert_eq!(
            format_nummer("R{JJ}/{NNNNN}", 2026, 42).unwrap(),
            "R26/00042"
        );
        assert_eq!(format_nummer("{N}", 0, 3).unwrap(), "3");
        assert_eq!(format_nummer("{NNN}-{JJJJ}", 2030, 9).unwrap(), "009-2030");
        assert_eq!(format_nummer("R{JJ}-{NN}", 2005, 1).unwrap(), "R05-01");
        assert_eq!(
            format_nummer("Gü_{JJ}/{NNN}.x", 2026, 7).unwrap(),
            "Gü_26/007.x"
        );
    }

    #[test]
    fn ungueltige_eingaben() {
        assert!(
            format_nummer("RE-{JJJJ}", 2026, 1)
                .unwrap_err()
                .contains("laufende Nummer")
        );
        assert!(format_nummer("RE-{NNN}", 2026, 0).is_err());
        assert!(
            format_nummer("RE-{JJJJ}-{NNN}", 0, 1)
                .unwrap_err()
                .contains("Jahr 0")
        );
        assert!(format_nummer("RE-{JJJJ}-{NNN}", 26, 1).is_err());
    }

    #[test]
    fn musterfehler_wie_im_frontend() {
        let faelle = [
            ("", "leer"),
            ("   ", "leer"),
            ("RE-{JJJJ}", "laufende Nummer"),
            ("RE-{NNN}-{NN}", "nur eine"),
            ("RE-{MM}-{NNN}", "Unbekannter Platzhalter {MM}"),
            ("RE-{nnn}", "Unbekannter"),
            ("RE-{NNNNNNNNN}", "Unbekannter"),
            ("RE {NNN}", "keine Leerzeichen"),
            ("RE-{NNN}}", "Geschweifte"),
            ("RE-{{NNN}", "Geschweifte"),
            ("RE\\{NNN}", "Erlaubt sind"),
            ("RE-$-{NNN}", "Erlaubt sind"),
        ];
        for (muster, teil) in faelle {
            let f = muster_fehler(muster).unwrap_or_default();
            assert!(f.contains(teil), "„{muster}“ ⇒ „{f}“, erwartet „{teil}“");
        }
        let lang = format!("{}{{N}}", "R".repeat(41));
        assert!(muster_fehler(&lang).unwrap().contains("höchstens 40"));
        for m in [
            "{JJJJ}-{NNNN}",
            "RE-{JJJJ}-{NNN}",
            "QU-{JJJJ}-{NNN}",
            "AN-{JJJJ}-{NNN}",
            "EB-{JJJJ}-{NNN}",
            "K-{NNNN}",
        ] {
            assert_eq!(muster_fehler(m), None, "{m}");
        }
    }

    #[test]
    fn erkennt_das_jahr_im_muster() {
        assert!(ist_jahresabhaengig("RE-{JJJJ}-{NNN}"));
        assert!(ist_jahresabhaengig("R{JJ}{NNN}"));
        assert!(!ist_jahresabhaengig("K-{NNNN}"));
    }

    #[test]
    fn naechste_nummer_wie_im_frontend() {
        let quittung = kreis("QU-{JJJJ}-{NNN}", 2026, 105);
        let v = naechste_nummer(&quittung, 2026).unwrap();
        assert_eq!(
            v,
            Vergabe {
                nummer: "QU-2026-105".into(),
                laufend: 105,
                jahr: 2026,
                naechste: 106
            }
        );
        let v = naechste_nummer(&quittung, 2027).unwrap();
        assert_eq!(
            (v.nummer.as_str(), v.jahr, v.naechste),
            ("QU-2027-001", 2027, 2)
        );
        // frischer Kreis aus der Startmigration
        let v = naechste_nummer(&kreis("{JJJJ}-{NNNN}", 0, 1), 2026).unwrap();
        assert_eq!(
            (v.nummer.as_str(), v.jahr, v.naechste),
            ("2026-0001", 2026, 2)
        );
        // abgeschlossenes Jahr
        assert!(
            naechste_nummer(&quittung, 2025)
                .unwrap_err()
                .contains("2025")
        );
        // Kunde ohne Jahr
        let kunde = kreis("K-{NNNN}", 0, 12);
        let v = naechste_nummer(&kunde, 2031).unwrap();
        assert_eq!((v.nummer.as_str(), v.jahr, v.naechste), ("K-0012", 0, 13));
        // kaputter Stand
        assert!(naechste_nummer(&kreis("QU-{JJJJ}-{NNN}", 2026, 0), 2026).is_err());
    }

    #[test]
    fn lueckenlos_hintereinander() {
        let mut k = kreis("RE-{JJJJ}-{NNN}", 0, 1);
        let mut nummern = Vec::new();
        for jahr in [2026, 2026, 2026, 2027, 2027] {
            let v = naechste_nummer(&k, jahr).unwrap();
            nummern.push(v.nummer);
            k.jahr = v.jahr;
            k.naechste = v.naechste;
        }
        assert_eq!(
            nummern,
            [
                "RE-2026-001",
                "RE-2026-002",
                "RE-2026-003",
                "RE-2027-001",
                "RE-2027-002"
            ]
        );
    }

    async fn stand(c: &mut SqliteConnection, id: &str) -> (i64, i64) {
        sqlx::query_as("SELECT jahr, naechste FROM nummernkreise WHERE id = ?")
            .bind(id)
            .fetch_one(c)
            .await
            .unwrap()
    }

    #[test]
    fn vergabe_in_der_datenbank() {
        tauri::async_runtime::block_on(async {
            let mut c = test_db().await;
            assert_eq!(
                vergeben(&mut c, "buchung", 2026).await.unwrap(),
                "2026-0001"
            );
            assert_eq!(
                vergeben(&mut c, "buchung", 2026).await.unwrap(),
                "2026-0002"
            );
            assert_eq!(stand(&mut c, "buchung").await, (2026, 3));
            // Jahreswechsel: beginnt bei 1
            assert_eq!(
                vergeben(&mut c, "buchung", 2027).await.unwrap(),
                "2027-0001"
            );
            // streng: zurück ins alte Jahr geht nicht, der Stand bleibt
            assert!(vergeben(&mut c, "buchung", 2026).await.is_err());
            assert_eq!(stand(&mut c, "buchung").await, (2027, 2));
            // nie rückwärts: altes Jahr ⇒ Nummer im Jahr des Kreises
            assert_eq!(
                vergeben_fortlaufend(&mut c, "buchung", 2026).await.unwrap(),
                "2027-0002"
            );
            assert_eq!(
                vergeben_fortlaufend(&mut c, "buchung", 2028).await.unwrap(),
                "2028-0001"
            );
            // Kunde: jahresunabhängig, jahr bleibt 0
            assert_eq!(vergeben(&mut c, "kunde", 2026).await.unwrap(), "K-0001");
            assert_eq!(vergeben(&mut c, "kunde", 2030).await.unwrap(), "K-0002");
            assert_eq!(stand(&mut c, "kunde").await, (0, 3));
            assert!(vergeben(&mut c, "gibtsnicht", 2026).await.is_err());
        });
    }

    #[test]
    fn eigene_nummer_pruefen_wie_im_frontend() {
        // ungewöhnliche Zeichen sind erlaubt (im Frontend nur ein Hinweis)
        for ok in [
            "RE-2026-012",
            "Gü_26/7.a",
            "2026/A-1",
            " RE-1 ",
            "RE 2026",
            "RE#1",
            "RE\\1",
            "R&D {7} 100%",
        ] {
            assert_eq!(eigene_nummer_fehler(ok), None, "{ok}");
        }
        let faelle = [
            ("", "eintragen"),
            ("   ", "eintragen"),
            ("RE\n7", "Zeilenumbrüche"),
            ("RE\t7", "Steuerzeichen"),
            ("RE\u{7}7", "Steuerzeichen"),
        ];
        for (n, teil) in faelle {
            let f = eigene_nummer_fehler(n).unwrap_or_default();
            assert!(f.contains(teil), "„{n}“ ⇒ „{f}“, erwartet „{teil}“");
        }
        assert!(
            eigene_nummer_fehler(&"R".repeat(61))
                .unwrap()
                .contains("höchstens 60")
        );
        assert_eq!(eigene_nummer_fehler(&"Ü".repeat(60)), None);
    }

    #[test]
    fn automatisch_nur_mit_einstellung() {
        tauri::async_runtime::block_on(async {
            let mut c = test_db().await;
            assert!(!automatisch(&mut c).await.unwrap(), "Standard: aus");
            for (wert, an) in [
                ("true", true),
                ("false", false),
                ("\"true\"", false),
                ("1", false),
                ("kaputt", false),
            ] {
                sqlx::query(
                    "INSERT INTO einstellungen (schluessel, wert) VALUES (?, ?)
                     ON CONFLICT (schluessel) DO UPDATE SET wert = excluded.wert",
                )
                .bind(EINSTELLUNG_AUTO)
                .bind(wert)
                .execute(&mut c)
                .await
                .unwrap();
                assert_eq!(automatisch(&mut c).await.unwrap(), an, "{wert}");
            }
        });
    }

    #[test]
    fn laufende_nummer_aus_dem_muster_lesen() {
        let m = "RE-{JJJJ}-{NNN}";
        assert_eq!(laufende_aus_nummer(m, 2026, "RE-2026-012"), Some(12));
        assert_eq!(laufende_aus_nummer(m, 2026, "RE-2026-1000"), Some(1000));
        assert_eq!(laufende_aus_nummer(m, 2026, "RE-2026-12"), None); // zu wenige Stellen
        assert_eq!(laufende_aus_nummer(m, 2027, "RE-2026-012"), None); // anderes Jahr
        assert_eq!(laufende_aus_nummer(m, 2026, "RE-2026-000"), None);
        assert_eq!(laufende_aus_nummer(m, 2026, "RE-2026-01a"), None);
        assert_eq!(laufende_aus_nummer(m, 2026, "XRE-2026-012"), None);
        assert_eq!(laufende_aus_nummer(m, 2026, "RE-2026-123456789"), None); // über ZAEHLER_MAX
        assert_eq!(laufende_aus_nummer("K-{NNNN}", 0, "K-0012"), Some(12));
        assert_eq!(laufende_aus_nummer("{NNN}{JJ}", 2026, "00726"), Some(7));
        assert_eq!(laufende_aus_nummer("R{JJ}/{NN}", 2026, "R26/05"), Some(5));
        assert_eq!(laufende_aus_nummer("RE-{JJJJ}", 2026, "RE-2026"), None); // ungültiges Muster
    }

    #[test]
    fn zaehler_nach_eigener_nummer() {
        let k = kreis("RE-{JJJJ}-{NNN}", 2026, 7);
        // passt und liegt auf/über dem Zähler ⇒ dahinter
        assert_eq!(
            stand_nach_eigener(&k, 2026, "RE-2026-012"),
            Some((2026, 13))
        );
        assert_eq!(stand_nach_eigener(&k, 2026, "RE-2026-007"), Some((2026, 8)));
        // darunter: Lücke, Zähler bleibt
        assert_eq!(stand_nach_eigener(&k, 2026, "RE-2026-003"), None);
        // passt nicht zum Muster
        assert_eq!(stand_nach_eigener(&k, 2026, "2026/12"), None);
        // neues Jahr ⇒ Kreis springt ins Jahr des Belegs
        assert_eq!(stand_nach_eigener(&k, 2027, "RE-2027-005"), Some((2027, 6)));
        // älteres Jahr ⇒ keine Änderung
        assert_eq!(stand_nach_eigener(&k, 2025, "RE-2025-099"), None);
        // frischer Kreis
        let frisch = kreis("RE-{JJJJ}-{NNN}", 0, 1);
        assert_eq!(
            stand_nach_eigener(&frisch, 2026, "RE-2026-015"),
            Some((2026, 16))
        );
        // ohne Jahr
        let kunde = kreis("K-{NNNN}", 0, 12);
        assert_eq!(stand_nach_eigener(&kunde, 2030, "K-0020"), Some((0, 21)));
        assert_eq!(stand_nach_eigener(&kunde, 2030, "K-0011"), None);
    }

    async fn rechnung_mit_nummer(c: &mut SqliteConnection, nummer: &str) {
        sqlx::query(
            "INSERT INTO rechnungen (art, nummer, status, erstellt_am, geaendert_am)
             VALUES ('rechnung', ?, 'offen', 'x', 'x')",
        )
        .bind(nummer)
        .execute(c)
        .await
        .unwrap();
    }

    #[test]
    fn automatische_vergabe_ueberspringt_vorhandene_nummern() {
        tauri::async_runtime::block_on(async {
            let mut c = test_db().await;
            // z. B. nach einer eigenen Nummer unter dem Zähler oder einem gesenkten Zähler
            rechnung_mit_nummer(&mut c, "RE-2026-001").await;
            rechnung_mit_nummer(&mut c, "RE-2026-002").await;
            rechnung_mit_nummer(&mut c, "RE-2026-004").await;
            assert_eq!(
                vergeben_fortlaufend(&mut c, "rechnung", 2026)
                    .await
                    .unwrap(),
                "RE-2026-003"
            );
            assert_eq!(stand(&mut c, "rechnung").await, (2026, 4));
            assert_eq!(
                vergeben_fortlaufend(&mut c, "rechnung", 2026)
                    .await
                    .unwrap(),
                "RE-2026-005"
            );
            assert_eq!(stand(&mut c, "rechnung").await, (2026, 6));
            // Lücken werden nie rückwärts gefüllt: Zähler auf 6, frei wäre nur noch 3 (schon vergeben) – weiter mit 6
            assert_eq!(
                vergeben_fortlaufend(&mut c, "rechnung", 2026)
                    .await
                    .unwrap(),
                "RE-2026-006"
            );
            // Nummern aus anderen Kreisen derselben Tabelle zählen auch (alle Belegarten in rechnungen)
            assert_eq!(nummern_tabelle("storno"), "rechnungen");
            assert!(
                nummer_vergeben(&mut c, "quittung", "RE-2026-004")
                    .await
                    .unwrap()
            );
            assert!(
                !nummer_vergeben(&mut c, "quittung", "RE-2026-007")
                    .await
                    .unwrap()
            );
            // gelöschte Buchung: ihre Nummer gab es, sie wird nie wieder vergeben
            sqlx::query(
                "INSERT INTO protokoll (zeitpunkt, tabelle, datensatz_id, aktion, alt_json)
                 VALUES ('x', 'buchungen', 9, 'geloescht', '{\"nummer\":\"2026-0001\"}')",
            )
            .execute(&mut c)
            .await
            .unwrap();
            assert_eq!(
                vergeben_fortlaufend(&mut c, "buchung", 2026).await.unwrap(),
                "2026-0002"
            );
        });
    }

    #[test]
    fn eigene_nummer_stellt_den_zaehler_weiter() {
        tauri::async_runtime::block_on(async {
            let mut c = test_db().await;
            assert_eq!(
                vergeben_fortlaufend(&mut c, "rechnung", 2026)
                    .await
                    .unwrap(),
                "RE-2026-001"
            );
            // passt zum Muster und liegt darüber ⇒ Zähler dahinter, protokolliert
            let n = eigene_uebernehmen(&mut c, "rechnung", 2026, " RE-2026-012 ", "t1")
                .await
                .unwrap();
            assert_eq!(
                n,
                EigeneNummer {
                    nummer: "RE-2026-012".into(),
                    stand: Some((2026, 13)),
                    doppelt: false
                }
            );
            assert_eq!(stand(&mut c, "rechnung").await, (2026, 13));
            let (schluessel, neu): (String, String) = sqlx::query_as(
                "SELECT schluessel, neu_json FROM protokoll WHERE tabelle = 'nummernkreise'",
            )
            .fetch_one(&mut c)
            .await
            .unwrap();
            assert_eq!(schluessel, "rechnung");
            assert!(neu.contains("\"naechste\":13") && neu.contains("RE-2026-012"));
            // darunter: Lücke, Zähler bleibt, kein weiterer Eintrag
            let n = eigene_uebernehmen(&mut c, "rechnung", 2026, "RE-2026-005", "t2")
                .await
                .unwrap();
            assert_eq!(n.stand, None);
            assert_eq!(stand(&mut c, "rechnung").await, (2026, 13));
            let eintraege: i64 = sqlx::query_scalar(
                "SELECT count(*) FROM protokoll WHERE tabelle = 'nummernkreise'",
            )
            .fetch_one(&mut c)
            .await
            .unwrap();
            assert_eq!(eintraege, 1);
            // ganz anderes Format: Zähler bleibt
            eigene_uebernehmen(&mut c, "rechnung", 2026, "ALT/4711", "t3")
                .await
                .unwrap();
            assert_eq!(stand(&mut c, "rechnung").await, (2026, 13));
            // schon vorhanden: erlaubt, nur gemeldet (auch über die Belegarten hinweg); Zähler bleibt
            rechnung_mit_nummer(&mut c, "RE-2026-020").await;
            let n = eigene_uebernehmen(&mut c, "quittung", 2026, "RE-2026-020", "t4")
                .await
                .unwrap();
            assert!(n.doppelt && n.stand.is_none());
            // ungewöhnliche Zeichen: erlaubt; Zeilenumbruch nicht
            let n = eigene_uebernehmen(&mut c, "rechnung", 2026, "RE 7 #ä", "t4")
                .await
                .unwrap();
            assert_eq!((n.nummer.as_str(), n.doppelt), ("RE 7 #ä", false));
            let f = eigene_uebernehmen(&mut c, "rechnung", 2026, "RE\n7", "t4")
                .await
                .unwrap_err();
            assert!(f.contains("Zeilenumbrüche"), "{f}");
            // neues Jahr: Kreis springt ins Jahr des Belegs; älteres Jahr: keine Änderung
            eigene_uebernehmen(&mut c, "rechnung", 2027, "RE-2027-003", "t5")
                .await
                .unwrap();
            assert_eq!(stand(&mut c, "rechnung").await, (2027, 4));
            eigene_uebernehmen(&mut c, "rechnung", 2026, "RE-2026-050", "t6")
                .await
                .unwrap();
            assert_eq!(stand(&mut c, "rechnung").await, (2027, 4));
            assert_eq!(
                vergeben_fortlaufend(&mut c, "rechnung", 2026)
                    .await
                    .unwrap(),
                "RE-2027-004"
            );
        });
    }
}
