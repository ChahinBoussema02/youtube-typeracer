import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type SyntheticEvent,
} from 'react';
import {
  EMPTY_KEYSTROKES,
  accuracy,
  applyLockedInput,
  applyStrictInput,
  charStates,
  correctCharCount,
  newErrorIndices,
  scoreInput,
  wpm,
  type CharState,
  type Keystrokes,
} from '../lib/typing';
import { maskedText, wordIndexAt } from '../lib/blanks';
import { ghostChars } from '../lib/ghost';
import { ALT_KEY } from '../lib/platform';
import { wordSpans } from '../lib/words';
import type { DisplayMode, SegmentResult } from '../types';

export type TypingOutcome = Omit<SegmentResult, 'index' | 'text' | 'skipped' | 'speedRun' | 'ghostWpm'>;

/** What a keystroke did — drives switch sounds. */
export type KeyFeedback = 'key' | 'space' | 'error';

export interface TypingEngineHandle {
  focus: () => void;
  isFocused: () => boolean;
  /** Show the hidden word at the caret (Smart Blanks / dictation hint). */
  reveal: () => void;
}

interface Props {
  target: string;
  mode: DisplayMode;
  onComplete: (outcome: TypingOutcome) => void;
  onFirstKeystroke?: () => void;
  disabled?: boolean;
  /** Reject wrong keys instead of typing them, so you never have to backspace (default on). */
  stopOnError?: boolean;
  /** Language of the sentence (for fonts, screen readers, the mobile keyboard). */
  lang?: string;
  /** Challenge: wrong keys are typed and locked in; nothing can be deleted. Overrides stopOnError. */
  noBackspace?: boolean;
  /** Race a pace marker moving at this WPM (your previous best on this sentence). */
  ghostWpm?: number | null;
  /** Fired synchronously per input with what happened — keep the handler cheap. */
  onKeystroke?: (feedback: KeyFeedback) => void;
  /** Smart Blanks: per character, hidden until typed (used when mode is 'blanks'). */
  blankMask?: readonly boolean[];
}

const LIVE_TICK_MS = 200;
const MIN_MS_PER_CHAR = 20;

/**
 * TypeRacer-style input surface. A transparent native <input> captures text so IME,
 * dead keys, mobile keyboards and Ctrl/Alt+Backspace all work, while the visible
 * text is rendered character-by-character with a smoothly animated caret.
 */
