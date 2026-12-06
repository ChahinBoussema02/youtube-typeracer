/**
 * End-of-run stats card, drawn on a <canvas> and exported as PNG. Three pure steps:
 *   buildCardData  — run results → the rounded, capped, display-ready facts
 *   layoutCard     — facts + accent → a list of draw operations at fixed 1200×630 coordinates
 *   drawCard       — replays the operations on any 2D context (the only DOM-touching part)
 * No images, no network: everything is text and shapes in the app's own fonts and colours.
 */
import type { SessionSummary } from './stats';
import { ACCENTS, type AccentId } from './theme';

export const CARD_W = 1200;
export const CARD_H = 630;
const PAD = 64;
/** Left edge of the stats column. */
export const STATS_X = 820;

export interface CardInput {
  title: string;
  author?: string;
  /** Caption language code; omitted for pasted captions. */
  lang?: string;
  /** Mode / pace / challenge labels, e.g. ["dictation", "paragraphs", "no backspace"]. */
  tags: string[];
  summary: SessionSummary;
  bestStreak: number;
  bestWordStreak: number;
  speedRuns: number;
  personalBest: boolean;
  trickyWords: string[];
  stumbles: string[];
  drill?: boolean;
  date: Date;
}

export interface CardStat {
  label: string;
  value: string;
}

export interface CardData {
  title: string;
  subtitle: string;
  tags: string[];
  wpm: string;
  accuracy: string;
  stats: CardStat[];
  badges: string[];
  tricky: string[];
  stumbles: string[];
  date: string;
}

export const MAX_TAGS = 6;
export const MAX_TRICKY = 5;
export const MAX_STUMBLES = 6;

