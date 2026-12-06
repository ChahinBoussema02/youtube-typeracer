import { useMemo } from 'react';
import type { CaptionTrack } from '../types';

interface Props {
  tracks: CaptionTrack[];
  value: string;
  onChange: (lang: string) => void;
  disabled?: boolean;
}

const REASON: Record<NonNullable<CaptionTrack['reason']>, string> = {
  ime: 'needs input-method support',
  rtl: 'right-to-left — coming soon',
};

function displayName(lang: string, uiNames: Intl.DisplayNames | null, fallback: string): string {
  let ui: string | undefined;
  let native: string | undefined;
  try {
    ui = uiNames?.of(lang);
  } catch {
    /* unknown code */
  }
  try {
    native = new Intl.DisplayNames([lang], { type: 'language' }).of(lang);
  } catch {
    /* unknown code */
  }
  if (!ui) return fallback;
  return native && native.toLowerCase() !== ui.toLowerCase() ? `${ui} — ${native}` : ui;
}

/** Caption language selector: every track the video offers, human-made captions first. */
export function LanguagePicker({ tracks, value, onChange, disabled }: Props) {
  const uiNames = useMemo(() => {
    try {
      return new Intl.DisplayNames([navigator.language || 'en'], { type: 'language' });
    } catch {
      return null;
    }
  }, []);

  const options = useMemo(
    () =>
      tracks.map((t) => ({
        ...t,
        label: `${displayName(t.lang, uiNames, t.name)}${t.kind === 'asr' ? ' · auto' : ''}`,
      })),
    [tracks, uiNames],
  );
  const supported = options.filter((o) => o.supported);
  const unsupported = options.filter((o) => !o.supported);
  const current = options.find((o) => o.lang === value);

  if (!options.length) return null;

  return (
    <label
      className="relative flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-sub-alt transition-colors focus-within:border-accent/70 hover:border-sub hover:text-text"
      title={`${supported.length} typeable caption language${supported.length === 1 ? '' : 's'}`}
    >
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
      </svg>
      <span className="max-w-[11rem] truncate sm:max-w-[16rem]">{current?.label ?? value}</span>
      {options.length > 1 && <span aria-hidden>▾</span>}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled || options.length < 2}
        aria-label="Caption language"
        className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-default"
      >
        {!current && <option value={value}>{value}</option>}
        <optgroup label={`Type in… (${supported.length})`}>
          {supported.map((o) => (
            <option key={o.lang} value={o.lang}>
              {o.label}
            </option>
          ))}
        </optgroup>
        {unsupported.length > 0 && (
          <optgroup label="Not typeable yet">
            {unsupported.map((o) => (
              <option key={o.lang} value={o.lang} disabled>
                {o.label} ({REASON[o.reason ?? 'ime']})
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </label>
  );
}
