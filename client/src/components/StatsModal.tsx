import { useEffect, useMemo, useRef, useState } from 'react';
import { stumbleChips, type BigramInsights } from '../lib/bigrams';
import { summarize } from '../lib/stats';
import type { CardData } from '../lib/statsCard';
import { canCopyImage, canvasToPng, copyPng, downloadBlob, renderCard } from '../lib/statsCardCanvas';
import type { AccentId } from '../lib/theme';
import type { StreakState } from '../lib/streaks';
import type { TrickyWord } from '../lib/words';
import type { SegmentResult } from '../types';
import { Kbd } from './Kbd';

interface Props {
  title: string;
  results: SegmentResult[];
  onRestart: () => void;
  onClose: () => void;
  onLibrary: () => void;
  /** This was a missed-words drill rather than a full run. */
  drill?: boolean;
  streak: StreakState;
  personalBest: { isPb: boolean; previousBest: number } | null;
  trickyWords: TrickyWord[];
  /** Slow / mistyped key transitions. */
  bigrams: BigramInsights;
  /** Re-run the sentences with tricky words or stumbles at 0.8x. */
  onDrill?: () => void;
  summaryText: string;
  summaryFilename: string;
  /** Display-ready facts for the PNG stats card, and how to draw it. */
  card: CardData;
  cardFilename: string;
  accent: AccentId;
}