/** Drop control / bidi-override characters and collapse whitespace (titles come from YouTube). */
export function cleanText(s: string, max = 200): string {
  return s
    .replace(/[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function clampNum(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function formatClock(ms: number): string {
  const total = Math.round(clampNum(ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function buildCardData(input: CardInput): CardData {
  const s = input.summary;
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const tags = [
    ...(input.lang && input.lang !== 'und' ? [input.lang] : []),
    ...(input.drill ? ['drill'] : []),
    ...input.tags.map((t) => cleanText(t, 32)).filter(Boolean),
  ];
  const stats: CardStat[] = [
    { label: 'raw wpm', value: String(Math.round(clampNum(s.rawWpm))) },
    { label: 'best streak', value: String(Math.round(clampNum(input.bestStreak))) },
    { label: 'clean words', value: String(Math.round(clampNum(input.bestWordStreak))) },
    { label: 'sentences', value: `${clampNum(s.completed)}${s.skipped > 0 ? ` +${s.skipped} skip` : ''}` },
    { label: 'errors', value: String(Math.round(clampNum(s.errors))) },
    { label: 'time', value: formatClock(s.timeMs) },
  ];
  const badges: string[] = [];
  if (input.personalBest) badges.push('new personal best');
  if (input.speedRuns > 0) badges.push(plural(Math.round(input.speedRuns), 'speed run'));
  return {
    title: cleanText(input.title) || 'YouTube video',
    subtitle: cleanText(input.author ?? '', 80),
    tags: [...new Set(tags)].slice(0, MAX_TAGS),
    wpm: String(Math.round(clampNum(s.wpm))),
    accuracy: `${Math.round(Math.min(100, clampNum(s.accuracy)))}%`,
    stats,
    badges,
    tricky: input.trickyWords.map((w) => cleanText(w, 24)).filter(Boolean).slice(0, MAX_TRICKY),
    stumbles: input.stumbles.map((w) => cleanText(w, 4)).filter(Boolean).slice(0, MAX_STUMBLES),
    date: input.date.toISOString().slice(0, 10),
  };
}

// ── layout ──────────────────────────────────────────────────────────────

export interface CardTheme {
  bg: string;
  surface: string;
  line: string;
  text: string;
  bright: string;
  sub: string;
  subAlt: string;
  accent: string;
  accentDim: string;
}

/** The app's dark palette with the chosen accent. */
export function cardTheme(accent: AccentId): CardTheme {
  const a = ACCENTS[accent] ?? ACCENTS.amber;
  return {
    bg: '#1c1d21',
    surface: '#2c2e34',
    line: '#34363d',
    text: '#d1d0c5',
    bright: '#f2f0e6',
    sub: '#6b6e76',
    subAlt: '#8d9098',
    accent: a.accent,
    accentDim: a.dim,
  };
}

export const SANS = "'Lexend Deca', ui-sans-serif, system-ui, sans-serif";
export const MONO = "'JetBrains Mono', ui-monospace, Menlo, monospace";
export const font = (weight: number, size: number, family: string) => `${weight} ${size}px ${family}`;

export type DrawOp =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; r: number; fill: string }
  | { kind: 'text'; x: number; y: number; text: string; font: string; fill: string; align: 'left' | 'right' };

/** Width of `text` in `font`, in canvas pixels. */
export type Measure = (text: string, font: string) => number;

/** Shorten `text` with an ellipsis so it fits `max` pixels. */
export function fitText(text: string, max: number, f: string, measure: Measure): string {
  if (measure(text, f) <= max) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(`${text.slice(0, mid).trimEnd()}…`, f) <= max) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${text.slice(0, lo).trimEnd()}…` : '…';
}

/** Pills laid out left to right; stops (rather than overflowing) when the row is full. */
function pills(
  ops: DrawOp[],
  items: string[],
  x0: number,
  y: number,
  maxX: number,
  style: { font: string; fill: string; color: string; h: number; padX: number; gap: number },
  measure: Measure,
): number {
  let x = x0;
  for (const label of items) {
    const w = Math.ceil(measure(label, style.font)) + style.padX * 2;
    if (x + w > maxX) break;
    ops.push({ kind: 'rect', x, y, w, h: style.h, r: style.h / 2, fill: style.fill });
    ops.push({ kind: 'text', x: x + style.padX, y: y + style.h / 2 + 7, text: label, font: style.font, fill: style.color, align: 'left' });
    x += w + style.gap;
  }
  return x;
}

export function layoutCard(d: CardData, t: CardTheme, measure: Measure): DrawOp[] {
  const ops: DrawOp[] = [];
  const right = CARD_W - PAD;
  const inner = CARD_W - PAD * 2;

  // Canvas, accent rule on the left edge.
  ops.push({ kind: 'rect', x: 0, y: 0, w: CARD_W, h: CARD_H, r: 0, fill: t.bg });
  ops.push({ kind: 'rect', x: 0, y: 0, w: 8, h: CARD_H, r: 0, fill: t.accent });

  // Brand + date.
  const brand = font(500, 26, MONO);
  const y0 = PAD + 22;
  const yt = measure('youtube', brand);
  const ty = measure('type', brand);
  ops.push({ kind: 'text', x: PAD, y: y0, text: 'youtube', font: brand, fill: t.subAlt, align: 'left' });
  ops.push({ kind: 'text', x: PAD + yt, y: y0, text: 'type', font: brand, fill: t.accent, align: 'left' });
  ops.push({ kind: 'text', x: PAD + yt + ty, y: y0, text: 'racer', font: brand, fill: t.subAlt, align: 'left' });
  ops.push({ kind: 'text', x: right, y: y0, text: d.date, font: font(400, 22, MONO), fill: t.sub, align: 'right' });

  // Title, author.
  const titleFont = font(500, 38, SANS);
  ops.push({ kind: 'text', x: PAD, y: 160, text: fitText(d.title, inner, titleFont, measure), font: titleFont, fill: t.bright, align: 'left' });
  if (d.subtitle) {
    const subFont = font(400, 22, SANS);
    ops.push({ kind: 'text', x: PAD, y: 196, text: fitText(d.subtitle, inner, subFont, measure), font: subFont, fill: t.subAlt, align: 'left' });
  }

  // Tags.
  pills(ops, d.tags, PAD, 222, right, { font: font(500, 18, MONO), fill: t.surface, color: t.subAlt, h: 34, padX: 14, gap: 10 }, measure);

  // Hero numbers.
  const heroY = 412;
  const labelFont = font(400, 22, MONO);
  // Stats column on the right; the hero numbers get everything to its left.
  const colX = STATS_X;
  const heroes = [
    { label: 'wpm', value: d.wpm },
    { label: 'acc', value: d.accuracy },
  ];
  let hx = PAD;
  for (const h of heroes) {
    const f = font(600, 132, MONO);
    const value = fitText(h.value, colX - 40 - hx, f, measure);
    ops.push({ kind: 'text', x: hx, y: heroY - 118, text: h.label, font: labelFont, fill: t.sub, align: 'left' });
    ops.push({ kind: 'text', x: hx, y: heroY, text: value, font: f, fill: t.accent, align: 'left' });
    hx += Math.max(measure(value, f), measure(h.label, labelFont)) + 56;
  }

  const statLabel = font(400, 18, MONO);
  const statValue = font(500, 24, MONO);
  d.stats.forEach((s, i) => {
    const y = 296 + i * 40;
    ops.push({ kind: 'text', x: colX, y, text: s.label, font: statLabel, fill: t.sub, align: 'left' });
    ops.push({ kind: 'text', x: right, y, text: fitText(s.value, right - colX - measure(s.label, statLabel) - 16, statValue, measure), font: statValue, fill: t.text, align: 'right' });
  });

  // Badges, under the hero numbers (left of the stats column).
  if (d.badges.length) {
    pills(ops, d.badges, PAD, 448, colX - 24, { font: font(600, 18, MONO), fill: t.accent, color: t.bg, h: 34, padX: 14, gap: 10 }, measure);
  }

  // Tricky words / stumbles across the bottom.
  const listFont = font(500, 22, MONO);
  const headFont = font(400, 18, MONO);
  const rows: { head: string; items: string[] }[] = [];
  if (d.tricky.length) rows.push({ head: 'tricky words', items: d.tricky });
  if (d.stumbles.length) rows.push({ head: 'key stumbles', items: d.stumbles });
  rows.forEach((row, i) => {
    const y = 548 + i * 40;
    ops.push({ kind: 'text', x: PAD, y, text: row.head, font: headFont, fill: t.sub, align: 'left' });
    const x = PAD + 170;
    ops.push({ kind: 'text', x, y, text: fitText(row.items.join('   '), right - x, listFont, measure), font: listFont, fill: t.text, align: 'left' });
  });
  return ops;
}

// ── drawing ─────────────────────────────────────────────────────────────

/** The bits of CanvasRenderingContext2D the card needs (so tests can pass a fake). */
export interface CardContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  beginPath(): void;
  roundRect(x: number, y: number, w: number, h: number, r: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  fill(): void;
  fillText(text: string, x: number, y: number): void;
}

export function drawCard(ctx: CardContext, ops: readonly DrawOp[]): void {
  ctx.textBaseline = 'alphabetic';
  for (const op of ops) {
    ctx.fillStyle = op.fill;
    if (op.kind === 'rect') {
      ctx.beginPath();
      if (op.r > 0 && typeof ctx.roundRect === 'function') ctx.roundRect(op.x, op.y, op.w, op.h, op.r);
      else ctx.rect(op.x, op.y, op.w, op.h);
      ctx.fill();
    } else {
      ctx.font = op.font;
      ctx.textAlign = op.align;
      ctx.fillText(op.text, op.x, op.y);
    }
  }
}

export function cardFilename(title: string, date: Date): string {
  const slug =
    title
      .normalize('NFD')
      .replace(/\p{M}+/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'run';
  return `typeracer-${slug}-${date.toISOString().slice(0, 10)}.png`;
}
