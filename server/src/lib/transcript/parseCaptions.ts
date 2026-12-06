import type { CaptionCue } from './segment.js';

/**
 * User-supplied captions: SubRip (.srt), WebVTT (.vtt), or plain text. Timed formats keep
 * their timings; plain text gets timings spread evenly across the video (or a speaking-rate
 * estimate), so the player can still pause sentence by sentence — approximately.
 */

export type CaptionFormat = 'srt' | 'vtt' | 'text';

export interface ParsedCaptions {
  format: CaptionFormat;
  cues: CaptionCue[];
  /** True when timings were estimated (plain text). */
  estimated: boolean;
}

/** Typical conversational speaking rate, used when the video length isn't known. */
export const WORDS_PER_SECOND = 2.5;

const TIMING = /(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}/;

export function detectFormat(content: string): CaptionFormat {
  const head = content.replace(/^﻿/, '').trimStart();
  if (/^WEBVTT\b/.test(head)) return 'vtt';
  if (TIMING.test(content)) return 'srt';
  return 'text';
}

/** "01:02:03,456", "02:03.4", "2:03.45" → seconds. Returns NaN for malformed input. */
export function parseTimestamp(ts: string): number {
  const m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/.exec(ts.trim());
  if (!m) return Number.NaN;
  const [, h, min, s, frac] = m;
  return Number(h ?? 0) * 3600 + Number(min) * 60 + Number(s) + Number(`0.${frac}`);
}

/** Strip VTT/SRT inline markup: <v Speaker>, <i>, <c.color>, <00:00:01.000>, {\an8}. */
function stripMarkup(line: string): string {
  return line
    .replace(/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}>/g, '')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/\{\\[^}]*\}/g, '')
    .trim();
}

/** SRT and WebVTT share the block structure: optional id, a timing line, then text lines. */
export function parseTimedCaptions(content: string): CaptionCue[] {
  const blocks = content
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/);
  const cues: CaptionCue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const t = lines.findIndex((l) => l.includes('-->'));
    if (t < 0) continue; // WEBVTT header, NOTE, STYLE, REGION, stray text
    const [startRaw = '', rest = ''] = lines[t]!.split('-->');
    const endRaw = rest.trim().split(/\s+/)[0] ?? ''; // drop VTT cue settings ("align:start …")
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
    const text = lines
      .slice(t + 1)
      .map(stripMarkup)
      .filter(Boolean)
      .join(' ');
    if (!text) continue;
    cues.push({ start, dur: Math.max(0.1, end - start), text });
  }
  cues.sort((a, b) => a.start - b.start);
  // Drop exact duplicates (rolling auto-captions repeat lines).
  return cues.filter((c, i) => i === 0 || c.text !== cues[i - 1]!.text || c.start !== cues[i - 1]!.start);
}

/**
 * Plain text → cues with estimated timings. Each line (or sentence-ish chunk of a long
 * paragraph) becomes a cue; time is shared out in proportion to word count.
 */
export function cuesFromPlainText(content: string, durationSec?: number): CaptionCue[] {
  const chunks = content
    .replace(/\r\n?/g, '\n')
    .split(/\n+/)
    .flatMap((line) => line.match(/[^.!?…]+[.!?…]+["')\]]*|[^.!?…]+$/g) ?? [])
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s));
  const counts = chunks.map((c) => c.split(' ').length);
  const words = counts.reduce((a, b) => a + b, 0);
  if (!words) return [];
  const total = durationSec && durationSec > 1 ? durationSec : words / WORDS_PER_SECOND;
  const perWord = total / words;
  let t = 0;
  return chunks.map((text, i) => {
    const dur = counts[i]! * perWord;
    const cue = { start: Math.round(t * 1000) / 1000, dur: Math.round(dur * 1000) / 1000, text };
    t += dur;
    return cue;
  });
}

export function parseCaptions(content: string, opts: { durationSec?: number } = {}): ParsedCaptions {
  const format = detectFormat(content);
  if (format === 'text') return { format, cues: cuesFromPlainText(content, opts.durationSec), estimated: true };
  return { format, cues: parseTimedCaptions(content), estimated: false };
}