const TypingEngineImpl = forwardRef<TypingEngineHandle, Props>(function TypingEngine(
  { target, mode, onComplete, onFirstKeystroke, disabled = false, stopOnError = true, lang, noBackspace = false, ghostWpm, onKeystroke, blankMask },
  ref,
) {
  const inputRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<HTMLSpanElement>(null);
  const ghostRef = useRef<HTMLSpanElement>(null);
  /** Every wrong keystroke's position, and when each character was accepted (for tricky-word detection). */
  const errorPositionsRef = useRef<number[]>([]);
  const charTimesRef = useRef<(number | null)[]>([]);

  const [typed, setTyped] = useState('');
  const typedLenRef = useRef(0);
  typedLenRef.current = typed.length;
  /** Raw input value — differs from `typed` only while a dead key / IME composition is in progress. */
  const [draft, setDraft] = useState('');
  const composingRef = useRef(false);
  const lastProcessedRef = useRef('');
  const [keystrokes, setKeystrokes] = useState<Keystrokes>(EMPTY_KEYSTROKES);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => performance.now());
  const [done, setDone] = useState(false);
  const [focused, setFocused] = useState(false);
  const [lastWasError, setLastWasError] = useState(false);
  const [rejected, setRejected] = useState<{ index: number; ch: string } | null>(null);
  const completedRef = useRef(false);

  /** Word indices the user asked to see. */
  const [revealed, setRevealed] = useState<ReadonlySet<number>>(() => new Set());
  const wordOfChar = useMemo(() => {
    const map = new Array<number>(target.length).fill(-1);
    wordSpans(target).forEach((w, wi) => {
      for (let i = w.start; i < w.end; i++) map[i] = wi;
    });
    return map;
  }, [target]);
  const hidden = useMemo(() => {
    const base =
      mode === 'dictation' ? Array.from(target, (ch) => /[\p{L}\p{N}]/u.test(ch)) : mode === 'blanks' && blankMask ? [...blankMask] : [];
    return base.map((h, i) => h && !revealed.has(wordOfChar[i] ?? -1));
  }, [mode, target, blankMask, revealed, wordOfChar]);
  const canReveal = mode !== 'visible' && hidden.some((h, i) => h && i >= typedLenRef.current);

  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus({ preventScroll: true }),
    isFocused: () => document.activeElement === inputRef.current,
    reveal: () => {
      const wi = wordIndexAt(target, typedLenRef.current);
      setRevealed((prev) => (prev.has(wi) ? prev : new Set(prev).add(wi)));
    },
  }));

  // Live clock for WPM while typing.
  useEffect(() => {
    if (startedAt === null || done) return;
    const id = window.setInterval(() => setNow(performance.now()), LIVE_TICK_MS);
    return () => window.clearInterval(id);
  }, [startedAt, done]);

  useEffect(() => {
    if (!disabled) inputRef.current?.focus({ preventScroll: true });
  }, [disabled]);

  const process = useCallback(
    (raw: string) => {
      if (completedRef.current || disabled) return;
      const next = raw.replace(/\n/g, '').normalize('NFC').slice(0, target.length);
      // Firefox repeats the committed value in an input event right after compositionend.
      if (next === lastProcessedRef.current && next === typed) return;
      lastProcessedRef.current = next;
      const t = performance.now();
      const start = startedAt ?? t;
      if (startedAt === null && next.length > 0) {
        setStartedAt(t);
        onFirstKeystroke?.();
      }
      let ks: Keystrokes;
      let accepted: string;
      let errorIdx: number[];
      if (noBackspace) {
        // Every key lands and stays — right or wrong.
        const r = applyLockedInput(target, typed, next, keystrokes);
        ks = r.keystrokes;
        accepted = r.typed;
        errorIdx = r.errorIndices;
      } else if (stopOnError) {
        // Wrong keys bounce off: the controlled input snaps back to the last correct prefix.
        const r = applyStrictInput(target, typed, next, keystrokes);
        ks = r.keystrokes;
        accepted = r.typed;
        errorIdx = r.rejected ? [r.rejected.index] : [];
        setRejected(r.rejected);
      } else {
        ks = scoreInput(target, typed, next, keystrokes);
        accepted = next;
        errorIdx = newErrorIndices(target, typed, next);
      }
      const madeError = ks.errors > keystrokes.errors;
      if (errorIdx.length) errorPositionsRef.current.push(...errorIdx);
      let common = 0;
      while (common < typed.length && common < accepted.length && typed[common] === accepted[common]) common++;
      for (let i = common; i < accepted.length; i++) charTimesRef.current[i] = Math.round(t - start);
      if (madeError) onKeystroke?.('error');
      else if (ks.correct > keystrokes.correct) onKeystroke?.(accepted.endsWith(' ') ? 'space' : 'key');
      setLastWasError(madeError);
      setKeystrokes(ks);
      setTyped(accepted);
      setDraft(accepted);
      setNow(t);

      if (accepted === target || (noBackspace && accepted.length >= target.length)) {
        completedRef.current = true;
        setDone(true);
        // Floor at 20ms/char (≈600 wpm) so a burst insert (IME commit, autofill) can't produce absurd speeds.
        const elapsed = Math.max(target.length * MIN_MS_PER_CHAR, t - start);
        const correctChars = correctCharCount(target, accepted);
        onComplete({
          wpm: wpm(correctChars, elapsed),
          rawWpm: wpm(ks.total, elapsed),
          accuracy: accuracy(ks),
          errors: ks.errors,
          keystrokes: ks.total,
          correctChars,
          timeMs: elapsed,
          errorPositions: [...errorPositionsRef.current],
          charTimes: Array.from({ length: target.length }, (_, i) => charTimesRef.current[i] ?? null),
        });
      }
    },
    [target, typed, keystrokes, startedAt, disabled, stopOnError, noBackspace, onComplete, onFirstKeystroke, onKeystroke],
  );

  const handleChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      // Mid-composition (é via the ´ dead key, ñ via ~): hold the raw text, judge only the committed character.
      if (composingRef.current || (e.nativeEvent as InputEvent).isComposing) {
        setDraft(e.target.value);
        return;
      }
      process(e.target.value);
    },
    [process],
  );

  const states = useMemo(() => charStates(target, typed), [target, typed]);
  const words = useMemo(() => splitWords(target), [target]);

  const elapsed = startedAt === null ? 0 : now - startedAt;
  const ghostActive = Boolean(ghostWpm && ghostWpm > 0 && startedAt !== null && !done);
  const ghostPos = ghostActive ? ghostChars(ghostWpm!, elapsed, target.length) : 0;
  const ghostIdx = Math.floor(ghostPos);

  // Position the caret on the next character to type (and the ghost on its character).
  const placeCaret = useCallback(() => {
    moveTo(caretRef.current, textRef.current, typed.length, target.length);
    moveTo(ghostRef.current, textRef.current, ghostIdx, target.length);
  }, [typed.length, target.length, ghostIdx]);

  useLayoutEffect(placeCaret, [placeCaret]);
  useEffect(() => {
    const node = textRef.current;
    if (!node) return;
    const ro = new ResizeObserver(placeCaret);
    ro.observe(node);
    return () => ro.disconnect();
  }, [placeCaret]);

  const liveWpm = wpm(correctCharCount(target, typed), elapsed);
  const liveAcc = accuracy(keystrokes);
  const progress = target.length ? typed.length / target.length : 0;

  let cursor = 0;
  return (
    <div className="relative">
      <div className="mb-3 flex flex-wrap items-end gap-x-4 gap-y-1 font-mono text-sm tabular-nums sm:gap-x-6" aria-live="off">
        <Metric label="wpm" value={Math.round(liveWpm)} highlight />
        <Metric label="acc" value={`${Math.round(liveAcc)}%`} />
        <Metric label="err" value={keystrokes.errors} tone={keystrokes.errors ? 'error' : undefined} />
        <Metric label="time" value={`${(elapsed / 1000).toFixed(1)}s`} />
        {ghostWpm ? (
          <div className="flex items-baseline gap-1.5" title="Your previous best on this sentence — race the faint caret">
            <span className={`text-xl ${!ghostActive ? 'text-sub-alt' : typed.length >= ghostPos ? 'text-correct' : 'text-error'}`}>{Math.round(ghostWpm)}</span>
            <span className="text-xs text-sub">ghost{ghostActive ? (typed.length >= ghostPos ? ' ▲' : ' ▼') : ''}</span>
          </div>
        ) : null}
        {canReveal && !done && (
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(e) => e.preventDefault() /* keep focus in the input */}
            onClick={() => {
              const wi = wordIndexAt(target, typed.length);
              setRevealed((prev) => new Set(prev).add(wi));
            }}
            className="self-center rounded px-1.5 py-0.5 font-sans text-xs text-sub hover:text-text"
            title={`Reveal the word at the caret (${ALT_KEY}+H)`}
          >
            reveal word
          </button>
        )}
        <div className="ml-auto h-1 w-28 self-center overflow-hidden rounded-full bg-surface-2" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-[width] duration-150" style={{ width: `${progress * 100}%` }} />
        </div>
      </div>

      <div
        ref={textRef}
        className={`relative cursor-text select-none font-mono text-[1.35rem] leading-[2.1rem] tracking-wide sm:text-[1.6rem] sm:leading-[2.5rem] ${
          done ? 'text-correct' : ''
        } ${focused || done ? '' : 'blur-[3px] opacity-60'} transition-[filter,opacity] duration-200`}
        aria-label={
          mode === 'dictation' ? 'Dictation sentence (hidden)' : mode === 'blanks' ? `Sentence with blanks: ${maskedText(target, hidden)}` : `Sentence to type: ${target}`
        }
        lang={lang}
      >
        {words.map((word, wi) => (
          <span key={wi} className="inline-block whitespace-pre">
            {Array.from(word).map((ch) => {
              const i = cursor++;
              const isRejected = rejected?.index === i;
              return (
                <Char
                  // re-keying restarts the shake animation on every wrong press
                  key={isRejected ? `${i}-err${keystrokes.errors}` : i}
                  index={i}
                  ch={ch}
                  typedCh={isRejected ? rejected.ch : typed[i]}
                  state={isRejected ? 'incorrect' : (states[i] ?? 'pending')}
                  hidden={hidden[i] ?? false}
                  flash={isRejected}
                />
              );
            })}
          </span>
        ))}
        <span
          ref={caretRef}
          aria-hidden
          className={`pointer-events-none absolute left-0 top-0 w-[2px] rounded-full transition-transform duration-[90ms] ease-out ${
            lastWasError ? 'bg-error' : 'bg-accent'
          } ${typed.length === 0 && focused ? 'animate-blink' : ''} ${done || !focused ? 'opacity-0' : ''}`}
        />
        <span
          ref={ghostRef}
          aria-hidden
          className={`pointer-events-none absolute left-0 top-0 w-[2px] rounded-full bg-sub-alt transition-transform duration-200 ease-linear ${
            ghostActive ? 'opacity-50' : 'opacity-0'
          }`}
        />
      </div>

      <input
        ref={inputRef}
        value={draft}
        lang={lang}
        onChange={handleChange}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={(e) => {
          composingRef.current = false;
          process(e.currentTarget.value);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPaste={(e) => e.preventDefault()}
        onSelect={keepCaretAtEnd}
        onKeyDown={(e) => {
          // The visible text has no movable cursor: typing always happens at the end.
          if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) e.preventDefault();
          // Stop-on-error keeps only correct text, so there is nothing to delete (covers Ctrl/Alt/Cmd+Backspace too).
          // No-backspace locks every typed character in place.
          if ((stopOnError || noBackspace) && (e.key === 'Backspace' || e.key === 'Delete')) e.preventDefault();
        }}
        onDrop={(e) => e.preventDefault()}
        disabled={disabled}
        maxLength={target.length + 2 /* room for an in-progress dead key */}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-label="Type the sentence here"
        className="absolute inset-0 h-full w-full cursor-text opacity-0"
      />

      {!focused && !done && (
        <button
          type="button"
          onClick={() => inputRef.current?.focus()}
          className="absolute inset-x-0 bottom-0 top-9 grid place-items-center text-sm text-sub-alt"
        >
          <span className="rounded-md bg-surface/80 px-3 py-1.5">Click or press any key to focus</span>
        </button>
      )}
    </div>
  );
});

