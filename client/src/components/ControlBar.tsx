import type { SyncPhase } from '../hooks/useVideoSync';
import type { DisplayMode, PracticeSettings } from '../types';
import { BLANK_STRATEGIES, type BlankStrategy } from '../lib/blanks';
import { PASSAGE_LENGTHS, type PassageLength } from '../lib/passages';
import { PLAYBACK_RATES } from '../lib/challengeLink';
import { ALT_KEY } from '../lib/platform';
import { Kbd } from './Kbd';

interface Props {
  phase: SyncPhase;
  index: number;
  total: number;
  settings: PracticeSettings;
  /** Show the accents toggle (the transcript contains é, ñ, ü…). */
  accentsAvailable?: boolean;
  onSettings: (patch: Partial<PracticeSettings>) => void;
  onReplay: () => void;
  onToggle: () => void;
  onPrev: () => void;
  onNext: () => void;
  disabled?: boolean;
  muted: boolean;
  onToggleMute: () => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
  /** Passage length is fixed once a run has typed results (start over to change it). */
  passageLocked?: boolean;
}

const SPEEDS = PLAYBACK_RATES;

const MODES: { id: DisplayMode; label: string; hint: string }[] = [
  { id: 'visible', label: 'text', hint: 'Show the whole sentence' },
  { id: 'blanks', label: 'blanks', hint: 'Smart Blanks: some words hidden, the rest stay as anchors' },
  { id: 'dictation', label: 'dictation', hint: 'Hide the whole sentence — type what you hear' },
];

const PHASE_LABEL: Record<SyncPhase, { text: string; cls: string }> = {
  idle: { text: 'ready', cls: 'text-sub' },
  playing: { text: 'listening…', cls: 'text-accent' },
  buffering: { text: 'buffering…', cls: 'text-sub-alt' },
  waiting: { text: 'your turn', cls: 'text-correct' },
  paused: { text: 'paused', cls: 'text-sub-alt' },
};

