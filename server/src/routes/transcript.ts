import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/httpError.js';
import { customTranscript, getTranscript } from '../lib/transcript/fetchTranscript.js';

export const transcriptRouter = Router();

const Query = z.object({
  lang: z
    .string()
    .regex(/^[a-zA-Z]{2,3}(?:[-_][a-zA-Z0-9]{2,8})*$/)
    .max(20)
    .optional(),
  /** "1" = exactly this language (an explicit user choice), otherwise best match with fallbacks. */
  strict: z.enum(['0', '1']).optional(),
});

transcriptRouter.get('/:videoId', async (req, res) => {
  const parsed = Query.safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, 'Invalid language code', 'invalid_lang');
  const result = await getTranscript(req.params.videoId, { lang: parsed.data.lang, strict: parsed.data.strict === '1' });
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json(result);
});

/** Pasted / uploaded captions (.srt, .vtt or plain text), max ~500 KB. */
export const CustomBody = z.object({
  content: z.string().trim().min(1, 'Paste some captions first').max(500_000, 'That transcript is too long'),
  /** Video length in seconds, used to spread plain-text timings across the video. */
  duration: z.number().positive().max(86_400).optional(),
});

transcriptRouter.post('/:videoId/custom', async (req, res) => {
  const parsed = CustomBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? 'Invalid captions', 'invalid_captions');
  const result = await customTranscript(req.params.videoId, parsed.data.content, { durationSec: parsed.data.duration });
  res.setHeader('Cache-Control', 'no-store');
  res.json(result);
});