export const TypingEngine = memo(TypingEngineImpl);

/** Put a caret-like bar on character `idx` (or just past the last character). */
function moveTo(bar: HTMLElement | null, text: HTMLElement | null, idx: number, length: number) {
  if (!bar || !text || length === 0) return;
  const i = Math.min(Math.max(0, idx), length);
  const atEnd = i >= length;
  const el = text.querySelector<HTMLSpanElement>(`[data-i="${atEnd ? length - 1 : i}"]`);
  if (!el) return;
  bar.style.transform = `translate(${el.offsetLeft + (atEnd ? el.offsetWidth : 0)}px, ${el.offsetTop}px)`;
  bar.style.height = `${el.offsetHeight}px`;
}

function keepCaretAtEnd(e: SyntheticEvent<HTMLInputElement>) {
  const el = e.currentTarget;
  const end = el.value.length;
  if (el.selectionStart !== end || el.selectionEnd !== end) el.setSelectionRange(end, end);
}

/** Split into words keeping the trailing space with each word so wrapping never orphans a space. */
function splitWords(text: string): string[] {
  return text.match(/\S+\s*|\s+/g) ?? [];
}

interface CharProps {
  ch: string;
  typedCh: string | undefined;
  state: CharState;
  /** Hidden until typed (dictation / Smart Blanks). */
  hidden: boolean;
  index: number;
  flash?: boolean;
}

