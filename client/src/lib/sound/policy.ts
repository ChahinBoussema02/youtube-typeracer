/**
 * Pure sound decisions — which recipe plays for an event, and how loud — kept free of
 * Web Audio so they can be unit-tested and reasoned about on their own.
 */

export type SoundPack = 'silent' | 'linear' | 'tactile' | 'typewriter';
/** What happens to sound effects while the video is speaking. */
export type DuckPolicy = 'duck' | 'mute' | 'off';

/** Typing / game events. */
export type Cue = 'key' | 'space' | 'error' | 'complete' | 'perfect' | 'pb' | 'milestone' | 'streakBreak';

/** Synth recipes implemented in synth.ts. */
export type Recipe =
  | 'key-linear'
  | 'key-tactile'
  | 'key-typewriter'
  | 'space-linear'
  | 'space-tactile'
  | 'space-typewriter'
  | 'error'
  | 'chime'
  | 'carriage-return'
  | 'sparkle'
  | 'pb'
  | 'milestone'
  | 'wah-wah';

export const SOUND_PACKS: { id: SoundPack; label: string; hint: string }[] = [
  { id: 'silent', label: 'Silent', hint: 'No typing or milestone sounds' },
  { id: 'linear', label: 'Linear', hint: 'Smooth, muted mechanical thock' },
  { id: 'tactile', label: 'Tactile', hint: 'Crisp bump with a bottom-out click' },
  { id: 'typewriter', label: 'Typewriter', hint: 'Clacky keys and a carriage-return bell' },
];

export const DUCK_POLICIES: { id: DuckPolicy; label: string; hint: string }[] = [
  { id: 'duck', label: 'Duck', hint: 'Quieter while the video speaks' },
  { id: 'mute', label: 'Mute', hint: 'Silent while the video speaks' },
  { id: 'off', label: 'Off', hint: 'Always full volume' },
];

/** Gain multiplier applied while the player is actively playing speech. */
export const DUCKED_GAIN = 0.18;

export function duckLevel(policy: DuckPolicy, videoPlaying: boolean): number {
  if (!videoPlaying || policy === 'off') return 1;
  return policy === 'mute' ? 0 : DUCKED_GAIN;
}

/** Master output gain. Volume is 0–1 and mapped onto a perceptual (squared) curve. */
export function masterLevel(volume: number, muted: boolean): number {
  if (muted || !Number.isFinite(volume)) return 0;
  const v = Math.min(1, Math.max(0, volume));
  return v * v;
}

/** Final gain an effect would be heard at — 0 means it is pointless to synthesize it. */
export function effectiveLevel(opts: { volume: number; muted: boolean; policy: DuckPolicy; videoPlaying: boolean }): number {
  return masterLevel(opts.volume, opts.muted) * duckLevel(opts.policy, opts.videoPlaying);
}

/** The recipe a typing/game cue maps to for a given pack, or null for none. */
export function recipeForCue(pack: SoundPack, cue: Cue): Recipe | null {
  if (pack === 'silent') return null;
  switch (cue) {
    case 'key':
      return `key-${pack}`;
    case 'space':
      return `space-${pack}`;
    case 'error':
      return 'error';
    case 'complete':
      return pack === 'typewriter' ? 'carriage-return' : 'chime';
    case 'perfect':
      return pack === 'typewriter' ? 'carriage-return' : 'sparkle';
    case 'pb':
      return 'pb';
    case 'milestone':
      return 'milestone';
    case 'streakBreak':
      return 'wah-wah';
  }
}
