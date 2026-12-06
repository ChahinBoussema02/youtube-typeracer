import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { GoogleButton } from '../components/Header';
import { Kbd } from '../components/Kbd';
import { UrlInput } from '../components/UrlInput';
import { VideoCard, VideoCardSkeleton, VideoGrid } from '../components/VideoCard';
import { useAuth } from '../hooks/useAuth';
import { useFeed } from '../hooks/useFeed';
import { formatRelative } from '../lib/format';
import { readHistory } from '../lib/history';
import { clearProgress, listProgress, loadProgress, progressPercent, type SavedProgress } from '../lib/progress';
import type { FeedKind } from '../types';

const TABS: { kind: FeedKind; label: string; hint: string }[] = [
  { kind: 'foryou', label: 'For you', hint: 'Picked from your likes and subscriptions — interest matches only include captioned videos.' },
  { kind: 'subscriptions', label: 'Subscriptions', hint: 'Newest uploads from every channel you follow.' },
  { kind: 'liked', label: 'Liked', hint: 'Videos you liked on YouTube.' },
  { kind: 'trending', label: 'Trending', hint: 'Popular right now in your region.' },
];

const EMPTY: Record<FeedKind, string> = {
  foryou: 'Not enough to go on yet — like a few videos on YouTube and this fills up.',
  subscriptions: 'No uploads from your subscriptions.',
  liked: 'No liked videos yet.',
  trending: 'Nothing trending right now.',
};

function initialTab(): FeedKind {
  const saved = sessionStorage.getItem('ytr:tab');
  return TABS.some((t) => t.kind === saved) ? (saved as FeedKind) : 'foryou';
}

/** Public talks with good captions, handy for a first try without signing in. */
const SAMPLES = [
  { id: 'arj7oStGLkU', title: 'Inside the Mind of a Master Procrastinator', channel: 'TED · Tim Urban' },
  { id: 'iG9CE55wbtY', title: 'Do schools kill creativity?', channel: 'TED · Sir Ken Robinson' },
  { id: 'UF8uR6Z6KLc', title: "Steve Jobs' 2005 Stanford Commencement Address", channel: 'Stanford' },
  { id: 'jNQXAC9IVRw', title: 'Me at the zoo', channel: 'jawed · 19 seconds' },
];

const AUTH_ERRORS: Record<string, string> = {
  access_denied: 'Google sign-in was cancelled.',
  invalid_state: 'Sign-in expired or was tampered with. Please try again.',
  token_exchange_failed: 'Could not complete Google sign-in. Check the server OAuth configuration.',
};

