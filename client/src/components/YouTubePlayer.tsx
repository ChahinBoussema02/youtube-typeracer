import { memo, useEffect, useRef, useState } from 'react';
import { PLAYER_ERRORS, loadYouTubeIframeApi } from '../lib/youtubeIframe';

interface Props {
  videoId: string;
  onReady: (player: YT.Player) => void;
  onStateChange: (state: YT.PlayerState) => void;
  onError?: (message: string) => void;
}

/**
 * Responsive YouTube IFrame player. The 16:9 box is reserved up front so nothing
 * shifts when the iframe arrives. Native controls are hidden — playback is driven
 * entirely by the sentence sync engine.
 */
function YouTubePlayerImpl({ videoId, onReady, onStateChange, onError }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onReady, onStateChange, onError });
  handlers.current = { onReady, onStateChange, onError };
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let player: YT.Player | null = null;
    let disposed = false;
    setReady(false);
    setError(null);

    loadYouTubeIframeApi()
      .then((YTApi) => {
        if (disposed || !hostRef.current) return;
        const mount = document.createElement('div');
        hostRef.current.replaceChildren(mount);
        player = new YTApi.Player(mount, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            cc_load_policy: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            enablejsapi: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (e) => {
              if (disposed) return;
              setReady(true);
              if (import.meta.env.DEV) (window as unknown as { __ytPlayer: YT.Player }).__ytPlayer = e.target;
              handlers.current.onReady(e.target);
            },
            onStateChange: (e) => {
              // On-screen captions would give the answer away (users may have CC on by default).
              if (e.data === YTApi.PlayerState.PLAYING) hideCaptions(e.target);
              handlers.current.onStateChange(e.data);
            },
            onError: (e) => {
              const msg = PLAYER_ERRORS[e.data as number] ?? `Player error (${String(e.data)})`;
              setError(msg);
              handlers.current.onError?.(msg);
            },
          },
        });
      })
      .catch((err: Error) => {
        setError(err.message);
        handlers.current.onError?.(err.message);
      });

    return () => {
      disposed = true;
      try {
        player?.destroy();
      } catch {
        /* iframe already gone */
      }
    };
  }, [videoId]);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black ring-1 ring-line">
      <div ref={hostRef} className="absolute inset-0 [&_iframe]:h-full [&_iframe]:w-full" />
      {!ready && !error && (
        <div className="absolute inset-0 grid place-items-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-sub border-t-accent" aria-label="Loading player" />
        </div>
      )}
      {error && (
        <div className="absolute inset-0 grid place-items-center bg-bg/90 p-6 text-center text-sm text-error">{error}</div>
      )}
    </div>
  );
}

export const YouTubePlayer = memo(YouTubePlayerImpl);

function hideCaptions(player: YT.Player) {
  const p = player as YT.Player & { unloadModule?: (name: string) => void };
  try {
    p.unloadModule?.('captions');
    p.unloadModule?.('cc');
  } catch {
    /* module API unavailable — nothing to hide */
  }
}
