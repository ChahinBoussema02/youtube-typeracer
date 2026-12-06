import type { Recipe } from './policy';

/**
 * Procedural sound recipes built from oscillators and filtered noise. Everything is
 * generated on the audio thread at schedule time — no files, no network, no decode latency.
 */

let noiseCache: WeakMap<BaseAudioContext, AudioBuffer> | null = null;

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  noiseCache ??= new WeakMap();
  let buf = noiseCache.get(ctx);
  if (!buf) {
    buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, buf);
  }
  return buf;
}

/** Small random variation so repeated keystrokes don't sound like a machine gun. */
const jitter = (amount: number) => 1 + (Math.random() * 2 - 1) * amount;

interface Env {
  attack?: number;
  /** Total length in seconds (exponential decay to silence). */
  dur: number;
  gain: number;
}

function envelope(ctx: BaseAudioContext, at: number, { attack = 0.002, dur, gain }: Env): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(attack + 0.005, dur));
  return g;
}

interface NoiseOpts extends Env {
  type: BiquadFilterType;
  freq: number;
  freqEnd?: number;
  q?: number;
}

function noise(ctx: BaseAudioContext, out: AudioNode, at: number, o: NoiseOpts): void {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = o.type;
  filter.frequency.setValueAtTime(o.freq, at);
  if (o.freqEnd) filter.frequency.exponentialRampToValueAtTime(o.freqEnd, at + o.dur);
  filter.Q.value = o.q ?? 1;
  const env = envelope(ctx, at, o);
  src.connect(filter).connect(env).connect(out);
  src.start(at, Math.random() * Math.max(0, 1.9 - o.dur), o.dur + 0.05);
}

interface ToneOpts extends Env {
  type?: OscillatorType;
  freq: number;
  freqEnd?: number;
  /** Glide time to freqEnd (defaults to the whole note). */
  glide?: number;
  lowpass?: number;
}

function tone(ctx: BaseAudioContext, out: AudioNode, at: number, o: ToneOpts): void {
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.freq, at);
  if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, at + (o.glide ?? o.dur));
  const env = envelope(ctx, at, o);
  if (o.lowpass) {
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = o.lowpass;
    osc.connect(lp).connect(env).connect(out);
  } else {
    osc.connect(env).connect(out);
  }
  osc.start(at);
  osc.stop(at + o.dur + 0.05);
}

const NOTE = (semitonesFromA4: number) => 440 * 2 ** (semitonesFromA4 / 12);
const C5 = NOTE(3);
const E5 = NOTE(7);
const G5 = NOTE(10);
const C6 = NOTE(15);
const E6 = NOTE(19);
const G6 = NOTE(22);
const C7 = NOTE(27);