export function HomePage() {
  const { user, oauthEnabled, youtubeAccess, loading, login } = useAuth();
  const [params, setParams] = useSearchParams();
  const authError = params.get('auth_error');
  const [tab, setTab] = useState<FeedKind>(initialTab);
  const feed = useFeed(tab, Boolean(user) && youtubeAccess !== false);
  const needsYouTubeGrant = youtubeAccess === false || feed.error?.code === 'insufficient_scope';
  const [history] = useState(readHistory);
  const [unfinished, setUnfinished] = useState<SavedProgress[]>(() => listProgress(loadProgress()));
  const forget = (p: SavedProgress) => {
    clearProgress(p.videoId, p.lang);
    setUnfinished((list) => list.filter((x) => x !== p));
  };

  useEffect(() => {
    sessionStorage.setItem('ytr:tab', tab);
  }, [tab]);

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-20 sm:px-6">
      <section className="mx-auto max-w-2xl py-10 text-center sm:py-16">
        <h1 className="text-3xl font-light tracking-tight text-bright sm:text-4xl">
          Type what you <span className="text-accent">hear</span>.
        </h1>
        <p className="mx-auto mt-3 max-w-lg text-sub-alt">
          Pick any YouTube video. It plays one sentence at a time and waits for you to type it — then keeps going.
        </p>
        <div className="mt-8">
          <UrlInput autoFocus />
        </div>
        <p className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-sub">
          <span className="flex items-center gap-1.5">
            <Kbd>tab</Kbd> replay sentence
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>esc</Kbd> pause / play
          </span>
        </p>
      </section>

      {authError && (
        <div className="mb-8 flex items-center justify-between rounded-lg border border-error/40 bg-error-dim/20 px-4 py-3 text-sm text-text">
          <span>{AUTH_ERRORS[authError] ?? `Sign-in failed (${authError}).`}</span>
          <button type="button" onClick={() => setParams({})} className="text-sub hover:text-text" aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      {unfinished.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-4 text-sm uppercase tracking-[0.18em] text-sub">Continue where you left off</h2>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {unfinished.map((p) => (
              <ContinueCard key={`${p.videoId}:${p.lang}`} progress={p} onForget={() => forget(p)} />
            ))}
          </div>
        </section>
      )}

      {history.length > 0 && (
        <section className="mb-12">
          <h2 className="mb-4 text-sm uppercase tracking-[0.18em] text-sub">Recent practice</h2>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {history.map((h) => (
              <Link
                key={h.videoId}
                to={`/watch/${h.videoId}${h.lang && h.lang !== 'en' ? `?lang=${encodeURIComponent(h.lang)}` : ''}`}
                className="flex w-72 shrink-0 gap-3 rounded-xl border border-line bg-surface p-2.5 transition-colors hover:border-sub"
              >
                <img src={`https://i.ytimg.com/vi/${h.videoId}/mqdefault.jpg`} alt="" className="h-14 w-24 rounded-md object-cover" />
                <div className="min-w-0">
                  <div className="truncate text-sm text-text">{h.title || h.videoId}</div>
                  <div className="mt-1 font-mono text-xs text-sub">
                    <span className="text-accent">{h.wpm}</span> wpm · {h.accuracy}% · {formatRelative(h.at)}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {!user && (
        <section className="mb-12">
          <h2 className="mb-4 text-sm uppercase tracking-[0.18em] text-sub">Try one</h2>
          <VideoGrid>
            {SAMPLES.map((v) => (
              <Link key={v.id} to={`/watch/${v.id}`} className="group block rounded-xl outline-offset-4">
                <div className="relative aspect-video overflow-hidden rounded-xl bg-surface ring-1 ring-line">
                  <img
                    src={`https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </div>
                <h3 className="mt-3 line-clamp-2 text-sm text-text group-hover:text-bright">{v.title}</h3>
                <p className="mt-1 text-xs text-sub">{v.channel}</p>
              </Link>
            ))}
          </VideoGrid>
        </section>
      )}

      {loading ? null : user ? (
        <section>
          <div className="mb-2 flex items-center gap-1 overflow-x-auto border-b border-line" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.kind}
                role="tab"
                type="button"
                aria-selected={tab === t.kind}
                onClick={() => setTab(t.kind)}
                className={`-mb-px shrink-0 border-b-2 px-4 py-2.5 text-sm transition-colors ${
                  tab === t.kind ? 'border-accent text-text' : 'border-transparent text-sub hover:text-text'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <p className="mb-6 text-xs text-sub">{TABS.find((t) => t.kind === tab)?.hint}</p>

          {needsYouTubeGrant ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center">
              <h3 className="text-text">YouTube access wasn&apos;t granted</h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-sub-alt">
                You&apos;re signed in, but Google didn&apos;t give this app permission to read your YouTube account. Sign in again and,
                on Google&apos;s consent screen, tick <span className="text-text">&ldquo;View your YouTube account&rdquo;</span> (or
                &ldquo;Select all&rdquo;).
              </p>
              <div className="mt-5 flex justify-center">
                <GoogleButton onClick={login} label="Grant YouTube access" />
              </div>
            </div>
          ) : feed.error ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center">
              <p className="text-text">{feed.error.message}</p>
              {feed.error.status === 401 ? (
                <div className="mt-4 flex justify-center">
                  <GoogleButton onClick={login} label="Sign in again" />
                </div>
              ) : (
                <button type="button" onClick={feed.reload} className="mt-4 text-sm text-accent hover:underline">
                  Try again
                </button>
              )}
            </div>
          ) : (
            <>
              <VideoGrid>
                {feed.loading
                  ? Array.from({ length: 8 }, (_, i) => <VideoCardSkeleton key={i} />)
                  : feed.items.map((v) => <VideoCard key={v.id} video={v} />)}
              </VideoGrid>
              {!feed.loading && feed.items.length === 0 && (
                <p className="py-16 text-center text-sub">{EMPTY[tab]}</p>
              )}
              {feed.hasMore && (
                <div className="mt-10 flex flex-col items-center gap-3">
                  {feed.loadMoreError && <p className="text-sm text-error">{feed.loadMoreError.message}</p>}
                  <button
                    type="button"
                    onClick={feed.loadMore}
                    disabled={feed.loadingMore}
                    className="rounded-lg border border-line px-5 py-2 text-sm text-sub-alt hover:border-sub hover:text-text disabled:opacity-50"
                  >
                    {feed.loadingMore ? 'Loading…' : 'Load more'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : (
        <section className="rounded-2xl border border-line bg-surface p-8 text-center sm:p-10">
          {oauthEnabled ? (
            <>
              <h2 className="text-lg text-text">Practise on videos you actually watch</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-sub-alt">
                Connect your YouTube account to browse trending videos, your subscriptions and your liked videos. Read-only access.
              </p>
              <div className="mt-6 flex justify-center">
                <GoogleButton onClick={login} />
              </div>
            </>
          ) : (
            <>
              <h2 className="text-lg text-text">Paste a link to get started</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-sub-alt">
                Google sign-in isn&apos;t configured on this server, so personal feeds are off. Any public video with captions works with
                the link box above.
              </p>
            </>
          )}
        </section>
      )}
    </main>
  );
}

function ContinueCard({ progress: p, onForget }: { progress: SavedProgress; onForget: () => void }) {
  const pct = progressPercent(p);
  return (
    <div className="group relative w-72 shrink-0">
      <Link
        to={`/watch/${p.videoId}?lang=${encodeURIComponent(p.lang)}`}
        className="flex gap-3 rounded-xl border border-line bg-surface p-2.5 transition-colors hover:border-sub"
        aria-label={`Continue ${p.title}: ${p.done} of ${p.total} sentences done`}
      >
        <img src={`https://i.ytimg.com/vi/${p.videoId}/mqdefault.jpg`} alt="" className="h-14 w-24 rounded-md object-cover" />
        <div className="min-w-0 flex-1 pr-4">
          <div className="truncate text-sm text-text">{p.title || p.videoId}</div>
          <div className="mt-1 truncate font-mono text-xs text-sub">
            <span className="text-accent">{pct}%</span> · {p.done}/{p.total} · {formatRelative(p.updatedAt)}
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </Link>
      <button
        type="button"
        onClick={onForget}
        title="Forget this progress"
        aria-label={`Forget progress on ${p.title}`}
        className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-md text-xs text-sub transition-opacity hover:bg-surface-2 hover:text-text focus:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
      >
        ✕
      </button>
    </div>
  );
}
