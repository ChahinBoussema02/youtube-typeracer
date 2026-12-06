import type { SessionSummary } from './stats';

export interface RunSummaryInput {
  title: string;
  author?: string;
  videoId: string;
  lang?: string;
  summary: SessionSummary;
  bestSentence?: { text: string; wpm: number } | null;
  bestStreak: number;
  bestWordStreak: number;
  speedRuns: number;
  personalBest: boolean;
  trickyWords: string[];
  /** Slow / mistyped key pairs. */
  stumbles?: string[];
  drill?: boolean;
  date: Date;
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Plain-text run card, readable when pasted into chat, a tweet or a notes app. */
export function formatRunSummary(r: RunSummaryInput): string {
  const s = r.summary;
  const lines = [
    `⌨️ YouTube TypeRacer${r.drill ? ' — missed-words drill' : ''}`,
    `${r.title}${r.author ? ` · ${r.author}` : ''}`,
    `https://youtu.be/${r.videoId}${r.lang ? ` (${r.lang} captions)` : ''}`,
    '',
    `WPM ${Math.round(s.wpm)}${r.personalBest ? ' 🏆 new personal best' : ''} · raw ${Math.round(s.rawWpm)} · accuracy ${Math.round(s.accuracy)}%`,
    `Sentences ${s.completed}${s.skipped ? ` (+${s.skipped} skipped)` : ''} · errors ${s.errors} · time ${formatDuration(s.timeMs)}`,
    `Best streak ${r.bestStreak} sentence${r.bestStreak === 1 ? '' : 's'} · ${r.bestWordStreak} clean words in a row`,
  ];
  if (r.speedRuns > 0) lines.push(`⚡ Speed runs ${r.speedRuns}`);
  if (r.bestSentence) lines.push(`Best sentence ${Math.round(r.bestSentence.wpm)} wpm: "${r.bestSentence.text}"`);
  if (r.trickyWords.length) lines.push(`Tricky words: ${r.trickyWords.join(', ')}`);
  if (r.stumbles?.length) lines.push(`Key stumbles: ${r.stumbles.join(' ')}`);
  lines.push('', r.date.toISOString().slice(0, 10));
  return lines.join('\n');
}

export function summaryFilename(title: string, date: Date): string {
  const slug =
    title
      .normalize('NFD')
      .replace(/\p{M}+/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'run';
  return `typeracer-${slug}-${date.toISOString().slice(0, 10)}.txt`;
}
