import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CaptionPaste } from '../components/CaptionPaste';
import { ControlBar, ShortcutHints } from '../components/ControlBar';
import { GamePanel } from '../components/GamePanel';
import { Kbd } from '../components/Kbd';
import { LanguagePicker } from '../components/LanguagePicker';
import { StatsModal } from '../components/StatsModal';
import { StreakCounter } from '../components/StreakCounter';
import { TypingEngine, type KeyFeedback, type TypingEngineHandle, type TypingOutcome } from '../components/TypingEngine';
import { YouTubePlayer } from '../components/YouTubePlayer';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { useSoundEngine } from '../hooks/useSoundEngine';
import { useTranscript } from '../hooks/useTranscript';
import { useVideoSync } from '../hooks/useVideoSync';
import { speedRunBonus } from '../lib/challenges';
import { ghostKey, loadGhosts, lookupGhost, recordRun, recordSentence, saveGhosts, type GhostRecord } from '../lib/ghost';
import { pushHistory } from '../lib/history';
import { DEFAULT_PREFS, PREFS_KEY, sanitizePrefs } from '../lib/prefs';
import { formatDuration, formatRelative } from '../lib/format';
import { buildProgress, clearProgress, getProgress, restoreResults, resumeIndex, saveProgress, type SavedProgress } from '../lib/progress';
import { formatRunSummary, summaryFilename, type RunSummaryInput } from '../lib/runSummary';
import { buildCardData, cardFilename } from '../lib/statsCard';
import { summarize } from '../lib/stats';
import { BREAK_THRESHOLD, EMPTY_STREAK, applySentence, applySkip, type Milestone, type StreakState } from '../lib/streaks';
import { applyAccent } from '../lib/theme';
import { hasLatinAccents, prepareTarget } from '../lib/typing';
import { analyzeBigrams, bigramDrillSentences, stumbleChips } from '../lib/bigrams';
import { blankMask } from '../lib/blanks';
import { groupPassages } from '../lib/passages';
import { challengeLabels, challengeUrl, parseChallenge, parseStartSeconds, pickChallenge, withoutChallenge, type ChallengeSettings } from '../lib/challengeLink';
import { sprintError, sprintSentence, sprintSummary, startSprint, type SprintState } from '../lib/sprint';
import { cleanWordFlags, collectTrickyWords, drillSentences } from '../lib/words';
import type { AppPrefs, CaptionTrack, PracticeSettings, Segment, SegmentResult, TranscriptResponse } from '../types';

const DEFAULT_SETTINGS: PracticeSettings = {
  mode: 'visible',
  punctuation: true,
  capitals: true,
  accents: true,
  captionLang: '',
  stopOnError: true,
  playbackRate: 1,
  noBackspace: false,
  speedRun: true,
  ghost: true,
  blankStrategy: 'function',
  shadow: false,
  sprintLength: 0,
  sprintBudget: 1,
  passage: 'sentence',
};
const ADVANCE_DELAY_MS = 300;
/** Pause after the shadowing replay ends before moving on (time to finish speaking). */
const SHADOW_TAIL_MS = 700;
/** Missed-word drills replay at (at most) this speed. */
const DRILL_RATE = 0.8;
/** At most this many sentences in a drill. */
const MAX_DRILL = 15;

type Status = 'ready' | 'running' | 'finished';

interface Completion {
  n: number;
  wpm: number;
  ghostDelta: number | null;
  speedRun: number;
  milestone: Milestone | null;
}

