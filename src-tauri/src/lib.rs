//! Kladdy – Tauri-Hülle.
//! Hier werden Plugins, die native Menüleiste und Commands registriert.

mod atomar;
mod belege;
mod buchungen;
mod buchungspositionen;
mod datenbank;
mod datenpruefung;
// Demo-Daten nur in der Entwicklung (`npm run tauri dev`): im Release-Build gibt es weder Modul noch Commands.
#[cfg(debug_assertions)]
mod demo;
mod firmenlogo;
mod kunden;
mod liquiditaet;
#[cfg(test)]
mod migrationsschutz;
mod nummern;
mod papierbelege;
mod pdf_cache;
mod rechnungen;
mod sicherungen;
mod termine;
mod typst_beleg;
mod zielsicherung;

use tauri::menu::{Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Runtime};

/// Name des Events, über das Menü-Klicks an das Frontend gehen. Nutzlast: die ID des Menüpunkts.
const MENU_EVENT: &str = "menu";

/// IDs der eigenen Menüpunkte. Das Frontend (src/lib/menu.ts) kennt dieselben IDs.
const MENU_IDS: &[&str] = &[
    "ueber",
    "erfassen",
    "quittung",
    "rechnung",
    "importieren",
    "export",
    "updates",
    "hell-dunkel",
    "seitenleiste",
];

fn build_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let item = |id: &str, text: &str, accel: Option<&str>| {
        let b = MenuItemBuilder::with_id(id, text);
        match accel {
            Some(a) => b.accelerator(a).build(app),
            None => b.build(app),
        }
    };

    let ueber = item("ueber", "Über Kladdy", None)?;
    let app_menu = SubmenuBuilder::new(app, "Kladdy")
        .item(&ueber)
        .separator()
        .services_with_text("Dienste")
        .separator()
        .hide_with_text("Kladdy ausblenden")
        .hide_others_with_text("Andere ausblenden")
        .show_all_with_text("Alle einblenden")
        .separator()
        .quit_with_text("Kladdy beenden")
        .build()?;

    let erfassen = item("erfassen", "Erfassen …", Some("CmdOrCtrl+N"))?;
    let quittung = item("quittung", "Quittung schreiben …", None)?;
    let rechnung = item("rechnung", "Rechnung schreiben …", None)?;
    let importieren = item("importieren", "Beleg importieren …", Some("CmdOrCtrl+O"))?;
    let export = item("export", "Export …", None)?;
    let updates = item("updates", "Nach Updates suchen …", None)?;
    let ablage = SubmenuBuilder::new(app, "Ablage")
        .item(&erfassen)
        .item(&quittung)
        .item(&rechnung)
        .separator()
        .item(&importieren)
        .separator()
        .item(&export)
        .separator()
        .item(&updates)
        .separator()
        .close_window_with_text("Fenster schließen")
        .build()?;

    // Bearbeiten-Menü unbedingt behalten: ohne diese Einträge gehen ⌘C/⌘V/⌘Z in Eingabefeldern nicht (§3.1).
    let bearbeiten = SubmenuBuilder::new(app, "Bearbeiten")
        .undo_with_text("Widerrufen")
        .redo_with_text("Wiederholen")
        .separator()
        .cut_with_text("Ausschneiden")
        .copy_with_text("Kopieren")
        .paste_with_text("Einsetzen")
        .select_all_with_text("Alles auswählen")
        .build()?;

    let hell_dunkel = item(
        "hell-dunkel",
        "Hell/Dunkel umschalten",
        Some("CmdOrCtrl+Shift+L"),
    )?;
    let seitenleiste = item(
        "seitenleiste",
        "Seitenleiste ein-/ausblenden",
        Some("CmdOrCtrl+Backslash"),
    )?;
    let darstellung = SubmenuBuilder::new(app, "Darstellung")
        .item(&hell_dunkel)
        .item(&seitenleiste)
        .separator()
        .fullscreen_with_text("Vollbildmodus")
        .build()?;

    let fenster = SubmenuBuilder::new(app, "Fenster")
        .minimize_with_text("Im Dock ablegen")
        .maximize_with_text("Zoomen")
        .separator()
        .bring_all_to_front_with_text("Alle nach vorne bringen")
        .build()?;

    MenuBuilder::new(app)
        .items(&[&app_menu, &ablage, &bearbeiten, &darstellung, &fenster])
        .build()
}

