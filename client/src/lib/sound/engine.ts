import { duckLevel, effectiveLevel, masterLevel, recipeForCue, type Cue, type DuckPolicy, type Recipe, type SoundPack } from './policy';
import { playRecipe } from './synth';

export interface SoundSettings {
  pack: SoundPack;
  /** 0–1 */
  volume: number;
  muted: boolean;
  duck: DuckPolicy;
}

export const DEFAULT_SOUND: SoundSettings = { pack: 'tactile', volume: 0.6, muted: false, duck: 'duck' };

type ContextFactory = () => AudioContext | null;
type RecipePlayer = (ctx: BaseAudioContext, out: AudioNode, recipe: Recipe) => void;

const defaultFactory: ContextFactory = () => {
  const Ctor = typeof window !== 'undefined' ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) : undefined;
  if (!Ctor) return null;
  try {
    return new Ctor({ latencyHint: 'interactive' });
  } catch {
    return null;
  }
};

/** Smoothing time constant for gain changes (seconds) — fast, but click-free. */
const RAMP = 0.04;

/**
 * Low-latency effects bus:  sources → duck gain → master gain → speakers.
 *
 * The AudioContext is created lazily on the first sound (always inside a user gesture,
 * so browsers allow it), and every call is fire-and-forget: scheduling a few nodes takes
 * microseconds and never awaits, so it can't delay the keystroke that triggered it.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ducker: GainNode | null = null;
  private settings: SoundSettings = { ...DEFAULT_SOUND };
  private videoPlaying = false;
  private unavailable = false;

  constructor(
    private readonly createContext: ContextFactory = defaultFactory,
    private readonly play: RecipePlayer = playRecipe,
  ) {}

  configure(patch: Partial<SoundSettings>): void {
    this.settings = { ...this.settings, ...patch };
    this.applyGains();
  }

  get current(): Readonly<SoundSettings> {
    return this.settings;
  }

  /** Tell the engine whether the video is audibly playing (drives dictation-safe ducking). */
  setVideoPlaying(playing: boolean): void {
    if (playing === this.videoPlaying) return;
    this.videoPlaying = playing;
    this.applyGains();
  }

  get isVideoPlaying(): boolean {
    return this.videoPlaying;
  }

  /** The level an effect would currently be heard at (0 = silent). */
  get level(): number {
    return effectiveLevel({ ...this.settings, policy: this.settings.duck, videoPlaying: this.videoPlaying });
  }

  /** Create / resume the audio context. Call from a user gesture. */
  unlock(): void {
    const ctx = this.ensure();
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => {});
  }

  /** Play a typing / game cue through the current switch pack. */
  cue(cue: Cue): void {
    const recipe = recipeForCue(this.settings.pack, cue);
    if (recipe) this.fire(recipe);
  }

  private fire(recipe: Recipe): void {
    const ctx = this.ready();
    if (!ctx || !this.ducker) return;
    try {
      this.play(ctx, this.ducker, recipe);
    } catch {
      /* a failed effect must never break typing */
    }
  }

  /** The context, if a sound would actually be audible right now. */
  private ready(): AudioContext | null {
    if (this.level <= 0) return null; // muted / ducked to zero: skip synthesis entirely
    const ctx = this.ensure();
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => {});
    return ctx;
  }

  private ensure(): AudioContext | null {
    if (this.ctx || this.unavailable) return this.ctx;
    const ctx = this.createContext();
    if (!ctx) {
      this.unavailable = true;
      return null;
    }
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.ducker = ctx.createGain();
    this.ducker.connect(this.master).connect(ctx.destination);
    this.master.gain.value = masterLevel(this.settings.volume, this.settings.muted);
    this.ducker.gain.value = duckLevel(this.settings.duck, this.videoPlaying);
    return ctx;
  }

  private applyGains(): void {
    if (!this.ctx || !this.master || !this.ducker) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(masterLevel(this.settings.volume, this.settings.muted), t, RAMP);
    this.ducker.gain.setTargetAtTime(duckLevel(this.settings.duck, this.videoPlaying), t, RAMP);
  }
}

/** One shared engine (one AudioContext) for the whole app. */
export const soundEngine = new SoundEngine();
