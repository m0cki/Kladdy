/* Typst-Satz aufrufen (src-tauri/src/typst_beleg.rs): PDF-Bytes bzw. eine SVG je Seite für die Vorschau.
 * Genutzt beim Ausstellen und „PDF nachholen“ (belegpdf.ts), für Entwürfe (Cache) und die Live-Vorschau
 * (components/belege/TypstVorschau.tsx). ANLEITUNG §7.7, §7.8 */
import { invoke } from '@tauri-apps/api/core';
import type { BelegDruck } from './druck';

/** Nutzlast für `invoke`: Bilder als Zahlenliste (Vec<u8> in Rust). */
export const druckNutzlast = (d: BelegDruck) => ({
  ...d,
  logo: d.logo ? Array.from(d.logo) : null,
  girocode: d.girocode ? Array.from(d.girocode) : null,
});

/** PDF setzen; mit `ablage` (Dateiname) liegt es danach auch im Cache (für `pdf_oeffnen`, nur Entwürfe). */
export async function belegPdfTypst(d: BelegDruck, ablage: string | null = null): Promise<Uint8Array> {
  const buf = await invoke<ArrayBuffer>('beleg_pdf', { druck: druckNutzlast(d), ablage });
  return new Uint8Array(buf);
}

export const belegVorschauTypst = (d: BelegDruck): Promise<string[]> => invoke<string[]>('beleg_vorschau', { druck: druckNutzlast(d) });

/** Mit `ablage` gesetztes PDF (Cache, src-tauri/src/pdf_cache.rs) in der Standard-App öffnen. */
export const pdfOeffnen = (name: string): Promise<void> => invoke<void>('pdf_oeffnen', { name });
