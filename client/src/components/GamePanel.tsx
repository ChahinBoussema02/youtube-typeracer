import { DUCK_POLICIES, SOUND_PACKS } from '../lib/sound/policy';
import { ACCENTS, type AccentId } from '../lib/theme';
import type { AppPrefs, PracticeSettings } from '../types';

interface Props {
  prefs: AppPrefs;
  onPrefs: (patch: Partial<AppPrefs>) => void;
  settings: PracticeSettings;
  onSettings: (patch: Partial<PracticeSettings>) => void;
  /** Plays a sample cue so the user hears the pack / volume they picked. */
  onPreview: () => void;
}

/** Sound, challenge and theme settings — collapsed behind the ⚙ button in the control bar. */
export function GamePanel({ prefs, onPrefs, settings, onSettings, onPreview }: Props) {
  return (
    <div className="mt-4 grid animate-fade-in gap-5 rounded-xl border border-line bg-bg/40 p-4 text-xs sm:grid-cols-3" role="group" aria-label="Sound, challenges and theme">
      <fieldset className="min-w-0 space-y-3">
        <legend className="mb-2 font-mono uppercase tracking-[0.15em] text-sub">sound</legend>
        <Segmented
          label="Switch pack"
          value={prefs.soundPack}
          options={SOUND_PACKS.map((p) => ({ id: p.id, label: p.label, hint: p.hint }))}
          onChange={(soundPack) => {
            onPrefs({ soundPack });
            if (soundPack !== 'silent') window.setTimeout(onPreview, 30);
          }}
        />
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onPrefs({ muted: !prefs.muted })}
            aria-pressed={prefs.muted}
            title={prefs.muted ? 'Unmute sound effects (Alt+M)' : 'Mute sound effects (Alt+M)'}
            className={`rounded-md px-2 py-1 font-mono ${prefs.muted ? 'bg-error-dim/40 text-error' : 'text-sub-alt hover:text-text'}`}
          >
            {prefs.muted ? 'muted' : 'mute'}
          </button>
          <label className="flex min-w-0 flex-1 items-center gap-2">
            <span className="sr-only">Volume</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={prefs.volume}
              onChange={(e) => onPrefs({ volume: Number(e.target.value), muted: false })}
              onPointerUp={onPreview}
              onKeyUp={onPreview}
              disabled={prefs.muted}
              className="min-w-0 flex-1 accent-[var(--color-accent)] disabled:opacity-40"
              aria-valuetext={`${Math.round(prefs.volume * 100)}%`}
            />
            <span className="w-8 text-right font-mono tabular-nums text-sub-alt">{Math.round(prefs.volume * 100)}</span>
          </label>
        </div>
        <Segmented
          label="While the video speaks"
          value={prefs.duck}
          options={DUCK_POLICIES.map((d) => ({ id: d.id, label: d.label, hint: d.hint }))}
          onChange={(duck) => onPrefs({ duck })}
        />
      </fieldset>

      <fieldset className="min-w-0 space-y-2">
        <legend className="mb-2 font-mono uppercase tracking-[0.15em] text-sub">challenges</legend>
        <Check
          checked={settings.noBackspace}
          onChange={(v) => onSettings(v ? { noBackspace: true, stopOnError: false } : { noBackspace: false })}
          label="No backspace"
          hint="Wrong keys are typed and locked in. Pure precision — no corrections."
        />
        <Check
          checked={settings.speedRun}
          onChange={(v) => onSettings({ speedRun: v })}
          label="Speed run"
          hint="⚡ Flags sentences finished 15%+ faster than your ghost or session average."
        />
        <Check
          checked={settings.shadow}
          onChange={(v) => onSettings({ shadow: v })}
          label="Shadow after typing"
          hint="After an accurate sentence, it plays once more so you can speak along. Enter skips."
        />
        <div className="rounded-md p-1">
          <div className={settings.sprintLength ? 'text-accent' : 'text-text'}>Precision sprint</div>
          <div className="mt-0.5 text-sub">Clear a short run within an error budget — go over and it ends on the spot.</div>
          <div className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-1.5">
            <span className="text-sub-alt">length</span>
            <Segmented
              label="Sprint length"
              hideLabel
              value={String(settings.sprintLength)}
              options={[
                { id: '0', label: 'off', hint: 'No sprint' },
                { id: '5', label: '5', hint: '5 sentences' },
                { id: '10', label: '10', hint: '10 sentences' },
              ]}
              onChange={(v) => onSettings({ sprintLength: Number(v) as PracticeSettings['sprintLength'] })}
            />
            <span className="text-sub-alt">budget</span>
            <Segmented
              label="Error budget"
              hideLabel
              value={String(settings.sprintBudget)}
              options={[
                { id: '0', label: '0', hint: 'Sudden death: the first wrong key ends it' },
                { id: '1', label: '1', hint: 'One wrong key allowed' },
                { id: '3', label: '3', hint: 'Three wrong keys allowed' },
              ]}
              onChange={(v) => onSettings({ sprintBudget: Number(v) as PracticeSettings['sprintBudget'] })}
            />
          </div>
        </div>
        <Check
          checked={settings.ghost}
          onChange={(v) => onSettings({ ghost: v })}
          label="Ghost pace"
          hint="Race a faint caret moving at your previous best for each sentence."
        />
      </fieldset>

      <fieldset className="min-w-0">
        <legend className="mb-2 font-mono uppercase tracking-[0.15em] text-sub">accent</legend>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(ACCENTS) as AccentId[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => onPrefs({ accent: id })}
              aria-pressed={prefs.accent === id}
              className={`flex items-center gap-2 rounded-md border px-2 py-1 font-mono transition-colors ${
                prefs.accent === id ? 'border-[color:var(--color-accent)] text-text' : 'border-line text-sub-alt hover:text-text'
              }`}
            >
              <span className="h-3 w-3 rounded-full" style={{ background: ACCENTS[id].accent }} aria-hidden />
              {ACCENTS[id].label.toLowerCase()}
            </button>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function Segmented<T extends string>({
  label,
  hideLabel,
  value,
  options,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  value: T;
  options: { id: T; label: string; hint: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div>
      {!hideLabel && <div className="mb-1 text-sub-alt">{label}</div>}
      <div className="flex flex-wrap gap-1 rounded-lg bg-surface-2/60 p-0.5" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            title={o.hint}
            onClick={() => onChange(o.id)}
            className={`flex-1 rounded-md px-2 py-1 font-mono transition-colors ${value === o.id ? 'bg-surface text-accent' : 'text-sub hover:text-text'}`}
          >
            {o.label.toLowerCase()}
          </button>
        ))}
      </div>
    </div>
  );
}

function Check({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 rounded-md p-1 hover:bg-surface-2/40">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 accent-[var(--color-accent)]" />
      <span>
        <span className={checked ? 'text-accent' : 'text-text'}>{label}</span>
        <span className="mt-0.5 block text-sub">{hint}</span>
      </span>
    </label>
  );
}