const Char = memo(function Char({ ch, typedCh, state, hidden, index, flash }: CharProps) {
  const isSpace = ch === ' ';
  let display = ch;
  let cls = 'text-sub';

  if (state === 'correct') {
    cls = 'text-bright';
  } else if (state === 'incorrect') {
    if (isSpace) {
      display = typedCh === ' ' || !typedCh ? '·' : typedCh;
      cls = 'text-error bg-error-dim/40 rounded-sm';
    } else {
      display = hidden && typedCh ? typedCh : ch;
      cls = 'text-error underline decoration-error/60 decoration-2 underline-offset-[6px]';
    }
  } else if (hidden && !isSpace) {
    // Hidden letters keep their width (monospace) so word lengths remain a fair hint.
    display = '_';
    cls = 'text-sub/70';
  }

  return (
    <span data-i={index} className={`${cls} transition-colors duration-75 ${flash ? 'inline-block animate-shake' : ''}`}>
      {display}
    </span>
  );
});

function Metric({
  label,
  value,
  highlight,
  tone,
}: {
  label: string;
  value: string | number;
  highlight?: boolean;
  tone?: 'error';
}) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className={`text-xl ${tone === 'error' ? 'text-error' : highlight ? 'text-accent' : 'text-text'}`}>{value}</span>
      <span className="text-xs text-sub">{label}</span>
    </div>
  );
}
