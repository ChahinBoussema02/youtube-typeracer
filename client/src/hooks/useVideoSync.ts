import { useCallback, useEffect, useRef, useState } from 'react';
import { canContinueFrom } from '../lib/passages';
import type { Segment } from '../types';

/**
 * - `idle`     nothing has been played yet
 * - `playing`  the active sentence is playing
 * - `waiting`  auto-paused at the sentence's end boundary — the user's turn to type
 * - `paused`   paused manually (Esc) before the boundary
 * - `buffering`
 */
export type SyncPhase = 'idle' | 'playing' | 'waiting' | 'paused' | 'buffering';

interface Bounds {
  start: number;
  end: number;
}

/** Ignore stale player time readings for this long after a seek. */
const SEEK_SETTLE_MS = 700;
/** Max time we extrapolate past the last reported player time. */
const MAX_EXTRAPOLATION_S = 0.6;
/** Stop this many seconds early to absorb postMessage latency. */
const BOUNDARY_EPSILON_S = 0.04;

/**
 * Bridges sentence boundaries and the YouTube IFrame player.
 *
 * The IFrame API only refreshes `getCurrentTime()` every ~100–250ms via postMessage,
 * which is far too coarse to stop on a word boundary. We keep a high-resolution clock by
 * anchoring each fresh player reading to `performance.now()` and extrapolating with the
 * playback rate inside a requestAnimationFrame loop, then pause the moment the estimate
 * crosses the sentence end.
 */