/// Für den Updater (src/lib/updates.ts): Debug-Build (`npm run tauri dev`)? Dort wird nie installiert, weil die App
/// keine `.app` ist und der Updater sonst `src-tauri/target/debug` durch das Release-Bundle ersetzt (§3.2 Punkt 5).
#[tauri::command]
fn ist_entwicklerversion() -> bool {
    cfg!(debug_assertions)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Nur Entwicklung: Demo-Modus aus der Markierung lesen, bevor jemand die Datenbank-URL abfragt.
    #[cfg(debug_assertions)]
    let builder = builder.plugin(demo::modus_plugin());
    builder
        // Datenbank (§5): erst wiederherstellen (falls vorgemerkt) und sichern, dann darf das SQL-Plugin migrieren –
        // Reihenfolge nicht vertauschen. Scheitert die Sicherung vor Migrationen, bleibt die Datei zu
        // (`datenbank_url`); die Meldung liefert `sicherung_status`, alles andere `sicherungen_start_bericht`.
        .plugin(datenbank::sicherungs_plugin())
        .plugin(datenbank::sql_plugin())
        .invoke_handler(tauri::generate_handler![
            datenbank::datenbank_url,
            datenbank::sicherung_status,
            datenpruefung::datenbank_sperre,
            datenpruefung::datenbank_ladefehler,
            datenpruefung::migration_pruefen,
            datenpruefung::belegdateien_pruefen,
            sicherungen::sicherung_anlegen,
            sicherungen::sicherungen_auflisten,
            sicherungen::sicherungen_ordner_zeigen,
            sicherungen::sicherung_wiederherstellen_vormerken,
            sicherungen::sicherungen_start_bericht,
            zielsicherung::sicherungsziel_status,
            zielsicherung::sicherungsziel_icloud,
            zielsicherung::sicherungsziel_einrichten,
            zielsicherung::sicherungsziel_zeigen,
            zielsicherung::zielsicherung_ausfuehren,
            zielsicherung::zielsicherung_pruefen,
            zielsicherung::zielsicherung_kopien,
            zielsicherung::zielsicherung_wiederherstellen,
            ist_entwicklerversion,
            buchungen::buchung_anlegen,
            buchungen::buchung_aendern,
            buchungen::buchung_stornieren,
            buchungen::buchung_loeschbar,
            buchungen::buchung_loeschen,
            papierbelege::papierbeleg_setzen,
            belege::beleg_pruefen,
            belege::beleg_anhaengen,
            belege::beleg_oeffnen,
            belege::beleg_zeigen,
            belege::beleg_pdf_lesen,
            belege::beleg_inhalt_lesen,
            firmenlogo::firmenlogo_quelle_lesen,
            firmenlogo::firmenlogo_ablegen,
            firmenlogo::firmenlogo_lesen,
            typst_beleg::beleg_pdf,
            typst_beleg::beleg_vorschau,
            kunden::kunde_anlegen,
            kunden::kunde_aendern,
            kunden::kunde_notiz,
            kunden::kunde_loeschen,
            kunden::link_oeffnen,
            liquiditaet::planposten_anlegen,
            liquiditaet::planposten_aendern,
            liquiditaet::planposten_loeschen,
            liquiditaet::wiederkehrend_anlegen,
            liquiditaet::wiederkehrend_aendern,
            liquiditaet::wiederkehrend_aktiv,
            liquiditaet::wiederkehrend_loeschen,
            liquiditaet::wiederkehrend_ueberspringen,
            liquiditaet::wiederkehrend_zuruecksetzen,
            liquiditaet::wiederkehrend_zuordnen,
            liquiditaet::buchung_wiederkehrend_loesen,
            pdf_cache::pdf_oeffnen,
            rechnungen::beleg_entwurf_speichern,
            rechnungen::beleg_entwurf_loeschen,
            rechnungen::beleg_ausstellen,
            rechnungen::beleg_bezahlt,
            rechnungen::beleg_zu_buchung,
            rechnungen::beleg_offen,
            rechnungen::beleg_angebot_status,
            rechnungen::beleg_umwandeln,
            rechnungen::beleg_stornieren,
            rechnungen::beleg_pdf_ablegen,
            rechnungen::beleg_scan_anhaengen,
            termine::termin_speichern,
            termine::termin_erledigt,
            termine::termin_nicht_erledigt,
            termine::termin_ohne_beleg,
            termine::termin_absagen,
            termine::termin_zuruecksetzen,
            termine::termin_loeschen,
            #[cfg(debug_assertions)]
            demo::demo_status,
            #[cfg(debug_assertions)]
            demo::demo_laden,
            #[cfg(debug_assertions)]
            demo::demo_entfernen
        ])
        // Updates aus der App heraus (§3.2): Prüfen/Laden/Installieren und danach Neustart.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // Dateiauswahl für Belege (⌘O „Beleg importieren“, Klick auf die Dropzone)
        .plugin(tauri_plugin_dialog::init())
        .menu(build_menu)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if MENU_IDS.contains(&id) {
                // Fehler beim Senden sind nicht kritisch (z. B. Fenster noch nicht geladen).
                let _ = app.emit(MENU_EVENT, id);
            }
        })
        .run(tauri::generate_context!())
        .expect("Fehler beim Starten von Kladdy");
}
