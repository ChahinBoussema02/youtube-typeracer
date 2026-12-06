export interface HistoryEntry {
  videoId: string;
  title: string;
  lang?: string;
  author: string;
  wpm: number;
  accuracy: number;
  sentences: number;
  at: string;
}

const KEY = 'ytr:history';
const MAX = 12;

export function readHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function pushHistory(entry: HistoryEntry): void {
  try {
    const next = [entry, ...readHistory().filter((h) => h.videoId !== entry.videoId)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
}
