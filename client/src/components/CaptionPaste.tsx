import { useId, useRef, useState } from 'react';
import { ApiError, api } from '../lib/api';
import type { TranscriptResponse } from '../types';

interface Props {
  videoId: string;
  /** Video length in seconds (spreads plain-text timings across the video), if the player knows it. */
  getDuration: () => number | undefined;
  onLoaded: (t: TranscriptResponse) => void;
  onCancel?: () => void;
  /** Why the panel is showing (e.g. the caption error), shown as the lead-in. */
  reason?: string;
}

const MAX_BYTES = 500_000;

/** Paste or upload .srt / .vtt / plain text when YouTube's captions are missing or blocked. */
export function CaptionPaste({ videoId, getDuration, onLoaded, onCancel, reason }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const id = useId();

  const submit = async (content: string) => {
    if (!content.trim()) {
      setError('Paste some captions first.');
      return;
    }
    if (new Blob([content]).size > MAX_BYTES) {
      setError('That transcript is too long (500 KB max).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onLoaded(await api.customTranscript(videoId, { content, duration: getDuration() }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Something went wrong reading those captions.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl animate-fade-in py-2 text-left">
      {reason && <p className="mb-3 text-center text-text">{reason}</p>}
      <label htmlFor={id} className="block text-sm text-sub-alt">
        Paste the transcript or captions — <span className="font-mono text-xs">.srt</span>,{' '}
        <span className="font-mono text-xs">.vtt</span> or plain text.
      </label>
      <textarea
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={6}
        spellCheck={false}
        placeholder={'1\n00:00:01,000 --> 00:00:03,500\nSo in college, I was a government major…\n\n…or just paste plain text.'}
        className="mt-2 w-full resize-y rounded-lg border border-line bg-bg/60 p-3 font-mono text-sm text-text placeholder:text-sub/60 focus:border-[color:var(--color-accent)] focus:outline-none"
      />
      <p className="mt-1.5 text-xs text-sub">
        Timed files keep their timings. Plain text is spread evenly over the video, so pauses will be approximate.
      </p>
      {error && (
        <p className="mt-2 text-sm text-error" role="alert">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void submit(text)}
          disabled={busy}
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-bg hover:bg-accent-dim disabled:opacity-50"
        >
          {busy ? 'Reading…' : 'Use these captions'}
        </button>
        <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} className="rounded-lg border border-line px-4 py-2 text-sm text-text hover:bg-surface-2">
          Upload a file…
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-sm text-sub-alt hover:text-text">
            Cancel
          </button>
        )}
        <input
          ref={fileRef}
          type="file"
          accept=".srt,.vtt,.txt,text/vtt,text/plain,application/x-subrip"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            if (file.size > MAX_BYTES) {
              setError('That file is too large (500 KB max).');
              return;
            }
            const content = await file.text();
            setText(content);
            void submit(content);
          }}
        />
      </div>
    </div>
  );
}
