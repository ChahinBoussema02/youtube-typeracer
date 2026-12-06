# YouTube TypeRacer

A real-time dictation & typing trainer for YouTube videos. Pick any captioned video: it plays a
sentence (or a whole paragraph), pauses right at its end, waits for you to type it, then carries
on from exactly where it stopped.

![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6) ![React](https://img.shields.io/badge/React-19-61dafb) ![Vite](https://img.shields.io/badge/Vite-8-646cff) ![Express](https://img.shields.io/badge/Express-5-000) ![Tests](https://img.shields.io/badge/tests-Vitest-6e9f18) ![License](https://img.shields.io/badge/license-MIT-blue)

### Highlights

- **Sentence-accurate playback**: pauses land within a few tens of milliseconds of the sentence end,
  never on the next sentence's first word, and never rewind what you already heard.
- **Type a sentence, a few, or a paragraph** between pauses.
- **Three ways to practise**: full text, Smart Blanks (cloze) or pure dictation, in any of 38+
  caption languages (accents and dead keys supported).
- **Game feel**: synthesised switch sounds, streaks, a ghost of your best run, speed runs,
  no-backspace mode, precision sprints and a shadowing (speak-along) loop.
- **Insights**: tricky words and slow or mistyped letter pairs, with a one-click slowed-down drill.
- **Share a challenge**: one link carries the video, language, pace, mode and challenges, so a
  friend gets exactly the same run.
- **Stats card**: download (or copy) a crisp PNG of your run in your accent colour.
- **Pick up where you left off** across sittings; **paste your own captions** when YouTube has none.
- Optional **Google sign-in** for personal feeds (For you, Subscriptions, Liked, Trending).

```
client/   React 19 + Vite + TypeScript + Tailwind v4   (UI, typing engine, player sync)
server/   Express 5 + TypeScript + Zod                 (Google OAuth, YouTube Data API, transcripts)
```

## Quick start

Requires Node 20+.

```bash
npm install
cp .env.example .env      # optional — the app runs without it
npm run dev               # API on :4000, app on http://localhost:5173
```

Without Google credentials everything except the personal feeds works: paste any YouTube
link (or pick a sample) on the home page.

## Enabling Google / YouTube sign-in

1. In [Google Cloud Console](https://console.cloud.google.com/) create a project and enable **YouTube Data API v3**.
2. **APIs & Services → OAuth consent screen**: External, add the scope
   `https://www.googleapis.com/auth/youtube.readonly`, and add your Google account as a test user.
3. **Credentials → Create credentials → OAuth client ID → Web application**
   - Authorized JavaScript origin: `http://localhost:5173`
   - Authorized redirect URI: `http://localhost:5173/api/auth/callback`
4. Put the values in `.env`:

```bash
GOOGLE_CLIENT_ID=xxxxxxxx.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-xxxxxxxx
GOOGLE_REDIRECT_URI=http://localhost:5173/api/auth/callback
SESSION_SECRET=<output of: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))">
```

Restart `npm run dev`. A **Sign in with Google** button appears; after consent you get four tabs,
all with **Load more**:

| Tab | Source |
| --- | --- |
| **For you** | Built from your own signals: searches on topics mined from your liked videos (captioned videos only), trending in your favourite categories, and new uploads from your subscriptions — interleaved and de-duplicated, liked videos excluded. |
| **Subscriptions** | A newest-first timeline merged across every channel you follow (up to 150), going back as far as you scroll. |
| **Liked** | Your liked videos. |
| **Trending** | Most popular in `YOUTUBE_REGION_CODE`. |

> The YouTube Data API does not expose YouTube's own Home recommendations, which is why
> **For you** is assembled from your likes and subscriptions instead.
>
> **Quota:** the default Data API quota is 10,000 units/day. A fresh Subscriptions load costs
> roughly one unit per followed channel; For you uses `search.list` (100 units per refill) for
> interest matches. Feed state is kept in server memory for 30 minutes, so "Load more" stays cheap.

## Using it

| Key | Action |
| --- | --- |
| `Enter` | Start |
| `Tab` / `Ctrl+R` | Replay the current sentence |
| `Esc` | Pause / resume (replays if the sentence already finished) |
| `Alt/⌥` + `H` | Reveal the hidden word at the caret (Smart Blanks / dictation) |
| `Enter` (shadow beat) | Skip the shadowing replay and move on |
| `Enter` / `Esc` (sprint over) | Retry or start the next sprint / exit sprint mode |
| `Alt/⌥` + `M` | Mute / unmute sound effects |
| type | Text you type is checked character by character; the sentence must match exactly to advance |

**Pause after** (control bar): *sentence*, *few sentences* (about 35 words) or *paragraph* (about
70 words). Neighbouring sentences are joined, never split, and a silence of 4 s or more always starts a
new passage. The setting is fixed per run (start over to change it), and a resumed video comes back in
the length it was typed in.

**What you see** (control bar): **text** (everything visible), **blanks** (Smart Blanks — a cloze
exercise: some words are hidden and the rest stay as anchors; choose *function words* — articles,
prepositions, pronouns, auxiliaries, with lists for English, Spanish, French, German, Portuguese and
Italian — *content words*, or *every 3rd word*; a sentence always keeps at least one blank and one
anchor), or **dictation** (everything hidden — type what you hear). Hidden words appear as you type
them; *reveal word* (`Alt/⌥+H`) uncovers the one at the caret.

Other toggles in the control bar:
**stop on error** (wrong keys are rejected, no backspacing), **punctuation**, **Aa** (capitals),
**áé** (accents — shown for languages that have them; turn off to type plain letters), and playback speed.

**Sound, challenges & theme** (the sliders icon in the control bar):

- **Switch packs** — *Silent*, *Linear*, *Tactile* (default) and *Typewriter* (with a carriage-return
  bell on each finished sentence). Every sound is synthesised with the Web Audio API — no audio
  files, no network, no decode delay — and scheduled fire-and-forget so a keystroke never waits on it.
  Cues: soft thud on a wrong key, chime on a finished sentence, sparkle on a 100 % accurate one,
  a fanfare-ish arpeggio when you beat your ghost or set a run personal best, a short jingle on
  streak milestones, and a playful "wah-wah" the moment a 2+ sentence streak breaks.
- **While the video speaks** — *Duck* (effects drop to ~18 %), *Mute*, or *Off*, so dictation audio
  stays clear. Master volume slider and mute toggle (also on the speaker icon).
- **Challenges** — *No backspace* (wrong keys are typed and locked in; the sentence ends at full
  length, scored on correct characters), *Speed run* (⚡ flags sentences finished 15 %+ faster than
  your ghost or session average), *Ghost pace* (a faint caret races your previous best for each
  sentence; ▲/▼ shows whether you're ahead), *Shadow after typing* (after a sentence typed with
  95 %+ accuracy, it plays once more so you can speak along; it moves on ~0.7 s after the replay, or
  press Enter), and *Precision sprint* (5 or 10 sentences with an error budget of 0, 1 or 3 wrong
  keys — go over and the sprint ends on the spot with a summary; Enter retries from where it began,
  or starts the next sprint after a clear).
- **Accent** — Amber (default), Mint, Cyan, Rose. Applies app-wide.

**Share challenge.** The *share challenge* link in the header copies a link such as
`/watch/arj7oStGLkU?lang=en&pace=paragraph&mode=blanks&blankStrategy=content&noBackspace=1&…&playbackRate=0.75`.
It carries `t`, `lang`, `pace` (`sentence` · `few` · `paragraph`), `mode` (`text` · `blanks` · `dictation`),
`blankStrategy`, `noBackspace`, `speedRun`, `shadow`, `sprintCount`, `sprintErrors`, `stopOnError`,
`punctuation`, `caseSensitive`, `accents` and `playbackRate`. Opening one layers the preset over your own
settings for that page only: a 🎯 banner shows it, with **keep as my settings** (save it as your
defaults) or **clear** (back to yours). It starts a fresh attempt rather than resuming your saved run.
Every parameter is checked against a fixed set of values (`client/src/lib/challengeLink.ts`). Anything
malformed is ignored, and links are always built from the app's own origin. If the clipboard is
blocked, the link is shown to copy by hand.

**Continue where you left off.** Leave a video halfway and nothing is lost: progress is saved after
every finished or skipped sentence (per video and caption language). The home page lists unfinished
videos with a progress bar; opening one shows **Resume at 43/170** (Enter) or *start over*. The final
report, history and personal best cover the whole video across sittings — speed only counts time spent
typing, so breaks don't hurt your WPM. Up to 20 unfinished videos are kept for 30 days; drills never
touch saved progress, and a `?t=` link or a language switch starts fresh at that point.

**Streaks.** The bottom row tracks error-free sentences in a row and clean words in a row (words
typed without a single wrong key, carried across sentences), with milestone call-outs.

**Results.** On top of WPM / accuracy, the report shows your best streaks, speed runs, a 🏆 badge
for a new personal best on the video, **tricky words** — words you mistyped or paused on
(well above your own key rhythm) — and **key stumbles**: letter pairs (bigrams like *th*, *qu*) that
are consistently slower than your median key-to-key time or that you mistype. **Drill these · 0.8x**
replays just the sentences where those words and pairs actually tripped you up (up to 15), slowed down. **Copy summary / Download .txt** gives a plain-text run card to share.

**Stats card.** *Download card (PNG)* draws a 2400×1260 dark card with your accent colour on a
`<canvas>`, entirely in the browser: no images, no uploads. It shows the video title, language, mode and
pace tags, WPM, accuracy, raw WPM, best streaks, errors, time, personal-best and speed-run badges, and
your top tricky words and key stumbles. *Preview* shows it in the results; *Copy image* puts it on the
clipboard where the browser supports image copying. The layout is pure (`client/src/lib/statsCard.ts`
turns a run into draw operations); `statsCardCanvas.ts` only paints and exports them.

**No captions? Paste your own.** If YouTube's captions are missing or blocked, the workspace offers a
box to paste (or upload) a transcript — `.srt`, `.vtt` or plain text. It goes through the same
normalising and sentence-splitting pipeline (`POST /api/transcript/:videoId/custom`, Zod-validated,
500 KB max). Timed files keep their timings; plain text is spread evenly over the video length, so
pauses are approximate. *paste captions* next to the language menu does the same for any video.
Pasted captions stay in the tab (no resume across sittings).

**Caption languages.** The globe menu next to the title lists every caption track the video
has (no sign-in or API quota needed); human-made captions are preferred over auto-generated
ones, which are marked *auto*. Your choice is remembered and used whenever a video offers it,
and switching language mid-video resumes at the same moment. Accented letters typed with dead
keys (´ + e → é) are handled. Languages typed through an input method (Chinese, Japanese,
Korean, Thai…) and right-to-left scripts (Arabic, Hebrew…) are listed but not typeable yet.
Machine-translated captions are not offered, since they don't match the audio. Settings, look & sound
preferences, recent sessions, unfinished-video progress and ghost personal bests (per video and language, last 40 videos) are kept
in localStorage. `?t=90` on a `/watch/:id` URL starts at that timestamp.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API (tsx watch) + Vite dev server with `/api` proxy |
| `npm test` | Vitest: transcript segmentation & caption parsing, feeds, caption languages, typing math, URL parsing, passages & playback continuation, challenge links, stats card layout, Smart Blanks, sprints, bigrams, streaks, ghosts, progress, sound policy/engine, run summary |
| `npm run typecheck` | `tsc --noEmit` for both packages |
| `npm run build` | Compile server to `server/dist`, bundle client to `client/dist` |
| `npm start` | Production server — serves the API **and** `client/dist` on one origin |

For production set `NODE_ENV=production`, a real `SESSION_SECRET`, `CLIENT_URL` to your public
origin, and `GOOGLE_REDIRECT_URI=https://your.domain/api/auth/callback` (also registered in
Google Cloud). The server listens on `API_PORT`, or `PORT` when the host injects one.

## How it works

- **Auth** (`server/src/routes/auth.ts`): standard authorization-code flow with a CSRF `state`
  cookie. Tokens live in an AES-256-GCM encrypted, httpOnly cookie — never exposed to JS, no
  session store needed. Access tokens refresh automatically (`middleware/requireAuth.ts`).
- **Transcripts** (`server/src/lib/transcript/`): captions come from `youtube-caption-extractor`,
  are normalised to keyboard-typeable ASCII (curly quotes, em-dashes, `[Music]`, `(Laughter)` …),
  spread into per-word timestamps, then grouped into sentences. Unpunctuated auto-captions
  fall back to pause- and length-based chunking. Each sentence ends a quarter-second after its last
  word at most, and never after the next one starts, so the pause lands between sentences. Results
  are cached in memory for 6 h. Pasted `.srt` / `.vtt` / text goes through `parseCaptions.ts` into the
  same pipeline.
- **Player sync** (`client/src/hooks/useVideoSync.ts`): the IFrame API only reports the time
  every ~100–250 ms, so the hook anchors each reading to `performance.now()` and extrapolates
  in a `requestAnimationFrame` loop, pausing the instant the estimate crosses the sentence end
  (measured within ~25 ms). Moving on never seeks backwards: if the video stopped at (or just
  before) the next passage it simply resumes from there, and if you finish typing while it is still
  playing the boundary just extends. It only seeks for replays, going back, big skips and drills
  (`client/src/lib/passages.ts` holds the pure rule and the sentence-to-passage grouping).
- **Typing engine** (`client/src/components/TypingEngine.tsx`): a transparent native input
  captures text (so IME, dead keys, mobile keyboards and Ctrl+Backspace all work) while the
  visible text renders per character with an animated caret. WPM = correct chars / 5 / minutes;
  accuracy counts every inserted keystroke. It also records where each wrong key landed and when
  each character was accepted, which feeds streaks and tricky-word detection (`client/src/lib/words.ts`).
- **Sound** (`client/src/lib/sound/`): `policy.ts` holds the pure decisions (pack → recipe, ducking,
  hotkeys), `synth.ts` the oscillator/filtered-noise recipes, and `engine.ts` a single lazily-created
  `AudioContext` with a duck gain and a master gain. Muted or fully ducked effects aren't synthesised at all.
- **Game state** (`client/src/lib/`: `streaks.ts`, `ghost.ts`, `challenges.ts`, `sprint.ts`,
  `blanks.ts`, `bigrams.ts`, `progress.ts`, `runSummary.ts`): pure, unit-tested functions; the
  practice page just folds each sentence result through them. Server routes validate input with Zod;
  `challengeLink.ts` does the same for URL parameters, and `statsCard.ts` lays out the PNG card.

## Project structure

```
client/src/
  pages/        HomePage (feeds, continue row), PracticePage (the game loop)
  components/   TypingEngine, ControlBar, GamePanel, StatsModal, CaptionPaste, YouTubePlayer…
  hooks/        useVideoSync (player ↔ sentence boundaries), useTranscript, useSoundEngine…
  lib/          pure logic: typing math, passages, blanks, sprint, bigrams, progress, sound/…
server/src/
  routes/       auth, youtube (feeds), transcript (incl. POST /:videoId/custom)
  middleware/   requireAuth (token refresh)
  lib/          transcript/ (fetch, normalise, segment, parse captions), feeds/, youtubeApi,
                googleOAuth, session (encrypted cookie), cache
```

## Limitations

- Videos need captions (manual or auto-generated). Caption scraping depends on YouTube's
  internal endpoints and may need a library update if YouTube changes them.
- Embedding must be allowed by the video owner.
- YouTube only provides per-line caption timing, so sentence ends are estimated from the lines;
  a speaker who runs sentences together can make a pause feel tight.

## License

MIT, see [LICENSE](LICENSE).