export function ControlBar({
  phase,
  index,
  total,
  settings,
  accentsAvailable,
  onSettings,
  onReplay,
  onToggle,
  onPrev,
  onNext,
  disabled,
  muted,
  onToggleMute,
  panelOpen,
  onTogglePanel,
  passageLocked,
}: Props) {
  const playing = phase === 'playing' || phase === 'buffering';
  const label = PHASE_LABEL[phase];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 text-sm">
      <div className="flex items-center gap-1">
        <IconButton label="Previous sentence" onClick={onPrev} disabled={disabled || index === 0}>
          <path d="M6 5v14M18 6l-9 6 9 6z" />
        </IconButton>
        <IconButton label="Replay sentence (Tab)" onClick={onReplay} disabled={disabled}>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" />
        </IconButton>
        <IconButton label={playing ? 'Pause (Esc)' : 'Play (Esc)'} onClick={onToggle} disabled={disabled} primary>
          {playing ? <path d="M8 5v14M16 5v14" /> : <path d="M7 5v14l11-7z" />}
        </IconButton>
        <IconButton label="Skip sentence" onClick={onNext} disabled={disabled || index >= total - 1}>
          <path d="M18 5v14M6 6l9 6-9 6z" />
        </IconButton>
      </div>

      <div className="flex items-baseline gap-3 font-mono">
        <span className="tabular-nums text-text">
          {Math.min(index + 1, total)}
          <span className="text-sub">/{total}</span>
        </span>
        <span className={`text-xs ${label.cls}`} aria-live="polite">
          {label.text}
        </span>
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-1.5 font-mono text-xs">
        <label
          className={`flex items-center rounded-md bg-surface-2/50 px-2 py-1 ${passageLocked ? 'cursor-not-allowed text-sub/60' : 'text-sub-alt hover:text-text'}`}
          title={
            passageLocked
              ? 'How much you type between pauses is fixed for this run — start over to change it'
              : 'How much you type between pauses. The video carries on from where it stopped.'
          }
        >
          <span className="mr-1 text-sub">pause after</span>
          <select
            value={settings.passage ?? 'sentence'}
            disabled={passageLocked}
            onChange={(e) => onSettings({ passage: e.target.value as PassageLength })}
            className="cursor-pointer appearance-none bg-transparent focus:outline-none disabled:cursor-not-allowed"
            aria-label="Pause after"
          >
            {PASSAGE_LENGTHS.map((p) => (
              <option key={p.id} value={p.id} className="bg-surface" title={p.hint}>
                {p.label}
              </option>
            ))}
          </select>
          <span aria-hidden className="ml-1 text-[0.6rem]">▾</span>
        </label>
        <div className="flex items-center rounded-md bg-surface-2/50 p-0.5" role="radiogroup" aria-label="What you see">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="radio"
              aria-checked={settings.mode === m.id}
              tabIndex={-1}
              title={m.hint}
              onClick={() => onSettings({ mode: m.id })}
              className={`rounded px-2 py-0.5 transition-colors ${settings.mode === m.id ? 'bg-surface text-accent' : 'text-sub hover:text-text'}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        {settings.mode === 'blanks' && (
          <label className="flex items-center rounded-md px-1 py-1 text-sub-alt hover:text-text" title="Which words to hide">
            <span className="sr-only">Blank which words</span>
            <select
              value={settings.blankStrategy}
              onChange={(e) => onSettings({ blankStrategy: e.target.value as BlankStrategy })}
              className="cursor-pointer appearance-none bg-transparent focus:outline-none"
            >
              {BLANK_STRATEGIES.map((s) => (
                <option key={s.id} value={s.id} className="bg-surface">
                  {s.label}
                </option>
              ))}
            </select>
            <span aria-hidden className="ml-1 text-[0.6rem]">▾</span>
          </label>
        )}
        {settings.noBackspace ? (
          <Toggle active onClick={() => onSettings({ noBackspace: false })} title="Challenge: wrong keys are locked in, no corrections. Click to turn off.">
            no backspace
          </Toggle>
        ) : (
          <Toggle
            active={settings.stopOnError}
            onClick={() => onSettings({ stopOnError: !settings.stopOnError })}
            title="Stop on error: a wrong key is rejected and the cursor waits for the right one"
          >
            stop on error
          </Toggle>
        )}
        <Toggle active={settings.punctuation} onClick={() => onSettings({ punctuation: !settings.punctuation })} title="Require punctuation">
          punctuation
        </Toggle>
        {accentsAvailable && (
          <Toggle
            active={settings.accents}
            onClick={() => onSettings({ accents: !settings.accents })}
            title="Require accented letters (é, ñ, ü…). Turn off to type plain letters."
          >
            áé
          </Toggle>
        )}
        <Toggle active={settings.capitals} onClick={() => onSettings({ capitals: !settings.capitals })} title="Require capital letters">
          Aa
        </Toggle>
        <label className="flex items-center gap-1 rounded-md px-2 py-1 text-sub-alt hover:text-text">
          <span className="sr-only">Playback speed</span>
          <select
            value={settings.playbackRate}
            onChange={(e) => onSettings({ playbackRate: Number(e.target.value) })}
            className="cursor-pointer appearance-none bg-transparent focus:outline-none"
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s} className="bg-surface">
                {s}x
              </option>
            ))}
          </select>
        </label>
        <span className="mx-0.5 h-4 w-px bg-line" aria-hidden />
        <button
          type="button"
          onClick={onToggleMute}
          tabIndex={-1}
          aria-pressed={muted}
          title={muted ? `Unmute sounds (${ALT_KEY}+M)` : `Mute sounds (${ALT_KEY}+M)`}
          aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
          className={`grid h-7 w-7 place-items-center rounded-md transition-colors ${muted ? 'text-error' : 'text-sub-alt hover:text-text'}`}
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M11 5 6 9H3v6h3l5 4z" />
            {muted ? <path d="m22 9-6 6M16 9l6 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
          </svg>
        </button>
        <button
          type="button"
          onClick={onTogglePanel}
          tabIndex={-1}
          aria-expanded={panelOpen}
          title="Sound, challenges & theme"
          aria-label="Sound, challenges and theme settings"
          className={`grid h-7 w-7 place-items-center rounded-md transition-colors ${panelOpen ? 'text-accent' : 'text-sub-alt hover:text-text'}`}
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
          </svg>
        </button>
      </div>
    </div>
  );
}

export function ShortcutHints() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-sub">
      <span className="flex items-center gap-1.5">
        <Kbd>tab</Kbd> or <Kbd>ctrl</Kbd>+<Kbd>r</Kbd> replay
      </span>
      <span className="flex items-center gap-1.5">
        <Kbd>esc</Kbd> pause / play
      </span>
      <span className="flex items-center gap-1.5">
        <Kbd>{ALT_KEY}</Kbd>+<Kbd>h</Kbd> reveal word
      </span>
      <span className="flex items-center gap-1.5">
        <Kbd>{ALT_KEY}</Kbd>+<Kbd>m</Kbd> mute
      </span>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  primary,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      tabIndex={-1}
      className={`grid h-9 w-9 place-items-center rounded-lg transition-colors disabled:pointer-events-none disabled:opacity-30 ${
        primary ? 'bg-surface-2 text-accent hover:bg-line' : 'text-sub-alt hover:bg-surface hover:text-text'
      }`}
    >
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    </button>
  );
}

function Toggle({ active, onClick, title, children }: { active: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      tabIndex={-1}
      className={`rounded-md px-2 py-1 transition-colors ${active ? 'text-accent' : 'text-sub hover:text-text'}`}
    >
      {children}
    </button>
  );
}