/** Schedule `recipe` on `out` starting at `at` (AudioContext time). */
export function playRecipe(ctx: BaseAudioContext, out: AudioNode, recipe: Recipe, at = ctx.currentTime): void {
  switch (recipe) {
    // ── switches ───────────────────────────────────────────────────────────
    case 'key-linear': {
      const p = jitter(0.05);
      tone(ctx, out, at, { freq: 210 * p, freqEnd: 120 * p, dur: 0.05, gain: 0.32 });
      noise(ctx, out, at, { type: 'lowpass', freq: 1500 * p, dur: 0.03, gain: 0.22 });
      break;
    }
    case 'space-linear':
      tone(ctx, out, at, { freq: 150, freqEnd: 85, dur: 0.07, gain: 0.38 });
      noise(ctx, out, at, { type: 'lowpass', freq: 900, dur: 0.045, gain: 0.25 });
      break;
    case 'key-tactile': {
      const p = jitter(0.06);
      noise(ctx, out, at, { type: 'bandpass', freq: 3200 * p, q: 1.4, dur: 0.012, gain: 0.5 });
      tone(ctx, out, at + 0.012, { freq: 180 * p, freqEnd: 110 * p, dur: 0.045, gain: 0.3 });
      noise(ctx, out, at + 0.018, { type: 'highpass', freq: 2200 * p, dur: 0.018, gain: 0.25 });
      break;
    }
    case 'space-tactile':
      noise(ctx, out, at, { type: 'bandpass', freq: 2200, q: 1.2, dur: 0.016, gain: 0.45 });
      tone(ctx, out, at + 0.014, { freq: 130, freqEnd: 80, dur: 0.07, gain: 0.36 });
      break;
    case 'key-typewriter': {
      const p = jitter(0.08);
      noise(ctx, out, at, { type: 'highpass', freq: 2800 * p, dur: 0.03, gain: 0.5 });
      tone(ctx, out, at, { type: 'square', freq: 1700 * p, dur: 0.012, gain: 0.05 });
      tone(ctx, out, at + 0.006, { freq: 95 * p, freqEnd: 60, dur: 0.06, gain: 0.35 });
      break;
    }
    case 'space-typewriter':
      noise(ctx, out, at, { type: 'bandpass', freq: 900, q: 0.8, dur: 0.06, gain: 0.45 });
      tone(ctx, out, at, { freq: 80, freqEnd: 50, dur: 0.09, gain: 0.4 });
      break;

    // ── typing events ──────────────────────────────────────────────────────
    case 'error':
      // soft, short thud-buzz — noticeable without being punishing
      tone(ctx, out, at, { type: 'sawtooth', freq: 120, freqEnd: 70, dur: 0.12, gain: 0.22, lowpass: 520 });
      tone(ctx, out, at, { freq: 70, dur: 0.1, gain: 0.25 });
      break;
    case 'chime':
      tone(ctx, out, at, { freq: E6, dur: 0.45, gain: 0.16, attack: 0.004 });
      tone(ctx, out, at + 0.07, { freq: G6, dur: 0.55, gain: 0.13, attack: 0.004 });
      break;
    case 'sparkle':
      [C6, E6, G6, C7].forEach((f, i) => tone(ctx, out, at + i * 0.055, { type: 'triangle', freq: f, dur: 0.4, gain: 0.14, attack: 0.003 }));
      break;
    case 'carriage-return':
      // ratchet as the carriage slides back, then the margin bell
      for (let i = 0; i < 9; i++) noise(ctx, out, at + i * 0.024, { type: 'bandpass', freq: 2400 + i * 120, q: 3, dur: 0.012, gain: 0.22 });
      noise(ctx, out, at + 0.23, { type: 'lowpass', freq: 600, dur: 0.08, gain: 0.35 });
      tone(ctx, out, at + 0.26, { freq: 2093, dur: 0.9, gain: 0.12, attack: 0.002 });
      tone(ctx, out, at + 0.26, { freq: 2093 * 2.76, dur: 0.4, gain: 0.03, attack: 0.002 });
      break;
    case 'pb':
      [C5, E5, G5, C6, E6, G6].forEach((f, i) => tone(ctx, out, at + i * 0.06, { type: 'triangle', freq: f, dur: 0.35, gain: 0.15 }));
      tone(ctx, out, at + 0.36, { type: 'triangle', freq: C7, dur: 0.9, gain: 0.12 });
      noise(ctx, out, at + 0.36, { type: 'highpass', freq: 6000, dur: 0.6, gain: 0.05, attack: 0.05 });
      break;
    case 'milestone':
      tone(ctx, out, at, { type: 'square', freq: G5, dur: 0.1, gain: 0.07, lowpass: 3000 });
      tone(ctx, out, at + 0.09, { type: 'square', freq: C6, dur: 0.3, gain: 0.08, lowpass: 3000 });
      break;
    case 'wah-wah':
      // playful sad trombone: two descending slides
      tone(ctx, out, at, { type: 'triangle', freq: 233, freqEnd: 207, dur: 0.28, gain: 0.2, lowpass: 1200 });
      tone(ctx, out, at + 0.3, { type: 'triangle', freq: 196, freqEnd: 140, dur: 0.55, gain: 0.2, lowpass: 1000 });
      break;

  }
}
