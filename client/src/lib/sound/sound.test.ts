import { describe, expect, it, vi } from 'vitest';
import { SoundEngine } from './engine';
import { DUCKED_GAIN, duckLevel, effectiveLevel, masterLevel, recipeForCue } from './policy';

describe('sound policy', () => {
  it('ducks or mutes only while the video plays', () => {
    expect(duckLevel('duck', false)).toBe(1);
    expect(duckLevel('duck', true)).toBe(DUCKED_GAIN);
    expect(duckLevel('mute', true)).toBe(0);
    expect(duckLevel('off', true)).toBe(1);
  });

  it('maps volume perceptually and honours mute', () => {
    expect(masterLevel(0.5, false)).toBe(0.25);
    expect(masterLevel(2, false)).toBe(1);
    expect(masterLevel(0.8, true)).toBe(0);
    expect(masterLevel(Number.NaN, false)).toBe(0);
    expect(effectiveLevel({ volume: 1, muted: false, policy: 'mute', videoPlaying: true })).toBe(0);
  });

  it('picks recipes per switch pack', () => {
    expect(recipeForCue('silent', 'key')).toBeNull();
    expect(recipeForCue('silent', 'pb')).toBeNull();
    expect(recipeForCue('tactile', 'key')).toBe('key-tactile');
    expect(recipeForCue('typewriter', 'space')).toBe('space-typewriter');
    expect(recipeForCue('typewriter', 'complete')).toBe('carriage-return');
    expect(recipeForCue('linear', 'complete')).toBe('chime');
    expect(recipeForCue('linear', 'streakBreak')).toBe('wah-wah');
  });
});

/** Minimal stand-in for the Web Audio graph — enough to observe gains and scheduling. */
function fakeContext() {
  const param = () => ({ value: 1, setTargetAtTime: vi.fn(function (this: { value: number }, v: number) { this.value = v; }) });
  const node = () => ({ gain: param(), connect: vi.fn((n: unknown) => n) });
  const ctx = {
    state: 'running' as AudioContextState,
    currentTime: 0,
    destination: {},
    createGain: vi.fn(node),
    resume: vi.fn(() => Promise.resolve()),
    decodeAudioData: vi.fn(),
  };
  return ctx;
}

describe('SoundEngine', () => {
  const setup = () => {
    const ctx = fakeContext();
    const play = vi.fn();
    const engine = new SoundEngine(() => ctx as unknown as AudioContext, play);
    return { ctx, play, engine };
  };

  it('creates the context lazily and plays the pack recipe', () => {
    const { ctx, play, engine } = setup();
    expect(ctx.createGain).not.toHaveBeenCalled();
    engine.configure({ pack: 'linear' });
    engine.cue('key');
    expect(play).toHaveBeenCalledWith(ctx, expect.anything(), 'key-linear');
  });

  it('skips synthesis entirely when muted, silent, or muted-while-speaking', () => {
    const { play, engine } = setup();
    engine.configure({ muted: true });
    engine.cue('key');
    engine.cue('pb');
    engine.configure({ muted: false, pack: 'silent' });
    engine.cue('complete');
    engine.configure({ pack: 'tactile', duck: 'mute' });
    engine.setVideoPlaying(true);
    engine.cue('key');
    expect(play).not.toHaveBeenCalled();
    engine.setVideoPlaying(false);
    engine.cue('key');
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('silent pack plays no cues at all', () => {
    const { play, engine } = setup();
    engine.configure({ pack: 'silent' });
    for (const c of ['key', 'space', 'error', 'complete', 'perfect', 'pb', 'milestone', 'streakBreak'] as const) engine.cue(c);
    expect(play).not.toHaveBeenCalled();
  });

  it('ducks the effects bus while the video plays', () => {
    const { ctx, engine } = setup();
    engine.cue('key'); // builds the graph
    const ducker = ctx.createGain.mock.results[1]!.value as { gain: { setTargetAtTime: ReturnType<typeof vi.fn> } };
    engine.setVideoPlaying(true);
    expect(ducker.gain.setTargetAtTime).toHaveBeenLastCalledWith(DUCKED_GAIN, 0, expect.any(Number));
    expect(engine.level).toBeCloseTo(0.36 * DUCKED_GAIN);
    engine.setVideoPlaying(false);
    expect(ducker.gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 0, expect.any(Number));
  });

  it('a failing recipe never throws into the typing path', () => {
    const ctx = fakeContext();
    const engine = new SoundEngine(() => ctx as unknown as AudioContext, () => {
      throw new Error('boom');
    });
    expect(() => engine.cue('key')).not.toThrow();
  });

  it('degrades silently without Web Audio', () => {
    const engine = new SoundEngine(() => null);
    expect(() => engine.cue('key')).not.toThrow();
    expect(() => engine.unlock()).not.toThrow();
  });
});