export function PracticePage() {
  const { videoId = '' } = useParams();
  const [search, setSearch] = useSearchParams();
  const navigate = useNavigate();
  const startAt = parseStartSeconds(search.get('t'));
  const [storedSettings, updateStored] = useLocalStorage<PracticeSettings>('ytr:settings', DEFAULT_SETTINGS);

  // ── challenge preset from a shared link ─────────────────────────────────
  // Layered on top of your saved settings for this page only; your defaults change only if you
  // choose "keep as my settings". Read synchronously so the first render already uses it.
  const urlChallenge = useMemo(() => parseChallenge(videoId, search), [videoId, search]);
  const urlChallengeKey = urlChallenge ? JSON.stringify(urlChallenge.settings) : '';
  const [overrides, setOverrides] = useState<Partial<ChallengeSettings> | null>(() => urlChallenge?.settings ?? null);
  /** A shared challenge is in force (the banner shows). */
  const [challengeOn, setChallengeOn] = useState(() => Boolean(urlChallenge));
  const challengeKeyRef = useRef(urlChallengeKey);
  useEffect(() => {
    if (challengeKeyRef.current === urlChallengeKey) return;
    challengeKeyRef.current = urlChallengeKey;
    if (!urlChallenge) return; // the params were cleared — the clear handler already reset state
    setOverrides(urlChallenge.settings);
    setChallengeOn(true);
  }, [urlChallengeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;
  const settings = useMemo<PracticeSettings>(() => (overrides ? { ...storedSettings, ...overrides } : storedSettings), [storedSettings, overrides]);
  /** Changes to a setting the challenge controls stay in the challenge; the rest are saved as usual. */
  const updateSettings = useCallback(
    (patch: Partial<PracticeSettings>) => {
      const o = overridesRef.current;
      if (!o) return updateStored(patch);
      const own: Partial<PracticeSettings> = {};
      const ch: Partial<ChallengeSettings> = {};
      for (const [k, v] of Object.entries(patch)) {
        if (k in o) (ch as Record<string, unknown>)[k] = v;
        else (own as Record<string, unknown>)[k] = v;
      }
      if (Object.keys(ch).length) setOverrides((prev) => (prev ? { ...prev, ...ch } : prev));
      if (Object.keys(own).length) updateStored(own);
    },
    [updateStored],
  );
  const [storedPrefs, updatePrefs] = useLocalStorage<AppPrefs>(PREFS_KEY, DEFAULT_PREFS);
  const prefs = useMemo(() => sanitizePrefs(storedPrefs), [storedPrefs]);
  useEffect(() => applyAccent(prefs.accent), [prefs.accent]);
  const [panelOpen, setPanelOpen] = useState(false);

  // ?lang= is an explicit choice (must be exactly that language); otherwise ask for the
  // remembered preference and let the server fall back to the best available track.
  const urlLang = search.get('lang') ?? undefined;
  const fetched = useTranscript(videoId, urlLang ?? (settings.captionLang || undefined), Boolean(urlLang));
  /** Captions the user pasted / uploaded — they take over from YouTube's until dismissed. */
  const [custom, setCustom] = useState<TranscriptResponse | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  useEffect(() => {
    setCustom(null);
    setPasteOpen(false);
  }, [videoId]);
  const data = custom ?? fetched.data;
  const error = custom ? null : fetched.error;
  const loading = custom ? false : fetched.loading;
  const isCustom = data?.kind === 'custom';

  // Keep the language list around while a different language is loading (or failed to load).
  const [tracks, setTracks] = useState<CaptionTrack[]>([]);
  useEffect(() => setTracks([]), [videoId]);
  useEffect(() => {
    if (data) setTracks(data.tracks);
  }, [data]);

  const passage = settings.passage ?? 'sentence';
  const segments = useMemo<Segment[]>(
    () =>
      groupPassages(
        (data?.segments ?? [])
          .map((s) => ({
            ...s,
            text: prepareTarget(s.text, { ...settings, lang: data?.lang }),
          }))
          .filter((s) => s.text.length > 0),
        passage,
      ),
    [data, settings.punctuation, settings.capitals, settings.accents, passage],
  );
  const accentsAvailable = useMemo(() => Boolean(data?.segments.some((s) => hasLatinAccents(s.text))), [data]);

  const [player, setPlayer] = useState<YT.Player | null>(null);
  const [playerError, setPlayerError] = useState<string | null>(null);
  /** Sentence indices of a missed-words drill (null = the whole video). */
  const [drill, setDrill] = useState<number[] | null>(null);
  const sync = useVideoSync(player, segments, drill ? Math.min(settings.playbackRate, DRILL_RATE) : settings.playbackRate);

  const [activeIndex, setActiveIndex] = useState(0);
  const [results, setResults] = useState<Record<number, SegmentResult>>({});
  const [status, setStatus] = useState<Status>('ready');
  /** Saved progress this session was restored from (drives the "Resume" start screen). */
  const [resumed, setResumed] = useState<SavedProgress | null>(null);

  // ── sound ────────────────────────────────────────────────────────────────
  const videoPlaying = status === 'running' && (sync.phase === 'playing' || sync.phase === 'buffering');
  const sound = useSoundEngine({ pack: prefs.soundPack, volume: prefs.volume, muted: prefs.muted, duck: prefs.duck }, videoPlaying);

  // ── streaks, ghost, per-sentence feedback ────────────────────────────────
  const [streak, setStreak] = useState<StreakState>(EMPTY_STREAK);
  const streakRef = useRef<StreakState>(EMPTY_STREAK);
  const setStreakBoth = useCallback((s: StreakState) => {
    streakRef.current = s;
    setStreak(s);
  }, []);
  const [streakBroken, setStreakBroken] = useState(false);
  const sentenceErrRef = useRef(false);
  const [completion, setCompletion] = useState<Completion | null>(null);
  /** Ghost snapshot taken when the session starts, so you race your *previous* runs. */
  const [ghostRecord, setGhostRecord] = useState<GhostRecord | undefined>(undefined);
  const [personalBest, setPersonalBest] = useState<{ isPb: boolean; previousBest: number } | null>(null);
  const gKey = ghostKey(videoId, data?.lang);
  const snapshotGhost = useCallback(() => setGhostRecord(loadGhosts()[gKey]), [gKey]);

  // ── precision sprint & shadowing ─────────────────────────────────────────
  const [sprint, setSprintState] = useState<SprintState | null>(null);
  const sprintRef = useRef<SprintState | null>(null);
  const setSprint = useCallback((s: SprintState | null) => {
    sprintRef.current = s;
    setSprintState(s);
  }, []);
  const sprintOver = Boolean(sprint && sprint.status !== 'running');
  const [shadowing, setShadowing] = useState(false);
  /** What to do once the shadow replay is over, and whether the replay has started playing yet. */
  const shadowRef = useRef<{ proceed: () => void; started: boolean } | null>(null);
  const syncRef = useRef(sync);
  syncRef.current = sync;

  const resetGame = useCallback(() => {
    setSprint(null);
    shadowRef.current = null;
    setShadowing(false);
    setStreakBoth(EMPTY_STREAK);
    setStreakBroken(false);
    setCompletion(null);
    setPersonalBest(null);
    snapshotGhost();
  }, [setStreakBoth, snapshotGhost, setSprint]);
  const [showModal, setShowModal] = useState(false);
  const [runId, setRunId] = useState(0);
  const [justCompleted, setJustCompleted] = useState(false);
  const typingRef = useRef<TypingEngineHandle>(null);
  const advanceTimer = useRef<number | undefined>(undefined);

  const title = data?.meta?.title || 'YouTube video';
  const active = segments[activeIndex];
  const ready = Boolean(player && segments.length);

  // Where in the video we are, so switching language resumes at the same moment (seeded by ?t=).
  const anchorRef = useRef(startAt);
  const challengeOnRef = useRef(challengeOn);
  challengeOnRef.current = challengeOn;
  /** The transcript the current session was started from. */
  const sessionDataRef = useRef<typeof data>(null);
  useEffect(() => {
    // Only record progress made in the current session's transcript — not a stale index
    // applied to a transcript that has just arrived in another language.
    if (active && status !== 'ready' && data && data === sessionDataRef.current) anchorRef.current = active.start;
    if (active && passageRef.current === passage) passageAnchorRef.current = active.start;
  }); // every render: cheap, and always current
  const passageRef = useRef(passage);
  /** Video time of the active passage, as of the last render before the passage length changed. */
  const passageAnchorRef = useRef(0);

  // A new transcript (first load or a language switch) starts a fresh session at the anchor time —
  // or, on first load, picks up an unfinished run of this video where it was left.
  useEffect(() => {
    if (!data) return;
    const prev = sessionDataRef.current;
    const isLanguageSwitch = prev !== null && prev !== data && prev.videoId === data.videoId;
    sessionDataRef.current = data;
    window.clearTimeout(advanceTimer.current);
    sync.stop();
    setDrill(null);
    resetGame();
    setResults({});
    setStatus('ready');
    setShowModal(false);
    setJustCompleted(false);
    setRunId((n) => n + 1);
    // An explicit ?t= link or a language switch means "start here", not "resume".
    // A shared challenge link is a fresh attempt, like a ?t= link — it doesn't resume your own run.
    const saved = !isLanguageSwitch && startAt === 0 && !challengeOnRef.current && data.kind !== 'custom' ? getProgress(data.videoId, data.lang) : null;
    setResumed(saved);
    if (saved) {
      setStreakBoth(saved.streak);
      if ((saved.passage ?? 'sentence') !== passage) {
        // This video was being typed in another passage length: switch to it so the saved
        // results line up (the passage effect below restores them once the passages regroup).
        updateSettings({ passage: saved.passage ?? 'sentence' });
        return;
      }
      setResults(restoreResults(saved, segments));
      setActiveIndex(resumeIndex(segments, saved.resumeAt));
      return;
    }
    const idx = segments.findIndex((s) => s.start + s.duration > anchorRef.current);
    setActiveIndex(Math.max(0, idx));
  }, [data]); // only when a transcript arrives — sync/segments are read at that moment

  // Each new sentence starts with a clean slate for the live streak-break cue.
  useEffect(() => {
    sentenceErrRef.current = false;
    setStreakBroken(false);
  }, [activeIndex, runId]);

  // Difficulty toggles can drop empty sentences; keep the index in range.
  useEffect(() => {
    if (!segments.length) return; // transcript still loading — keep the position
    setActiveIndex((i) => Math.min(i, segments.length - 1));
  }, [segments.length]);

  // Passage length changed (only possible before any typing, or when resuming a video typed in
  // another length): regroup and stay at the same spot in the video.
  useEffect(() => {
    if (passageRef.current === passage) return;
    passageRef.current = passage;
    if (!segments.length) return;
    if (resumed) {
      setResults(restoreResults(resumed, segments));
      setActiveIndex(resumeIndex(segments, resumed.resumeAt));
      return;
    }
    const at = passageAnchorRef.current;
    setActiveIndex(Math.max(0, segments.findIndex((s) => s.start + s.duration > at)));
  }, [segments]); // eslint-disable-line react-hooks/exhaustive-deps

  const changeLanguage = useCallback(
    (lang: string) => {
      updateSettings({ captionLang: lang });
      setSearch(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('lang', lang);
          next.delete('t');
          return next;
        },
        { replace: true },
      );
    },
    [updateSettings, setSearch],
  );

  useEffect(() => () => window.clearTimeout(advanceTimer.current), []);

  useEffect(() => {
    document.title = data?.meta?.title ? `${data.meta.title} · TypeRacer` : 'YouTube TypeRacer';
    return () => {
      document.title = 'YouTube TypeRacer';
    };
  }, [data]);

  const start = useCallback(() => {
    if (!ready) return;
    setStatus('running');
    sync.playSegment(activeIndex);
    requestAnimationFrame(() => typingRef.current?.focus());
  }, [ready, sync, activeIndex]);

  /** Next / previous sentence in play order (the drill list, or the whole video); -1 at the ends. */
  const nextOf = useCallback(
    (i: number) => (drill ? (drill.find((d) => d > i) ?? -1) : i + 1 < segments.length ? i + 1 : -1),
    [drill, segments.length],
  );
  const prevOf = useCallback((i: number) => (drill ? ([...drill].reverse().find((d) => d < i) ?? -1) : i - 1), [drill]);

  const goTo = useCallback(
    (i: number, opts: { markSkipped?: boolean } = {}) => {
      if (i < 0 || i >= segments.length) return;
      window.clearTimeout(advanceTimer.current);
      setJustCompleted(false);
      if (opts.markSkipped && active && !results[activeIndex]) {
        setResults((r) => ({ ...r, [activeIndex]: skippedResult(active, activeIndex) }));
        setStreakBoth(applySkip(streakRef.current));
      }
      setActiveIndex(i);
      setStatus('running');
      // Skipping ahead carries on from where the video is; going back (or far) seeks.
      if (i > activeIndex) sync.advanceTo(i);
      else sync.playSegment(i);
      requestAnimationFrame(() => typingRef.current?.focus());
    },
    [segments.length, active, activeIndex, results, sync, setStreakBoth],
  );

  const finish = useCallback(
    (all: Record<number, SegmentResult>) => {
      sync.stop();
      setStatus('finished');
      setShowModal(true);
      const s = summarize(Object.values(all));
      if (drill) return; // drills don't count towards history or personal bests
      if (data) clearProgress(videoId, data.lang); // finished — nothing left to resume
      if (s.completed >= 3) {
        const run = recordRun(loadGhosts(), gKey, s.wpm);
        saveGhosts(run.store);
        setPersonalBest({ isPb: run.isPb, previousBest: run.previousBest });
        if (run.isPb) window.setTimeout(() => sound.cue('pb'), 250);
      }
      if (s.completed > 0) {
        pushHistory({
          videoId,
          title,
          lang: isCustom ? undefined : data?.lang,
          author: data?.meta?.author ?? '',
          wpm: Math.round(s.wpm),
          accuracy: Math.round(s.accuracy),
          sentences: s.completed,
          at: new Date().toISOString(),
        });
      }
    },
    [sync, videoId, title, data, drill, gKey, sound],
  );

  /** Per keystroke: switch sound, and the instant a streak is lost, a playful cue. Must stay cheap. */
  const handleKeystroke = useCallback(
    (f: KeyFeedback) => {
      sound.cue(f);
      const sp = sprintRef.current;
      if (f === 'error' && sp?.status === 'running') {
        const next = sprintError(sp);
        setSprint(next);
        if (next.status === 'failed') {
          // Sudden death: stop right here.
          window.clearTimeout(advanceTimer.current);
          syncRef.current.pause();
          window.setTimeout(() => sound.cue('streakBreak'), 140);
          sentenceErrRef.current = true;
          return;
        }
      }
      if (f === 'error' && !sentenceErrRef.current) {
        sentenceErrRef.current = true;
        if (streakRef.current.sentences >= BREAK_THRESHOLD) {
          setStreakBroken(true);
          window.setTimeout(() => sound.cue('streakBreak'), 140);
        }
      }
    },
    [sound, setSprint],
  );

  const handleComplete = useCallback(
    (outcome: TypingOutcome) => {
      if (!active) return;
      const ghost = settings.ghost ? lookupGhost(ghostRecord, active.text) : null;
      const prior = Object.values(results).filter((r) => !r.skipped);
      const baseline = ghost?.wpm ?? (prior.length >= 2 ? summarize(prior).wpm : null);
      const bonus = settings.speedRun ? speedRunBonus({ wpm: outcome.wpm, accuracy: outcome.accuracy, text: active.text }, baseline) : 0;
      const result: SegmentResult = {
        ...outcome,
        index: activeIndex,
        text: active.text,
        skipped: false,
        speedRun: bonus || undefined,
        ghostWpm: ghost?.wpm,
      };
      const nextResults = { ...results, [activeIndex]: result };
      setResults(nextResults);
      setJustCompleted(true);

      const upd = applySentence(streakRef.current, {
        errorFree: outcome.errors === 0,
        wordFlags: cleanWordFlags(active.text, outcome.errorPositions ?? []),
      });
      setStreakBoth(upd.state);
      saveGhosts(recordSentence(loadGhosts(), gKey, active.text, outcome));
      const ghostDelta = ghost ? outcome.wpm - ghost.wpm : null;
      sound.cue(ghostDelta !== null && ghostDelta > 0 ? 'pb' : upd.milestone ? 'milestone' : outcome.errors === 0 ? 'perfect' : 'complete');
      setCompletion((c) => ({ n: (c?.n ?? 0) + 1, wpm: outcome.wpm, ghostDelta, speedRun: bonus, milestone: upd.milestone }));

      // A sprint that just went over budget has already stopped everything.
      const sp = sprintRef.current;
      if (sp?.status === 'failed') return;
      let sprintWon = false;
      if (sp?.status === 'running') {
        const updated = sprintSentence(sp, { wpm: outcome.wpm, timeMs: outcome.timeMs });
        setSprint(updated);
        sprintWon = updated.status === 'won';
      }

      const next = nextOf(activeIndex);
      const isLast = next < 0;
      const shadowNow = settings.shadow && outcome.accuracy >= 95;
      // Fast typist: if the video is still rolling, let it flow straight into the next sentence.
      if (!isLast && !shadowNow && !sprintWon && sync.phase === 'playing') sync.advanceTo(next);

      const proceed = () => {
        setJustCompleted(false);
        if (isLast) {
          finish(nextResults);
          return;
        }
        setActiveIndex(next);
        // A cleared sprint waits on its summary instead of rolling on.
        if (!sprintWon) sync.advanceTo(next);
      };

      window.clearTimeout(advanceTimer.current);
      advanceTimer.current = window.setTimeout(() => {
        if (shadowNow) {
          // Shadowing beat: hear the sentence once more and speak along, then move on.
          shadowRef.current = { proceed, started: false };
          setJustCompleted(false);
          setShadowing(true);
          sync.playSegment(activeIndex);
          return;
        }
        proceed();
      }, ADVANCE_DELAY_MS);
    },
    [active, activeIndex, results, sync, finish, ghostRecord, settings.ghost, settings.speedRun, settings.shadow, setStreakBoth, setSprint, gKey, sound, nextOf],
  );

  const restart = useCallback(() => {
    window.clearTimeout(advanceTimer.current);
    setDrill(null);
    resetGame();
    setResults({});
    setActiveIndex(0);
    setRunId((n) => n + 1);
    setShowModal(false);
    setJustCompleted(false);
    setStatus('running');
    sync.playSegment(0);
    requestAnimationFrame(() => typingRef.current?.focus());
  }, [sync, resetGame]);

  /** Re-run just the given sentences, slowed down. */
  const startDrill = useCallback(
    (indices: number[]) => {
      const first = indices[0];
      if (first === undefined) return;
      window.clearTimeout(advanceTimer.current);
      setDrill(indices);
      resetGame();
      setResults({});
      setActiveIndex(first);
      setRunId((n) => n + 1);
      setShowModal(false);
      setJustCompleted(false);
      setStatus('running');
      sync.playSegment(first);
      requestAnimationFrame(() => typingRef.current?.focus());
    },
    [sync, resetGame],
  );

  // ── shadowing: wait for the replay to play through, then continue ───────────
  const endShadow = useCallback(() => {
    const sh = shadowRef.current;
    shadowRef.current = null;
    setShadowing(false);
    sh?.proceed();
  }, []);
  useEffect(() => {
    const sh = shadowRef.current;
    if (!shadowing || !sh) return;
    if (sync.phase === 'playing') sh.started = true;
    if (sh.started && sync.phase === 'waiting') {
      const id = window.setTimeout(endShadow, SHADOW_TAIL_MS);
      return () => window.clearTimeout(id);
    }
  }, [shadowing, sync.phase, endShadow]);

  // ── precision sprint lifecycle ───────────────────────────────────────────
  const sprintOn = settings.sprintLength > 0 && !drill;
  useEffect(() => {
    const sp = sprintRef.current;
    if (!sprintOn) {
      if (sp) setSprint(null);
      return;
    }
    if (status !== 'running') return;
    // (Re)start when none is active, or when the length / budget was changed mid-sprint.
    if (!sp || (sp.status === 'running' && (sp.length !== settings.sprintLength || sp.budget !== settings.sprintBudget))) {
      setSprint(startSprint(settings.sprintLength, settings.sprintBudget, activeIndex));
    }
  }, [sprintOn, status, settings.sprintLength, settings.sprintBudget]); // activeIndex read at that moment

  const focusSoon = () => requestAnimationFrame(() => typingRef.current?.focus());

  /** Failed: go back to where the sprint began. Cleared: start the next one from here. */
  const continueSprint = useCallback(() => {
    const sp = sprintRef.current;
    if (!sp || sp.status === 'running') return;
    window.clearTimeout(advanceTimer.current);
    const from = sp.status === 'failed' ? sp.startIndex : activeIndex;
    setSprint(startSprint(settings.sprintLength || sp.length, settings.sprintBudget, from));
    setActiveIndex(from);
    setRunId((n) => n + 1);
    setJustCompleted(false);
    sync.playSegment(from);
    focusSoon();
  }, [activeIndex, settings.sprintLength, settings.sprintBudget, sync, setSprint]);

  const exitSprint = useCallback(() => {
    window.clearTimeout(advanceTimer.current);
    setSprint(null);
    updateSettings({ sprintLength: 0 });
    setRunId((n) => n + 1);
    setJustCompleted(false);
    sync.playSegment(activeIndex);
    focusSoon();
  }, [activeIndex, sync, setSprint, updateSettings]);

  /** Throw away saved progress and type the video from the top. */
  const startOver = useCallback(() => {
    if (data) clearProgress(videoId, data.lang);
    setResumed(null);
    restart();
  }, [data, videoId, restart]);

  // ── challenge banner & share ────────────────────────────────────────────
  const dropChallengeParams = useCallback(() => {
    challengeKeyRef.current = '';
    setSearch((prev) => withoutChallenge(prev), { replace: true });
  }, [setSearch]);

  /** Back to your own settings. Mid-run the pace stays (regrouping would scramble the sentences). */
  const clearChallenge = useCallback(() => {
    const o = overridesRef.current;
    const typed = Object.keys(results).length > 0;
    setOverrides(typed && o?.passage && o.passage !== (storedSettings.passage ?? 'sentence') ? { passage: o.passage } : null);
    setChallengeOn(false);
    dropChallengeParams();
  }, [results, storedSettings.passage, dropChallengeParams]);

  /** Adopt the challenge as your saved defaults. */
  const keepChallenge = useCallback(() => {
    const o = overridesRef.current;
    if (o) updateStored(o);
    setOverrides(null);
    setChallengeOn(false);
    dropChallengeParams();
  }, [updateStored, dropChallengeParams]);

  const [share, setShare] = useState<{ state: 'idle' | 'copied' | 'manual'; url: string }>({ state: 'idle', url: '' });
  const shareTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(shareTimer.current), []);
  const shareChallenge = useCallback(async () => {
    const url = challengeUrl(window.location.origin, {
      videoId,
      start: startAt || undefined,
      lang: data && data.kind !== 'custom' ? data.lang : urlLang,
      settings: pickChallenge(settings),
    });
    if (!url) return;
    window.clearTimeout(shareTimer.current);
    try {
      await navigator.clipboard.writeText(url);
      setShare({ state: 'copied', url });
      shareTimer.current = window.setTimeout(() => setShare((s) => (s.state === 'copied' ? { state: 'idle', url: '' } : s)), 2200);
    } catch {
      // Clipboard blocked (permissions, insecure origin): show the link to copy by hand.
      setShare({ state: 'manual', url });
    }
  }, [videoId, startAt, data, urlLang, settings]);

  // Save progress after every finished or skipped sentence, so leaving at any point loses at most
  // the sentence in progress. Drills never touch it.
  useEffect(() => {
    // Pasted captions live only in this tab, so there is nothing to resume them against later.
    if (!data || data.kind === 'custom' || drill || status !== 'running' || data !== sessionDataRef.current) return;
    if (!Object.keys(results).length || !segments.length) return;
    saveProgress(
      buildProgress({
        videoId,
        lang: data.lang,
        title,
        author: data.meta?.author ?? '',
        segments,
        results,
        nextIndex: results[activeIndex] ? nextOf(activeIndex) : activeIndex,
        streak,
        passage,
      }),
    );
  }, [results, activeIndex, streak, status, drill, data]); // segments/nextOf/title are read at that moment

  const exitDrill = useCallback(() => {
    window.clearTimeout(advanceTimer.current);
    sync.stop();
    setDrill(null);
    resetGame();
    setResults({});
    setActiveIndex(0);
    setRunId((n) => n + 1);
    setShowModal(false);
    setJustCompleted(false);
    setStatus('ready');
  }, [sync, resetGame]);

  // Global keyboard routing (capture phase so it wins over the hidden input).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyH') {
        e.preventDefault();
        typingRef.current?.reveal();
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyM') {
        e.preventDefault();
        updatePrefs({ muted: !prefs.muted });
        return;
      }
      if (showModal) return;
      if (status === 'ready') {
        if (e.key === 'Enter' && ready) {
          e.preventDefault();
          start();
        }
        return;
      }
      if (status !== 'running') return;

      if (sprintOver) {
        if (e.key === 'Enter') {
          e.preventDefault();
          continueSprint();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          exitSprint();
        }
        return;
      }
      if (shadowing && e.key === 'Enter') {
        e.preventDefault();
        endShadow();
        return;
      }

      const isReplay = (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) || (e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'r');
      if (isReplay) {
        e.preventDefault();
        sync.replay();
        typingRef.current?.focus();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        sync.togglePlay();
        return;
      }
      // Typing while focus is elsewhere: grab focus so this very keystroke lands in the input.
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !typingRef.current?.isFocused()) {
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
        typingRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [status, ready, showModal, start, sync, updatePrefs, prefs.muted, sprintOver, continueSprint, exitSprint, shadowing, endShadow]);

  const resultList = useMemo(() => Object.values(results).sort((a, b) => a.index - b.index), [results]);
  const session = useMemo(() => summarize(resultList), [resultList]);
  const trickyWords = useMemo(() => collectTrickyWords(resultList), [resultList]);
  const bigrams = useMemo(() => analyzeBigrams(resultList), [resultList]);
  /** Sentences worth drilling: tricky words first, then key stumbles; capped so a drill stays short. */
  const drillList = useMemo(() => {
    const words = drillSentences(trickyWords);
    const extra = bigramDrillSentences(bigrams).filter((i) => !words.includes(i));
    return [...words, ...extra].slice(0, MAX_DRILL).sort((a, b) => a - b);
  }, [trickyWords, bigrams]);
  const activeGhost = settings.ghost && active ? lookupGhost(ghostRecord, active.text) : null;
  const activeMask = useMemo(
    () => (settings.mode === 'blanks' && active ? blankMask(active.text, settings.blankStrategy, { lang: data?.lang }) : undefined),
    [settings.mode, settings.blankStrategy, active?.text, data?.lang],
  );
  const position = drill ? Math.max(0, drill.indexOf(activeIndex)) : activeIndex;
  const total = drill ? drill.length : segments.length;

  const runInput = useMemo<RunSummaryInput | null>(() => {
    if (!showModal) return null;
    const typed = resultList.filter((r) => !r.skipped);
    const best = typed.reduce<SegmentResult | null>((a, r) => (!a || r.wpm > a.wpm ? r : a), null);
    return {
      title,
      author: data?.meta?.author,
      videoId,
      lang: data?.lang,
      summary: session,
      bestSentence: best ? { text: best.text, wpm: best.wpm } : null,
      bestStreak: streak.bestSentences,
      bestWordStreak: streak.bestWords,
      speedRuns: typed.filter((r) => r.speedRun).length,
      personalBest: Boolean(personalBest?.isPb),
      trickyWords: trickyWords.slice(0, 8).map((w) => w.word),
      stumbles: stumbleChips(bigrams, 5).map((c) => c.bigram),
      drill: Boolean(drill),
      date: new Date(),
    };
  }, [showModal, resultList, title, data, videoId, session, streak, personalBest, trickyWords, bigrams, drill]);
  const summaryText = useMemo(() => (runInput ? formatRunSummary(runInput) : ''), [runInput]);
  const card = useMemo(
    () =>
      runInput
        ? buildCardData({
            ...runInput,
            lang: isCustom ? undefined : runInput.lang,
            tags: challengeLabels(pickChallenge(settings)),
            trickyWords: runInput.trickyWords,
            stumbles: runInput.stumbles ?? [],
          })
        : null,
    [runInput, isCustom, settings],
  );

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
      <div className="mb-4 flex items-center gap-3">
        <Link to="/" className="shrink-0 text-sm text-sub hover:text-text" aria-label="Back to library">
          ← library
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-sm text-sub-alt" title={title}>
          {loading && !data ? 'Loading transcript…' : title}
          {data?.meta?.author && <span className="text-sub"> · {data.meta.author}</span>}
        </h1>
        <button
          type="button"
          onClick={() => void shareChallenge()}
          className={`shrink-0 text-xs transition-colors ${share.state === 'copied' ? 'text-correct' : 'text-sub hover:text-text'}`}
          title="Copy a link to this video with your current mode, pace and challenges"
          aria-label={share.state === 'copied' ? 'Challenge link copied' : 'Share challenge link'}
          aria-live="polite"
        >
          {share.state === 'copied' ? '✓ copied' : 'share'}
          <span className="hidden sm:inline">{share.state === 'copied' ? '' : ' challenge'}</span>
        </button>
        {isCustom ? (
          <span className="flex shrink-0 items-center gap-2 text-xs">
            <span className="rounded-md bg-surface-2 px-2 py-1 text-sub-alt" title={data?.timing === 'estimated' ? 'Plain text — pauses are estimated' : undefined}>
              your captions
              {data?.timing === 'estimated' && <span className="hidden sm:inline"> · timing estimated</span>}
            </span>
            {fetched.data && (
              <button type="button" onClick={() => setCustom(null)} className="text-sub hover:text-text">
                use YouTube's
              </button>
            )}
          </span>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setPasteOpen((o) => !o)}
              aria-expanded={pasteOpen}
              className="hidden shrink-0 text-xs text-sub hover:text-text sm:inline"
              title="Use your own .srt / .vtt / text captions"
            >
              paste captions
            </button>
            <LanguagePicker tracks={tracks} value={urlLang ?? data?.lang ?? ''} onChange={changeLanguage} disabled={loading} />
          </>
        )}
      </div>

      {/* Top: player. Width is capped by viewport height so the typing box stays on screen. */}
      <div className="mx-auto w-full" style={{ maxWidth: 'min(100%, max(22rem, calc((100svh - 24rem) * 16 / 9)))' }}>
        <YouTubePlayer videoId={videoId} onReady={setPlayer} onStateChange={sync.handleStateChange} onError={setPlayerError} />
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface" aria-hidden>
          <div
            className={`h-full rounded-full ${sync.phase === 'waiting' ? 'bg-correct/70' : 'bg-accent'}`}
            style={{ width: `${(status === 'ready' ? 0 : sync.progress) * 100}%` }}
          />
        </div>
      </div>

      {share.state === 'manual' && (
        <div className="mb-4 flex animate-fade-in flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-3 text-xs" role="dialog" aria-label="Copy challenge link">
          <span className="text-sub-alt">Couldn't reach the clipboard — copy the link:</span>
          <input
            readOnly
            value={share.url}
            onFocus={(e) => e.currentTarget.select()}
            autoFocus
            className="min-w-0 flex-1 rounded-md border border-line bg-bg/60 px-2 py-1 font-mono text-text focus:border-[color:var(--color-accent)] focus:outline-none"
            aria-label="Challenge link"
          />
          <button type="button" onClick={() => setShare({ state: 'idle', url: '' })} className="text-sub hover:text-text">
            close
          </button>
        </div>
      )}

      {/* Bottom: typing workspace */}
      <section className="mt-5 rounded-2xl border border-line bg-surface/60 p-5 sm:p-7">
        {challengeOn && overrides && (
          <div
            role="status"
            className="mb-4 flex animate-fade-in flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-[color:var(--color-accent)]/40 bg-accent/5 px-3 py-2 font-mono text-xs"
          >
            <span className="text-accent">🎯 challenge preset</span>
            <span className="min-w-0 text-sub-alt">{challengeLabels(overrides).join(' · ')}</span>
            <span className="ml-auto flex gap-3">
              <button type="button" onClick={keepChallenge} className="text-sub hover:text-text" title="Save these as your own default settings">
                keep as my settings
              </button>
              <button type="button" onClick={clearChallenge} className="text-sub hover:text-text" title="Go back to your own settings">
                clear
              </button>
            </span>
          </div>
        )}
        {error || (pasteOpen && !isCustom) ? (
          <div className="py-4">
            <CaptionPaste
              videoId={videoId}
              reason={error ? `${error.message} You can still practise with your own captions:` : undefined}
              getDuration={() => {
                const d = player?.getDuration?.();
                return d && d > 0 ? d : undefined;
              }}
              onLoaded={(t) => {
                setCustom(t);
                setPasteOpen(false);
              }}
              onCancel={error ? undefined : () => setPasteOpen(false)}
            />
            {error && (
              <p className="mt-6 text-center">
                <button type="button" onClick={() => navigate('/')} className="text-sm text-accent hover:underline">
                  or choose another video
                </button>
              </p>
            )}
          </div>
        ) : loading || !data ? (
          <TranscriptSkeleton />
        ) : (
          <>
            <ControlBar
              phase={status === 'ready' ? 'idle' : sync.phase}
              index={position}
              total={total}
              settings={settings}
              accentsAvailable={accentsAvailable}
              onSettings={updateSettings}
              onReplay={() => (status === 'ready' ? start() : sync.replay())}
              onToggle={() => (status === 'ready' ? start() : sync.togglePlay())}
              onPrev={() => goTo(prevOf(activeIndex))}
              onNext={() => goTo(nextOf(activeIndex), { markSkipped: true })}
              disabled={!ready || Boolean(playerError)}
              muted={prefs.muted}
              onToggleMute={() => updatePrefs({ muted: !prefs.muted })}
              panelOpen={panelOpen}
              onTogglePanel={() => setPanelOpen((o) => !o)}
              passageLocked={Boolean(drill) || Object.keys(results).length > 0}
            />
            {panelOpen && (
              <GamePanel prefs={prefs} onPrefs={updatePrefs} settings={settings} onSettings={updateSettings} onPreview={() => sound.cue('key')} />
            )}
            {drill && (
              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg bg-accent/10 px-3 py-2 text-xs text-accent">
                <span className="font-mono uppercase tracking-[0.15em]">drill</span>
                <span className="text-text">
                  {drill.length} sentence{drill.length === 1 ? '' : 's'} with tricky words or key stumbles · {Math.min(settings.playbackRate, DRILL_RATE)}x
                </span>
                <button type="button" onClick={exitDrill} className="ml-auto text-sub-alt hover:text-text">
                  exit drill
                </button>
              </div>
            )}

            <div className="relative mt-6 min-h-[9rem]">
              {active && (
                <TypingEngine
                  key={`${runId}:${activeIndex}:${active.text}`}
                  ref={typingRef}
                  target={active.text}
                  mode={settings.mode}
                  lang={data.lang}
                  stopOnError={settings.stopOnError}
                  noBackspace={settings.noBackspace}
                  ghostWpm={activeGhost?.wpm ?? null}
                  blankMask={activeMask}
                  onKeystroke={handleKeystroke}
                  onComplete={handleComplete}
                  disabled={status !== 'running' || sprintOver || shadowing}
                />
              )}
              {status === 'ready' && (
                <div className="absolute inset-0 z-10 grid place-items-center rounded-xl bg-surface/85 backdrop-blur-[2px]">
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={start}
                      disabled={!ready}
                      className="rounded-lg bg-accent px-6 py-2.5 font-medium text-bg transition-colors hover:bg-accent-dim disabled:opacity-40"
                    >
                      {!ready ? 'Loading player…' : resumed ? `Resume at ${activeIndex + 1}/${segments.length}` : 'Start'}
                    </button>
                    <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-sub">
                      or press <Kbd>enter</Kbd> ·{' '}
                      {resumed
                        ? `${Object.keys(results).length} done · ${formatDuration(active?.start ?? 0)} in · last ${formatRelative(resumed.updatedAt)}`
                        : `${segments.length} ${passage === 'sentence' ? 'sentences' : 'passages'}`}
                    </p>
                    {resumed && (
                      <button type="button" onClick={startOver} className="mt-2 text-xs text-sub-alt underline-offset-4 hover:text-text hover:underline">
                        start over from the beginning
                      </button>
                    )}
                    {ghostRecord && settings.ghost && (
                      <p className="mt-1.5 text-xs text-sub">
                        👻 racing your ghost{ghostRecord.bestWpm ? ` · best run ${Math.round(ghostRecord.bestWpm)} wpm` : ''}
                      </p>
                    )}
                  </div>
                </div>
              )}
              {shadowing && (
                <div className="absolute inset-x-0 bottom-0 z-10 flex animate-fade-in flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[color:var(--color-accent)]/40 bg-surface/95 px-4 py-3" role="status" aria-live="polite">
                  <span className="text-lg" aria-hidden>
                    🗣
                  </span>
                  <span className="text-sm text-text">
                    <span className="text-accent">Shadow it</span> — say the sentence along with the speaker.
                  </span>
                  <span className="ml-auto flex items-center gap-1.5 text-xs text-sub">
                    <Kbd>tab</Kbd> again · <Kbd>enter</Kbd> continue
                  </span>
                </div>
              )}
              {sprint && sprintOver && <SprintCard sprint={sprint} onContinue={continueSprint} onExit={exitSprint} />}
              {justCompleted && (
                <div className="pointer-events-none absolute right-0 top-0 animate-pop font-mono text-sm text-correct" aria-live="polite">
                  ✓ {Math.round(results[activeIndex]?.wpm ?? 0)} wpm
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-line pt-4">
              <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5 font-mono text-xs text-sub tabular-nums">
                <span>
                  avg <span className="text-text">{Math.round(session.wpm)}</span> wpm
                </span>
                <span>
                  acc <span className="text-text">{Math.round(session.accuracy)}%</span>
                </span>
                <span>
                  done <span className="text-text">{session.completed}</span>
                </span>
                <StreakCounter streak={streak} broken={streakBroken} />
                {sprint && sprint.status === 'running' && (
                  <span className="flex items-baseline gap-1.5" title={`Precision sprint: clear ${sprint.length} sentences with at most ${sprint.budget} wrong key${sprint.budget === 1 ? '' : 's'}`}>
                    <span aria-hidden>🎯</span>
                    <span className="text-text">
                      {sprint.done}/{sprint.length}
                    </span>
                    <span>sprint</span>
                    <span className={sprint.errors >= sprint.budget ? 'text-error' : 'text-text'}>
                      {sprint.errors}/{sprint.budget}
                    </span>
                    <span>err</span>
                  </span>
                )}
                {completion && (
                  <span key={completion.n} className="flex animate-fade-in items-baseline gap-2" aria-live="polite">
                    <span>
                      last <span className="text-text">{Math.round(completion.wpm)}</span>
                    </span>
                    {completion.ghostDelta !== null && (
                      <span className={completion.ghostDelta > 0 ? 'text-correct' : 'text-sub-alt'} title="Compared with your ghost (previous best)">
                        {completion.ghostDelta > 0 ? '▲' : '▼'} {Math.abs(Math.round(completion.ghostDelta))} ghost
                      </span>
                    )}
                    {completion.speedRun > 0 && <span className="text-accent">⚡ +{completion.speedRun}%</span>}
                    {completion.milestone && (
                      <span className="animate-pop text-accent">
                        {completion.milestone.kind === 'sentences' ? `🔥 ${completion.milestone.value} in a row!` : `✨ ${completion.milestone.value} clean words!`}
                      </span>
                    )}
                  </span>
                )}
                {status === 'finished' && !showModal && (
                  <button type="button" onClick={() => setShowModal(true)} className="text-accent hover:underline">
                    results
                  </button>
                )}
              </div>
              <ShortcutHints />
            </div>
          </>
        )}
      </section>

      {showModal && (
        <StatsModal
          title={title}
          results={resultList}
          onRestart={restart}
          onClose={() => setShowModal(false)}
          onLibrary={() => navigate('/')}
          drill={Boolean(drill)}
          streak={streak}
          personalBest={personalBest}
          trickyWords={trickyWords}
          bigrams={bigrams}
          onDrill={drillList.length ? () => startDrill(drillList) : undefined}
          summaryText={summaryText}
          summaryFilename={summaryFilename(title, new Date())}
          card={card ?? buildCardData({ title, tags: [], summary: session, bestStreak: 0, bestWordStreak: 0, speedRuns: 0, personalBest: false, trickyWords: [], stumbles: [], date: new Date() })}
          cardFilename={cardFilename(title, new Date())}
          accent={prefs.accent}
        />
      )}
    </main>
  );
}

