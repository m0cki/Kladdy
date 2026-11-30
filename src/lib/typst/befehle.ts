/* Typst-Satz aufrufen (src-tauri/src/typst_beleg.rs): PDF-Bytes bzw. eine SVG je Seite für die Vorschau.
 * Phase 1: noch an keiner Stelle der Oberfläche angebunden (die App druckt weiter mit LaTeX). ANLEITUNG §7.7 */
import { invoke } from '@tauri-apps/api/core';
import type { BelegDruck } from './druck';

/** Nutzlast für `invoke`: Bilder als Zahlenliste (Vec<u8> in Rust), wie compile_latex die Assets schickt. */
export const druckNutzlast = (d: BelegDruck) => ({
  ...d,
  logo: d.logo ? Array.from(d.logo) : null,
  girocode: d.girocode ? Array.from(d.girocode) : null,
});

export async function belegPdfTypst(d: BelegDruck): Promise<Uint8Array> {
  const buf = await invoke<ArrayBuffer>('beleg_pdf', { druck: druckNutzlast(d) });
  return new Uint8Array(buf);
}

export const belegVorschauTypst = (d: BelegDruck): Promise<string[]> => invoke<string[]>('beleg_vorschau', { druck: druckNutzlast(d) });
