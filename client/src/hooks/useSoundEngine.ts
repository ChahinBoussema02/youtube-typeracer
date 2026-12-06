import { useEffect, useMemo } from 'react';
import { soundEngine, type SoundSettings } from '../lib/sound/engine';
import type { Cue } from '../lib/sound/policy';

/**
 * Keeps the shared sound engine in step with the user's settings and the player state,
 * and returns stable, fire-and-forget play functions.
 */
export function useSoundEngine(settings: SoundSettings, videoPlaying: boolean) {
  const { pack, volume, muted, duck } = settings;
  useEffect(() => soundEngine.configure({ pack, volume, muted, duck }), [pack, volume, muted, duck]);
  useEffect(() => soundEngine.setVideoPlaying(videoPlaying), [videoPlaying]);
  useEffect(() => () => soundEngine.setVideoPlaying(false), []);

  // Browsers only start audio from a user gesture: unlock on the first one.
  useEffect(() => {
    const unlock = () => {
      soundEngine.unlock();
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    return () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
  }, []);

  return useMemo(
    () => ({
      cue: (c: Cue) => soundEngine.cue(c),
    }),
    [],
  );
}
