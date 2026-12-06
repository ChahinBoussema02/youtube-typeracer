import { afterEach, describe, expect, it, vi } from 'vitest';
import { CustomBody } from '../../routes/transcript.js';
import { customTranscript } from './fetchTranscript.js';
import { WORDS_PER_SECOND, cuesFromPlainText, detectFormat, parseCaptions, parseTimedCaptions, parseTimestamp } from './parseCaptions.js';

const SRT = `1
00:00:01,000 --> 00:00:03,500
So in college,

2
00:00:03,600 --> 00:00:06,000
I was a <i>government</i> major.

3
00:00:06,000 --> 00:00:06,000
`;

const VTT = `﻿WEBVTT
Kind: captions

NOTE this is ignored

STYLE
::cue { color: yellow }

intro
00:01.000 --> 00:02.500 align:start position:10%
<v Tim>Hello <00:01.500><c>there.</c>

00:00:02.600 --> 00:00:04.000
{\\an8}How are you?
`;

describe('caption file parsing', () => {
  it('detects the format', () => {
    expect(detectFormat(SRT)).toBe('srt');
    expect(detectFormat(VTT)).toBe('vtt');
    expect(detectFormat('Just some words. More words.')).toBe('text');
  });

  it('parses timestamps with or without hours, comma or dot', () => {
    expect(parseTimestamp('01:02:03,456')).toBeCloseTo(3723.456);
    expect(parseTimestamp('02:03.4')).toBeCloseTo(123.4);
    expect(parseTimestamp('nope')).toBeNaN();
  });

  it('reads SRT cues, stripping markup and skipping empty ones', () => {
    expect(parseTimedCaptions(SRT)).toEqual([
      { start: 1, dur: 2.5, text: 'So in college,' },
      { start: 3.6, dur: 2.4, text: 'I was a government major.' },
    ]);
  });

  it('reads WebVTT, ignoring header, NOTE/STYLE blocks, cue ids, settings and inline tags', () => {
    const cues = parseTimedCaptions(VTT);
    expect(cues.map((c) => c.text)).toEqual(['Hello there.', 'How are you?']);
    expect(cues[0]).toMatchObject({ start: 1, dur: 1.5 });
  });

  it('spreads plain text over the video length in proportion to words', () => {
    const cues = cuesFromPlainText('One two three four. Five six\n\nseven eight!', 16);
    expect(cues).toEqual([
      { start: 0, dur: 8, text: 'One two three four.' },
      { start: 8, dur: 4, text: 'Five six' },
      { start: 12, dur: 4, text: 'seven eight!' },
    ]);
  });

  it('estimates a speaking rate when the video length is unknown', () => {
    const cues = cuesFromPlainText('a b c d e');
    const end = cues.at(-1)!.start + cues.at(-1)!.dur;
    expect(end).toBeCloseTo(5 / WORDS_PER_SECOND);
    expect(parseCaptions('a b c').estimated).toBe(true);
    expect(parseCaptions(SRT).estimated).toBe(false);
  });
});

describe('custom transcript pipeline', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('segments pasted captions like YouTube captions, with metadata', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ title: 'T', author_name: 'A', thumbnail_url: 'x' }))));
    const r = await customTranscript('arj7oStGLkU', SRT);
    expect(r).toMatchObject({ videoId: 'arj7oStGLkU', lang: 'und', kind: 'custom', format: 'srt', meta: { title: 'T', author: 'A' }, tracks: [] });
    expect(r.timing).toBeUndefined();
    expect(r.segments.map((s) => s.text)).toEqual(['So in college, I was a government major.']);
  });

  it('flags estimated timing for plain text and rejects untypeable input', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })));
    const r = await customTranscript('arj7oStGLkU', 'Hello there. How are you?', { durationSec: 10 });
    expect(r.timing).toBe('estimated');
    expect(r.meta).toBeNull();
    await expect(customTranscript('arj7oStGLkU', '♪ ♪ ♪')).rejects.toMatchObject({ status: 422, code: 'invalid_captions' });
    await expect(customTranscript('bad id', 'hi')).rejects.toMatchObject({ status: 400 });
  });

  it('validates the request body', () => {
    expect(CustomBody.safeParse({ content: 'hi', duration: 120 }).success).toBe(true);
    expect(CustomBody.safeParse({ content: '   ' }).success).toBe(false);
    expect(CustomBody.safeParse({ content: 'x'.repeat(500_001) }).success).toBe(false);
    expect(CustomBody.safeParse({ content: 'hi', duration: -1 }).success).toBe(false);
    expect(CustomBody.safeParse({}).success).toBe(false);
  });
});