function skippedResult(seg: Segment, index: number): SegmentResult {
  return { index, text: seg.text, wpm: 0, rawWpm: 0, accuracy: 0, errors: 0, keystrokes: 0, correctChars: 0, timeMs: 0, skipped: true };
}

function TranscriptSkeleton() {
  return (
    <div aria-label="Loading transcript" className="space-y-4">
      <div className="h-9 w-2/3 animate-pulse rounded-lg bg-surface-2" />
      <div className="h-6 w-1/3 animate-pulse rounded bg-surface-2" />
      <div className="h-8 w-full animate-pulse rounded bg-surface-2" />
      <div className="h-8 w-4/5 animate-pulse rounded bg-surface-2" />
    </div>
  );
}

function SprintCard({ sprint, onContinue, onExit }: { sprint: SprintState; onContinue: () => void; onExit: () => void }) {
  const s = sprintSummary(sprint);
  const secs = Math.round(s.timeMs / 1000);
  return (
    <div className="absolute inset-0 z-20 grid place-items-center rounded-xl bg-surface/90 backdrop-blur-[2px]" role="dialog" aria-labelledby="sprint-title">
      <div className="animate-pop px-4 text-center">
        <p className="text-xs uppercase tracking-[0.2em] text-sub">precision sprint</p>
        <h3 id="sprint-title" className={`mt-1 text-xl ${s.won ? 'text-accent' : 'text-error'}`}>
          {s.won ? `🏁 Cleared ${s.length} sentences` : `💥 Over budget at sentence ${s.cleared + 1} of ${s.length}`}
        </h3>
        <p className="mt-2 font-mono text-sm text-sub-alt tabular-nums">
          {s.cleared}/{s.length} done · {s.errors}/{s.budget} err
          {s.cleared > 0 && ` · avg ${Math.round(s.avgWpm)} wpm · best ${Math.round(s.bestWpm)} · ${secs}s`}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <button type="button" onClick={onContinue} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-bg hover:bg-accent-dim">
            {s.won ? 'Next sprint' : 'Retry sprint'}
          </button>
          <button type="button" onClick={onExit} className="rounded-lg border border-line px-4 py-2 text-sm text-text hover:bg-surface-2">
            Exit sprint
          </button>
        </div>
        <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-sub">
          <Kbd>enter</Kbd> {s.won ? 'next' : 'retry'} · <Kbd>esc</Kbd> exit
        </p>
      </div>
    </div>
  );
}
