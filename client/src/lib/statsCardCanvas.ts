/** Browser side of the stats card: fonts, a hi-DPI canvas, PNG export and copy-to-clipboard. */
import type { AccentId } from './theme';
import { CARD_H, CARD_W, MONO, SANS, cardTheme, drawCard, font, layoutCard, type CardData } from './statsCard';

/** Make sure the app's web fonts are ready, or the canvas silently falls back to system fonts. */
async function loadFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  try {
    await Promise.all([font(600, 132, MONO), font(500, 24, MONO), font(400, 18, MONO), font(500, 38, SANS), font(400, 22, SANS)].map((f) => document.fonts.load(f)));
  } catch {
    /* offline / blocked fonts — draw with the fallbacks */
  }
}

/** Draw the card at `scale`× resolution (2 → 2400×1260, crisp on hi-DPI screens and in chats). */
export async function renderCard(data: CardData, accent: AccentId, scale = 2): Promise<HTMLCanvasElement> {
  await loadFonts();
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W * scale;
  canvas.height = CARD_H * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');
  ctx.scale(scale, scale);
  const measure = (text: string, f: string) => {
    ctx.font = f;
    return ctx.measureText(text).width;
  };
  drawCard(ctx, layoutCard(data, cardTheme(accent), measure));
  return canvas;
}

export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the PNG.'))), 'image/png'));
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Copying images needs the async Clipboard API with ClipboardItem (Chromium, Safari, recent Firefox). */
export function canCopyImage(): boolean {
  return typeof window !== 'undefined' && typeof window.ClipboardItem === 'function' && typeof navigator.clipboard?.write === 'function';
}

/**
 * Copy the PNG. The ClipboardItem gets a *promise* of the blob so the write starts inside the
 * click (Safari rejects clipboard writes that begin after an await).
 */
export async function copyPng(png: Promise<Blob>): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}