export function StatsModal({
  title,
  results,
  onRestart,
  onClose,
  onLibrary,
  drill,
  streak,
  personalBest,
  trickyWords,
  bigrams,
  onDrill,
  summaryText,
  summaryFilename,
  card,
  cardFilename,
  accent,
}: Props) {
  const s = useMemo(() => summarize(results), [results]);
  const typed = useMemo(() => results.filter((r) => !r.skipped), [results]);
  const speedRuns = useMemo(() => typed.filter((r) => r.speedRun).length, [typed]);
  const chips = useMemo(() => stumbleChips(bigrams), [bigrams]);
  const [showTable, setShowTable] = useState(false);
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copySummary = async () => {
    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
    window.setTimeout(() => setCopied('idle'), 2000);
  };

  const downloadSummary = () => {
    const url = URL.createObjectURL(new Blob([summaryText], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = summaryFilename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  // ── PNG stats card ──
  const [cardState, setCardState] = useState<{ kind: 'idle' | 'working' | 'saved' | 'copied' | 'failed'; message?: string }>({ kind: 'idle' });
  const [preview, setPreview] = useState<string | null>(null);
  const copyImage = useMemo(() => canCopyImage(), []);
  const cardTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(cardTimer.current), []);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const png = () => renderCard(card, accent).then(canvasToPng);
  const settle = (kind: 'saved' | 'copied' | 'failed', message?: string) => {
    setCardState({ kind, message });
    window.clearTimeout(cardTimer.current);
    cardTimer.current = window.setTimeout(() => setCardState({ kind: 'idle' }), kind === 'failed' ? 4000 : 2200);
  };
  const downloadCard = async () => {
    setCardState({ kind: 'working' });
    try {
      downloadBlob(await png(), cardFilename);
      settle('saved');
    } catch (e) {
      settle('failed', e instanceof Error ? e.message : 'Could not create the image.');
    }
  };
  const copyCard = async () => {
    setCardState({ kind: 'working' });
    try {
      await copyPng(png()); // the promise goes straight into the clipboard write (Safari)
      settle('copied');
    } catch {
      settle('failed', 'Copying images was blocked — use Download instead.');
    }
  };
  const togglePreview = async () => {
    if (preview) return setPreview(null);
    try {
      setPreview(URL.createObjectURL(await png()));
    } catch (e) {
      settle('failed', e instanceof Error ? e.message : 'Could not create the image.');
    }
  };
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') {
        e.preventDefault();
        e.stopPropagation();
        onRestart();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, onRestart]);

  const minutes = Math.floor(s.timeMs / 60000);
  const seconds = Math.round((s.timeMs % 60000) / 1000);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="stats-title"
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-3xl animate-pop rounded-2xl border border-line bg-surface p-6 shadow-2xl focus:outline-none sm:p-8"
      >
        <p className="flex items-center gap-3 text-xs uppercase tracking-[0.2em] text-sub">
          {drill ? 'drill complete' : 'video complete'}
          {personalBest?.isPb && (
            <span className="animate-pop rounded-full bg-accent/15 px-2 py-0.5 normal-case tracking-normal text-accent">
              🏆 new personal best · was {Math.round(personalBest.previousBest)} wpm
            </span>
          )}
        </p>
        <h2 id="stats-title" className="mt-1 line-clamp-1 text-lg text-text">
          {title}
        </h2>

        <div className="mt-6 grid grid-cols-2 gap-6 sm:grid-cols-[auto_1fr]">
          <div className="col-span-2 flex gap-8 sm:col-span-1 sm:flex-col sm:gap-4">
            <Hero label="wpm" value={Math.round(s.wpm)} />
            <Hero label="acc" value={`${Math.round(s.accuracy)}%`} />
          </div>
          <WpmChart results={typed} average={s.wpm} />
        </div>

        <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-line pt-5 font-mono text-sm sm:grid-cols-4">
          <Stat label="raw" value={Math.round(s.rawWpm)} />
          <Stat label="best sentence" value={Math.round(s.bestWpm)} />
          <Stat label="errors" value={s.errors} />
          <Stat label="sentences" value={`${s.completed}${s.skipped ? ` (+${s.skipped} skipped)` : ''}`} />
          <Stat label="time" value={`${minutes}:${String(seconds).padStart(2, '0')}`} />
          <Stat label="best streak" value={`🔥 ${streak.bestSentences}`} />
          <Stat label="clean words in a row" value={streak.bestWords} />
          {speedRuns > 0 && <Stat label="speed runs" value={`⚡ ${speedRuns}`} />}
        </dl>

        {(trickyWords.length > 0 || chips.length > 0) && (
          <div className="mt-5 rounded-xl border border-line bg-bg/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-xs uppercase tracking-[0.15em] text-sub">tricky words & key stumbles</h3>
              {onDrill && (
                <button type="button" onClick={onDrill} className="rounded-lg border border-[color:var(--color-accent)] px-3 py-1.5 text-xs text-accent hover:bg-accent/10">
                  Drill these · 0.8x
                </button>
              )}
            </div>
            {chips.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Key transitions that slowed you down or tripped you up">
                {chips.map((c) => (
                  <li key={c.bigram} className="rounded-md border border-line px-2 py-1 font-mono text-xs text-text" title={c.title}>
                    <span className="text-bright">{c.bigram}</span>
                    {c.slowness > 0 && <span className="ml-1.5 text-sub-alt">{c.slowness.toFixed(1)}× slower</span>}
                    {c.errors > 0 && <span className="ml-1.5 text-error">×{c.errors}</span>}
                  </li>
                ))}
              </ul>
            )}
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Words you missed or hesitated on">
              {trickyWords.map((w) => (
                <li
                  key={w.word}
                  className="rounded-md bg-surface-2 px-2 py-1 font-mono text-xs text-text"
                  title={`${w.errors} wrong key${w.errors === 1 ? '' : 's'}${w.hesitations ? ` · hesitated ${w.hesitations}×` : ''} · sentence ${w.sentences.map((i) => i + 1).join(', ')}`}
                >
                  {w.word}
                  {w.errors > 0 && <span className="ml-1.5 text-error">×{w.errors}</span>}
                  {w.hesitations > 0 && <span className="ml-1.5 text-sub-alt">⏸</span>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {typed.length > 0 && (
          <div className="mt-5">
            <button type="button" onClick={() => setShowTable((v) => !v)} className="text-xs text-sub-alt hover:text-text" aria-expanded={showTable}>
              {showTable ? '▾ hide' : '▸ show'} sentence breakdown
            </button>
            {showTable && (
              <div className="mt-3 max-h-64 overflow-y-auto rounded-lg border border-line">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-surface-2 font-mono text-sub">
                    <tr>
                      <th className="px-3 py-2 font-normal">#</th>
                      <th className="px-3 py-2 font-normal">sentence</th>
                      <th className="px-3 py-2 text-right font-normal">wpm</th>
                      <th className="px-3 py-2 text-right font-normal">acc</th>
                      <th className="px-3 py-2 text-right font-normal">err</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono tabular-nums">
                    {typed.map((r) => (
                      <tr key={r.index} className="border-t border-line/60">
                        <td className="px-3 py-1.5 text-sub">{r.index + 1}</td>
                        <td className="max-w-[18rem] truncate px-3 py-1.5 font-sans text-text" title={r.text}>
                          {r.text}
                        </td>
                        <td className="px-3 py-1.5 text-right text-text">{Math.round(r.wpm)}</td>
                        <td className="px-3 py-1.5 text-right text-text">{Math.round(r.accuracy)}%</td>
                        <td className={`px-3 py-1.5 text-right ${r.errors ? 'text-error' : 'text-sub'}`}>{r.errors}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <div className="mt-6 border-t border-line pt-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="mr-1 text-xs uppercase tracking-[0.15em] text-sub">stats card</span>
            <button type="button" onClick={() => void togglePreview()} aria-expanded={Boolean(preview)} className="rounded-lg px-3 py-1.5 text-sub-alt hover:bg-surface-2 hover:text-text">
              {preview ? 'Hide preview' : 'Preview'}
            </button>
            <button
              type="button"
              onClick={() => void downloadCard()}
              disabled={cardState.kind === 'working'}
              className="rounded-lg border border-line px-3 py-1.5 text-text hover:bg-surface-2 disabled:opacity-50"
            >
              Download card (PNG)
            </button>
            {copyImage && (
              <button
                type="button"
                onClick={() => void copyCard()}
                disabled={cardState.kind === 'working'}
                className="rounded-lg px-3 py-1.5 text-sub-alt hover:bg-surface-2 hover:text-text disabled:opacity-50"
              >
                Copy image
              </button>
            )}
            <span className={`text-xs ${cardState.kind === 'failed' ? 'text-error' : 'text-correct'}`} aria-live="polite">
              {cardState.kind === 'working'
                ? 'Drawing…'
                : cardState.kind === 'saved'
                  ? 'Saved ✓'
                  : cardState.kind === 'copied'
                    ? 'Image copied ✓'
                    : cardState.kind === 'failed'
                      ? cardState.message
                      : ''}
            </span>
          </div>
          {preview && (
            <img
              src={preview}
              alt={`Stats card: ${card.wpm} wpm, ${card.accuracy} accuracy on ${card.title}`}
              className="mt-3 w-full animate-fade-in rounded-lg border border-line"
            />
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button type="button" onClick={onRestart} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-bg hover:bg-accent-dim">
            Practice again
          </button>
          <button type="button" onClick={onLibrary} className="rounded-lg border border-line px-4 py-2 text-sm text-text hover:bg-surface-2">
            Pick another video
          </button>
          <button type="button" onClick={copySummary} className="rounded-lg px-3 py-2 text-sm text-sub-alt hover:bg-surface-2 hover:text-text" aria-live="polite">
            {copied === 'copied' ? 'Copied ✓' : copied === 'failed' ? 'Copy failed' : 'Copy summary'}
          </button>
          <button type="button" onClick={downloadSummary} className="rounded-lg px-3 py-2 text-sm text-sub-alt hover:bg-surface-2 hover:text-text">
            Download .txt
          </button>
          <span className="ml-auto hidden items-center gap-1.5 text-xs text-sub sm:flex">
            <Kbd>enter</Kbd> again · <Kbd>esc</Kbd> close
          </span>
        </div>
      </div>
    </div>
  );
}

function Hero({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <div className="text-sm text-sub">{label}</div>
      <div className="font-mono text-5xl leading-none text-accent tabular-nums">{value}</div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt className="text-xs text-sub">{label}</dt>
      <dd className="mt-0.5 text-text tabular-nums">{value}</dd>
    </div>
  );
}

/** Single-series bar chart: WPM per typed sentence, with a dashed average reference and per-bar hover tooltips. */
function WpmChart({ results, average }: { results: SegmentResult[]; average: number }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!results.length) {
    return <div className="grid h-40 place-items-center rounded-lg bg-surface-2/50 text-sm text-sub">No sentences typed.</div>;
  }
  const max = Math.max(10, ...results.map((r) => r.wpm)) * 1.1;
  const avgPct = (average / max) * 100;
  const active = hover === null ? null : results[hover];

  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 flex items-baseline justify-between text-xs text-sub">
        <span>wpm per sentence</span>
        <span className="font-mono">max {Math.round(max / 1.1)}</span>
      </figcaption>
      <div className="relative h-40" onMouseLeave={() => setHover(null)}>
        <div className="absolute inset-x-0 bottom-0 border-t border-line" aria-hidden />
        <div className="absolute inset-x-0 border-t border-dashed border-sub/60" style={{ bottom: `${avgPct}%` }} aria-hidden>
          <span className="absolute -top-4 right-0 font-mono text-[0.65rem] text-sub-alt">avg {Math.round(average)}</span>
        </div>
        <div className="absolute inset-0 flex items-end gap-[2px]">
          {results.map((r, i) => (
            <div
              key={r.index}
              className="flex h-full min-w-0 flex-1 items-end"
              onMouseEnter={() => setHover(i)}
              aria-label={`Sentence ${r.index + 1}: ${Math.round(r.wpm)} wpm`}
            >
              <div
                className={`w-full rounded-t-[4px] transition-colors ${hover === i ? 'bg-bright' : 'bg-accent'}`}
                style={{ height: `${Math.max(2, (r.wpm / max) * 100)}%` }}
              />
            </div>
          ))}
        </div>
        {active && hover !== null && (
          <div
            className="pointer-events-none absolute bottom-full z-10 mb-2 w-56 -translate-x-1/2 rounded-md border border-line bg-bg px-3 py-2 text-xs shadow-lg"
            style={{ left: `clamp(7rem, ${((hover + 0.5) / results.length) * 100}%, calc(100% - 7rem))` }}
          >
            <div className="font-mono text-text">
              #{active.index + 1} · {Math.round(active.wpm)} wpm · {Math.round(active.accuracy)}%
            </div>
            <div className="mt-1 line-clamp-2 text-sub-alt">{active.text}</div>
          </div>
        )}
      </div>
    </figure>
  );
}
