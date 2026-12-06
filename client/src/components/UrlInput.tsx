import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { parseStartTime, parseVideoId } from '../lib/youtubeUrl';

export function UrlInput({ autoFocus = false }: { autoFocus?: boolean }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const id = parseVideoId(value);
    if (!id) {
      setError('That does not look like a YouTube link. Try youtube.com/watch?v=… or youtu.be/…');
      return;
    }
    const t = parseStartTime(value);
    navigate(`/watch/${id}${t ? `?t=${t}` : ''}`);
  };

  return (
    <form onSubmit={submit} className="w-full">
      <div
        className={`flex items-center gap-2 rounded-xl border bg-surface p-1.5 pl-4 transition-colors focus-within:border-accent/70 ${
          error ? 'border-error/70' : 'border-line'
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-sub" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" strokeLinecap="round" />
        </svg>
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          autoFocus={autoFocus}
          placeholder="Paste any YouTube link…"
          aria-label="YouTube video URL"
          aria-invalid={Boolean(error)}
          className="min-w-0 flex-1 bg-transparent py-2 text-text placeholder:text-sub focus:outline-none"
        />
        <button
          type="submit"
          className="shrink-0 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-bg transition-colors hover:bg-accent-dim disabled:opacity-40"
          disabled={!value.trim()}
        >
          Practice
        </button>
      </div>
      {error && <p className="mt-2 animate-fade-in text-sm text-error">{error}</p>}
    </form>
  );
}