export function useVideoSync(player: YT.Player | null, segments: Segment[], playbackRate: number) {
  const [phase, setPhase] = useState<SyncPhase>('idle');
  const [progress, setProgress] = useState(0);

  const boundsRef = useRef<Bounds | null>(null);
  const playingRef = useRef(false);
  const autoPausingRef = useRef(false);
  const clockRef = useRef({ raw: 0, stamp: 0, seekUntil: 0, seekTarget: 0 });
  const progressRef = useRef(0);
  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;

  const estimateTime = useCallback((p: YT.Player): number => {
    const now = performance.now();
    const clock = clockRef.current;
    const raw = p.getCurrentTime?.() ?? 0;
    const settling = now < clock.seekUntil;

    // During a seek the player may still report the pre-seek position; trust the target instead.
    if (settling && Math.abs(raw - clock.seekTarget) > 1) {
      return clock.seekTarget + (playingRef.current ? ((now - clock.stamp) / 1000) * (p.getPlaybackRate?.() ?? 1) : 0);
    }
    if (raw !== clock.raw) {
      clock.raw = raw;
      clock.stamp = now;
    }
    if (!playingRef.current) return raw;
    const elapsed = Math.min((now - clock.stamp) / 1000, MAX_EXTRAPOLATION_S);
    return raw + elapsed * (p.getPlaybackRate?.() ?? 1);
  }, []);

  // High-resolution boundary watcher.
  useEffect(() => {
    if (!player) return;
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      tick();
    };
    const tick = () => {
      const bounds = boundsRef.current;
      if (!bounds || !playingRef.current) return;
      const t = estimateTime(player);
      const span = Math.max(0.001, bounds.end - bounds.start);
      const pct = Math.min(1, Math.max(0, (t - bounds.start) / span));
      if (Math.abs(pct - progressRef.current) > 0.01 || pct === 1) {
        progressRef.current = pct;
        setProgress(pct);
      }
      if (t >= bounds.end - BOUNDARY_EPSILON_S) {
        autoPausingRef.current = true;
        playingRef.current = false;
        player.pauseVideo();
        progressRef.current = 1;
        setProgress(1);
        setPhase('waiting');
      }
    };
    raf = requestAnimationFrame(loop);
    // rAF is suspended when the page is occluded/backgrounded; a coarse timer keeps the boundary enforced.
    const fallback = window.setInterval(tick, 50);
    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(fallback);
    };
  }, [player, estimateTime]);

  useEffect(() => {
    if (player) player.setPlaybackRate(playbackRate);
  }, [player, playbackRate]);

  /** Wire this to the player's onStateChange. */
  const handleStateChange = useCallback((state: YT.PlayerState) => {
    const S = window.YT.PlayerState;
    if (state === S.PLAYING) {
      playingRef.current = true;
      clockRef.current.stamp = performance.now();
      setPhase('playing');
    } else if (state === S.PAUSED) {
      playingRef.current = false;
      if (autoPausingRef.current) {
        autoPausingRef.current = false;
        setPhase('waiting');
      } else {
        setPhase((p) => (p === 'waiting' ? p : 'paused'));
      }
    } else if (state === S.BUFFERING) {
      playingRef.current = false;
      setPhase((p) => (p === 'idle' ? p : 'buffering'));
    } else if (state === S.ENDED) {
      playingRef.current = false;
      setPhase('waiting');
      setProgress(1);
    }
  }, []);

  const seekAndPlay = useCallback(
    (bounds: Bounds) => {
      if (!player) return;
      const now = performance.now();
      boundsRef.current = bounds;
      autoPausingRef.current = false;
      clockRef.current = { raw: bounds.start, stamp: now, seekUntil: now + SEEK_SETTLE_MS, seekTarget: bounds.start };
      progressRef.current = 0;
      setProgress(0);
      player.seekTo(bounds.start, true);
      player.playVideo();
    },
    [player],
  );

  const boundsOf = (i: number): Bounds | null => {
    const seg = segmentsRef.current[i];
    return seg ? { start: seg.start, end: seg.start + seg.duration } : null;
  };

  /** Seek to the start of sentence `i` and play exactly that sentence. */
  const playSegment = useCallback(
    (i: number) => {
      const b = boundsOf(i);
      if (b) seekAndPlay(b);
    },
    [seekAndPlay],
  );

  /**
   * Move on to sentence `i` without going backwards. If the video is already playing into it
   * (fast typist), just extend the boundary. If it auto-paused at the previous sentence's end,
   * carry on from exactly that spot — seeking to the new sentence's start would replay the
   * last words, since caption timings overlap and the pause lands a beat after the boundary.
   */
  const advanceTo = useCallback(
    (i: number) => {
      const b = boundsOf(i);
      if (!b || !player) return;
      const t = estimateTime(player);
      if (!canContinueFrom(t, b.start, b.end)) {
        seekAndPlay(b);
        return;
      }
      boundsRef.current = b;
      if (playingRef.current) return;
      const now = performance.now();
      autoPausingRef.current = false;
      clockRef.current = { raw: t, stamp: now, seekUntil: 0, seekTarget: t };
      progressRef.current = 0;
      setProgress(0);
      player.playVideo();
    },
    [player, estimateTime, seekAndPlay],
  );

  const replay = useCallback(() => {
    if (boundsRef.current) seekAndPlay(boundsRef.current);
  }, [seekAndPlay]);

  const pause = useCallback(() => {
    if (!player) return;
    playingRef.current = false;
    player.pauseVideo();
    setPhase('paused');
  }, [player]);

  /** Esc: pause while playing; resume mid-sentence; replay if the sentence already finished. */
  const togglePlay = useCallback(() => {
    if (!player || !boundsRef.current) return;
    if (playingRef.current) {
      pause();
      return;
    }
    const t = player.getCurrentTime();
    const b = boundsRef.current;
    if (t >= b.end - 0.15 || t < b.start - 0.5) seekAndPlay(b);
    else player.playVideo();
  }, [player, pause, seekAndPlay]);

  const stop = useCallback(() => {
    boundsRef.current = null;
    if (player) {
      playingRef.current = false;
      player.pauseVideo();
    }
  }, [player]);

  return { phase, progress, handleStateChange, playSegment, advanceTo, replay, togglePlay, pause, stop };
}

export type VideoSync = ReturnType<typeof useVideoSync>;
