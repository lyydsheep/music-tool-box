import { useEffect, useRef, useState } from 'preact/hooks';
import {
  SIGHT_STAGES,
  SightQuestion,
  SightStageId,
  evaluateSightIntervalChoice,
  evaluateSightKeyPress,
  generateSightQuestion,
  getSightStage,
  mapMidiToVisibleKeyboard,
} from '../../core/engine/generators/sightReading';
import {
  SessionMode,
  SessionState,
  WrongFeedback,
  averageReactionMs,
  createSession,
  reduceSession,
} from '../../core/engine/session';
import { BEGINNER_INTERVALS, KEY_SIGNATURES, KeySignatureId, accidentalInKey } from '../../core/music/keys';
import {
  Clef,
  DisplayMode,
  HintLevel,
  Letter,
  Pitch,
  formatPitchLabel,
  isBlackKeyMidi,
  makePitch,
} from '../../core/music/pitch';
import { StaffNoteInput } from '../../core/engraving/staffLayout';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { UserPreferences } from '../../adapters/preferences';
import { BraunControlStrip, LowerHardwareDeck } from '../components/HandheldShell';
import { BlackGroupDiagram, RegisterMiniMap } from '../components/LcdWidgets';
import { StaffView } from '../components/StaffView';
import { PianoKeyboard } from '../components/PianoKeyboard';

export interface SightReadingPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onOpenTheoryCard: (cardId: string) => void;
  shutterTick?: number;
}

const DEFAULT_STAGE_ID: SightStageId = 'L2';
const SPRINT_DURATION_SEC = 60;

const SINGLE_NOTE_LOOKAHEAD_STAGES: ReadonlySet<SightStageId> = new Set([
  'L2',
  'L3',
  'L4',
  'L5',
]);

const REGISTER_MAP_STAGES: ReadonlySet<SightStageId> = new Set([
  'L2',
  'L3',
  'L4',
  'L5',
  'L7',
  'PHR',
  'CHD',
]);

const STAGE_SHORT_TITLE: Record<SightStageId, string> = {
  L0: '琴键热身',
  L1: '锚点三音',
  L2: '右手五指',
  L3: '高音全白',
  L4: '左手五指',
  L5: '低音全白',
  L6: '大谱双手',
  L7: '升降调号',
  INT: '音程速读',
  PHR: '短句视奏',
  CHD: '三和弦',
};

const STAGE_RANGE_HINT: Partial<Record<SightStageId, string>> = {
  L0: '黑键分组 · 定位白键',
  L2: '高音 C4–G4 五指位',
  L3: '高音 C4–C5 全白键',
  L4: '低音 F3–C4 五指位',
  L5: '低音 C3–C4 全白键',
};

const TREBLE_SHORT_ANCHORS: readonly Pitch[] = [
  makePitch('C', 4),
  makePitch('G', 4),
  makePitch('C', 5),
];

const BASS_SHORT_ANCHORS: readonly Pitch[] = [
  makePitch('C', 3),
  makePitch('F', 3),
  makePitch('C', 4),
];

const WHITE_LANDMARK_SHORT: Record<Letter, string> = {
  C: '2黑键最左白键 → C（Do）',
  D: '2黑键正中间 → D（Re）',
  E: '2黑键最右白键 → E（Mi）',
  F: '3黑键最左白键 → F（Fa）',
  G: '3黑键第1-2间 → G（Sol）',
  A: '3黑键第2-3间 → A（La）',
  B: '3黑键最右白键 → B（Si）',
};

function createInitialSession(
  stageId: SightStageId,
  mode: SessionMode,
): SessionState<SightQuestion> {
  return createSession<SightQuestion>({
    exerciseId: stageId,
    mode,
    firstQuestion: generateSightQuestion(stageId),
    showIntro: false,
    nowMs: Date.now(),
    totalQuestions: 10,
  });
}

function createLookaheadQueue(
  stageId: SightStageId,
  seedMistakeKey?: string,
): SightQuestion[] {
  if (!SINGLE_NOTE_LOOKAHEAD_STAGES.has(stageId)) return [];
  const q1 = generateSightQuestion(stageId, seedMistakeKey);
  const q2 = generateSightQuestion(stageId, q1.mistakeKey);
  return [q1, q2];
}

function computeKeyboardEndMidi(startMidi: number, whiteKeyCount: number): number {
  let whites = 0;
  let midi = startMidi;
  while (midi <= 108) {
    if (!isBlackKeyMidi(midi)) {
      whites += 1;
      if (whites >= whiteKeyCount) return midi;
    }
    midi += 1;
  }
  return Math.min(108, startMidi + 12);
}

export function SightReadingPage(props: SightReadingPageProps) {
  const [mode, setMode] = useState<SessionMode>('10-quiz');
  const [activeStageId, setActiveStageId] = useState<SightStageId>(DEFAULT_STAGE_ID);
  const [session, setSession] = useState<SessionState<SightQuestion>>(() =>
    createInitialSession(DEFAULT_STAGE_ID, '10-quiz'),
  );
  const [stagePickerOpen, setStagePickerOpen] = useState<boolean>(false);
  const [localShutter, setLocalShutter] = useState<number>(0);
  const [sprintRemainingSec, setSprintRemainingSec] = useState<number>(SPRINT_DURATION_SEC);
  const [phraseCursor, setPhraseCursor] = useState<number>(0);
  const [collectedMidis, setCollectedMidis] = useState<number[]>([]);
  const [showIntAnchor, setShowIntAnchor] = useState<boolean>(true);
  const [peekLabels, setPeekLabels] = useState<boolean>(false);
  const [lookaheadEnabled, setLookaheadEnabled] = useState<boolean>(false);
  const [lookaheadQueue, setLookaheadQueue] = useState<SightQuestion[]>(() =>
    createLookaheadQueue(DEFAULT_STAGE_ID, session.currentQuestion.mistakeKey),
  );
  const [comboSweep, setComboSweep] = useState<boolean>(false);
  const [hintDotMidis, setHintDotMidis] = useState<number[]>([]);
  const [flashCorrect, setFlashCorrect] = useState<{ text: string; midis: number[] } | null>(null);

  // Refs prevent stale closures when multi-touch fires several onPress events within one frame.
  const sessionRef = useRef<SessionState<SightQuestion>>(session);
  const lookaheadEnabledRef = useRef<boolean>(lookaheadEnabled);
  const lookaheadQueueRef = useRef<SightQuestion[]>(lookaheadQueue);
  const phraseCursorRef = useRef<number>(0);
  const collectedMidisRef = useRef<number[]>([]);
  const hadWrongInQuestionRef = useRef<boolean>(false);
  const sprintEndsAtRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const sweepTimerRef = useRef<number | null>(null);
  const hintDotTimerRef = useRef<number | null>(null);

  sessionRef.current = session;
  lookaheadEnabledRef.current = lookaheadEnabled;
  lookaheadQueueRef.current = lookaheadQueue;

  const clearFlashTimer = () => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
  };

  const clearSweepTimer = () => {
    if (sweepTimerRef.current !== null) {
      window.clearTimeout(sweepTimerRef.current);
      sweepTimerRef.current = null;
    }
  };

  const clearHintDots = () => {
    if (hintDotTimerRef.current !== null) {
      window.clearTimeout(hintDotTimerRef.current);
      hintDotTimerRef.current = null;
    }
    setHintDotMidis([]);
  };

  const triggerFlash = (text: string, midis: number[]) => {
    clearFlashTimer();
    setFlashCorrect({ text, midis });
    flashTimerRef.current = window.setTimeout(() => {
      setFlashCorrect(null);
      flashTimerRef.current = null;
    }, 520);
  };

  const triggerComboSweep = () => {
    clearSweepTimer();
    setComboSweep(true);
    sweepTimerRef.current = window.setTimeout(() => {
      setComboSweep(false);
      sweepTimerRef.current = null;
    }, 760);
  };

  const resetQuestionProgress = () => {
    phraseCursorRef.current = 0;
    collectedMidisRef.current = [];
    hadWrongInQuestionRef.current = false;
    setPhraseCursor(0);
    setCollectedMidis([]);
    clearHintDots();
  };

  useEffect(() => {
    return () => {
      clearFlashTimer();
      clearSweepTimer();
      if (hintDotTimerRef.current !== null) {
        window.clearTimeout(hintDotTimerRef.current);
        hintDotTimerRef.current = null;
      }
    };
  }, []);

  const finishSprintNow = () => {
    const cur = sessionRef.current;
    if (cur.mode !== '60s-sprint' || cur.phase === 'round-summary') return;
    sprintEndsAtRef.current = null;
    setSprintRemainingSec(0);
    clearFlashTimer();
    clearHintDots();
    setFlashCorrect(null);
    audioEngine.playClearChime();
    triggerComboSweep();
    const finished = reduceSession(cur, { type: 'FINISH_SPRINT' });
    sessionRef.current = finished;
    setSession((prev) =>
      prev.phase !== 'round-summary' ? reduceSession(prev, { type: 'FINISH_SPRINT' }) : prev,
    );
  };

  useEffect(() => {
    if (session.mode !== '60s-sprint') return;
    if (session.phase !== 'active' && session.phase !== 'wrong-retry') return;

    if (sprintEndsAtRef.current === null) {
      sprintEndsAtRef.current = Date.now() + SPRINT_DURATION_SEC * 1000;
    }
    if (Date.now() >= sprintEndsAtRef.current) {
      finishSprintNow();
      return;
    }

    const timer = window.setInterval(() => {
      const end = sprintEndsAtRef.current;
      if (end === null) {
        window.clearInterval(timer);
        return;
      }
      const leftMs = end - Date.now();
      if (leftMs <= 0) {
        window.clearInterval(timer);
        finishSprintNow();
      } else {
        setSprintRemainingSec(Math.ceil(leftMs / 1000));
      }
    }, 200);

    return () => {
      window.clearInterval(timer);
    };
  }, [session.mode, session.phase]);

  const startStage = (
    stageId: SightStageId,
    overrideMode?: SessionMode,
    options?: { keepPickerOpen?: boolean; withShutter?: boolean },
  ) => {
    const selectedMode = overrideMode ?? mode;
    const now = Date.now();

    clearFlashTimer();
    clearSweepTimer();
    setComboSweep(false);
    setFlashCorrect(null);
    setPeekLabels(false);
    resetQuestionProgress();

    const nextSession = createSession<SightQuestion>({
      exerciseId: stageId,
      mode: selectedMode,
      firstQuestion: generateSightQuestion(stageId),
      showIntro: false,
      nowMs: now,
      totalQuestions: 10,
    });

    if (selectedMode === '60s-sprint') {
      sprintEndsAtRef.current = now + SPRINT_DURATION_SEC * 1000;
      setSprintRemainingSec(SPRINT_DURATION_SEC);
    } else {
      sprintEndsAtRef.current = null;
      setSprintRemainingSec(SPRINT_DURATION_SEC);
    }

    const nextQueue = createLookaheadQueue(stageId, nextSession.currentQuestion.mistakeKey);
    lookaheadQueueRef.current = nextQueue;
    setLookaheadQueue(nextQueue);

    setActiveStageId(stageId);
    setSession(nextSession);
    sessionRef.current = nextSession;
    if (!options?.keepPickerOpen) {
      setStagePickerOpen(false);
    }
    if (options?.withShutter !== false) {
      setLocalShutter((n) => n + 1);
    }
  };

  const handleSelectMode = (nextMode: SessionMode) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    setMode(nextMode);
    startStage(activeStageId, nextMode, { keepPickerOpen: true, withShutter: false });
  };

  const handleSelectStageFromPicker = (stageId: SightStageId) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('cartridge');
    triggerHaptic('tap');
    startStage(stageId, mode, { keepPickerOpen: false, withShutter: true });
  };

  const handleStepStage = (delta: -1 | 1) => {
    const idx = SIGHT_STAGES.findIndex((s) => s.id === activeStageId);
    const nextIdx = (idx + delta + SIGHT_STAGES.length) % SIGHT_STAGES.length;
    const nextStage = SIGHT_STAGES[nextIdx]!;
    startStage(nextStage.id, mode, { keepPickerOpen: false, withShutter: true });
  };

  const buildNextQuestion = (
    cur: SessionState<SightQuestion>,
    stageId: SightStageId,
  ): SightQuestion => {
    if (cur.isMistakePractice) {
      const nextIndex = cur.questionIndex + 1;
      const queued = cur.reviewQuestions[nextIndex];
      if (queued) return queued;
      return cur.currentQuestion;
    }
    if (lookaheadEnabledRef.current && SINGLE_NOTE_LOOKAHEAD_STAGES.has(stageId)) {
      const [front, ...rest] = lookaheadQueueRef.current;
      const nextQ = front ?? generateSightQuestion(stageId, cur.currentQuestion.mistakeKey);
      const nextQueue = [...rest];
      while (nextQueue.length < 2) {
        const seedKey = (nextQueue[nextQueue.length - 1] ?? nextQ).mistakeKey;
        nextQueue.push(generateSightQuestion(stageId, seedKey));
      }
      lookaheadQueueRef.current = nextQueue;
      setLookaheadQueue(nextQueue);
      return nextQ;
    }
    return generateSightQuestion(stageId, cur.currentQuestion.mistakeKey);
  };

  const completeCurrentQuestion = (
    cur: SessionState<SightQuestion>,
    stageId: SightStageId,
    flashText: string,
    flashMidis: number[],
  ) => {
    const now = Date.now();
    const nextQ = buildNextQuestion(cur, stageId);
    const wasRetry = cur.phase === 'wrong-retry' || hadWrongInQuestionRef.current;

    resetQuestionProgress();
    setPeekLabels(false);
    triggerFlash(flashText, flashMidis);

    const updated = wasRetry
      ? reduceSession(cur, { type: 'RETRY_RESOLVED', nowMs: now, nextQuestion: nextQ })
      : reduceSession(cur, { type: 'ANSWER_CORRECT', nowMs: now, nextQuestion: nextQ });
    setSession(updated);
    sessionRef.current = updated;

    const hitMilestone = !wasRetry && updated.streak > 0 && updated.streak % 5 === 0;
    const finishedRound = updated.phase === 'round-summary';
    if (hitMilestone || finishedRound) {
      audioEngine.playClearChime();
      triggerComboSweep();
    }
  };

  const handleKeyPress = (midi: number) => {
    const cur = sessionRef.current;
    audioEngine.unlock();

    // Keep the mechanical keybed playable even when picker or summary is open.
    if (stagePickerOpen || (cur.phase !== 'active' && cur.phase !== 'wrong-retry')) {
      audioEngine.playNote(midi, { durationSec: 0.72, velocity: 0.8, mechanicalClick: true });
      triggerHaptic('tap');
      return;
    }

    if (
      cur.mode === '60s-sprint' &&
      (sprintEndsAtRef.current === null || Date.now() >= sprintEndsAtRef.current)
    ) {
      finishSprintNow();
      return;
    }

    const q = cur.currentQuestion;
    const stage = getSightStage(activeStageId);
    const isDualRow = Boolean(stage.supportsDualRowToggle) && props.prefs.dualRowGrandStaff;

    const evalRes = evaluateSightKeyPress(q, midi, {
      dualRowGrandStaff: isDualRow,
      progressIndex: phraseCursorRef.current,
      collectedMidis: collectedMidisRef.current,
    });

    if (evalRes.status === 'reference') {
      audioEngine.playNote(q.anchorPitch?.midi ?? midi, {
        durationSec: 0.72,
        velocity: 0.8,
        mechanicalClick: true,
      });
      triggerHaptic('tap');
      return;
    }

    if (evalRes.status === 'wrong') {
      audioEngine.playNote(midi, { durationSec: 0.36, velocity: 0.36, mechanicalClick: true });
      triggerHaptic('error');
      hadWrongInQuestionRef.current = true;
      clearFlashTimer();
      clearHintDots();
      setFlashCorrect(null);

      if (evalRes.feedback) {
        const updated = reduceSession(cur, {
          type: 'ANSWER_WRONG',
          feedback: evalRes.feedback,
          pitch: evalRes.expectedPitch,
          clef: q.clef,
        });
        setSession(updated);
        sessionRef.current = updated;
      }
      return;
    }

    if (evalRes.status === 'progress') {
      audioEngine.playNote(midi, { durationSec: 0.72, velocity: 0.8, mechanicalClick: true });
      triggerHaptic('tap');
      clearHintDots();

      if (q.kind === 'phrase') {
        phraseCursorRef.current = evalRes.nextProgressIndex;
        setPhraseCursor(evalRes.nextProgressIndex);
      } else if (q.kind === 'chord') {
        collectedMidisRef.current = evalRes.collectedMidis;
        setCollectedMidis(evalRes.collectedMidis);
      }

      // If resolving a mid-phrase or mid-chord wrong-retry, clear the retry banner while keeping hadWrongInQuestionRef.
      if (cur.phase === 'wrong-retry') {
        const cleared: SessionState<SightQuestion> = {
          ...cur,
          phase: 'active',
          wrongFeedback: null,
        };
        setSession(cleared);
        sessionRef.current = cleared;
      }
      return;
    }

    // status === 'complete'
    triggerHaptic('success');
    if (q.kind === 'chord') {
      audioEngine.playMechanicalClick('key');
      audioEngine.playChord(q.targetMidis, { arpeggiateMs: 22, durationSec: 0.95, velocity: 0.76 });
      completeCurrentQuestion(
        cur,
        activeStageId,
        `命中 ${q.chordNameZh ?? q.chordSymbol ?? '三和弦'}`,
        q.targetMidis,
      );
    } else if (q.kind === 'interval' && q.interval) {
      audioEngine.playNote(midi, { durationSec: 0.72, velocity: 0.8, mechanicalClick: true });
      completeCurrentQuestion(
        cur,
        activeStageId,
        `命中 ${q.interval.nameZh} (${q.pitches[0]!.label}→${q.pitches[1]!.label})`,
        [midi],
      );
    } else if (q.kind === 'phrase') {
      audioEngine.playNote(midi, { durationSec: 0.72, velocity: 0.8, mechanicalClick: true });
      completeCurrentQuestion(cur, activeStageId, '短乐句连弹完成', [midi]);
    } else {
      const target = q.pitches[0]!;
      const soundMidi =
        q.kind === 'single-note' && q.staffMode === 'grand' && !isDualRow ? target.midi : midi;
      audioEngine.playNote(soundMidi, { durationSec: 0.72, velocity: 0.8, mechanicalClick: true });
      completeCurrentQuestion(cur, activeStageId, `命中 ${target.name}`, [midi]);
    }
  };

  const handleIntervalChoice = (intervalId: string) => {
    const cur = sessionRef.current;
    if (cur.phase !== 'active' && cur.phase !== 'wrong-retry') return;
    if (
      cur.mode === '60s-sprint' &&
      (sprintEndsAtRef.current === null || Date.now() >= sprintEndsAtRef.current)
    ) {
      finishSprintNow();
      return;
    }

    audioEngine.unlock();
    const q = cur.currentQuestion;
    const res = evaluateSightIntervalChoice(q, intervalId);

    if (res.correct && q.interval && q.pitches.length >= 2) {
      triggerHaptic('success');
      audioEngine.playChord([q.pitches[0]!.midi, q.pitches[1]!.midi], {
        arpeggiateMs: 160,
        durationSec: 0.75,
      });
      completeCurrentQuestion(
        cur,
        activeStageId,
        `命中 ${q.interval.nameZh} (${q.pitches[0]!.label}→${q.pitches[1]!.label})`,
        [q.pitches[1]!.midi],
      );
    } else if (res.feedback) {
      triggerHaptic('error');
      hadWrongInQuestionRef.current = true;
      clearFlashTimer();
      clearHintDots();
      setFlashCorrect(null);
      const updated = reduceSession(cur, {
        type: 'ANSWER_WRONG',
        feedback: res.feedback,
        pitch: res.expectedPitch,
        clef: q.clef,
      });
      setSession(updated);
      sessionRef.current = updated;
    }
  };

  const handleStartMistakeReview = () => {
    const cur = sessionRef.current;
    if (cur.retryQueue.length === 0) return;
    audioEngine.unlock();
    audioEngine.playMechanicalClick('cartridge');
    triggerHaptic('tap');
    clearFlashTimer();
    clearSweepTimer();
    setComboSweep(false);
    setFlashCorrect(null);
    setStagePickerOpen(false);
    resetQuestionProgress();
    lookaheadQueueRef.current = [];
    setLookaheadQueue([]);
    sprintEndsAtRef.current = null;
    const updated = reduceSession(cur, { type: 'START_MISTAKE_REVIEW', nowMs: Date.now() });
    setSession(updated);
    sessionRef.current = updated;
    setLocalShutter((n) => n + 1);
  };

  const handleBraunAction = () => {
    const cur = sessionRef.current;
    if (cur.phase === 'round-summary') {
      startStage(activeStageId, mode, { keepPickerOpen: false, withShutter: true });
      return;
    }
    if (stagePickerOpen) {
      setStagePickerOpen(false);
    }

    const q = cur.currentQuestion;
    const stage = getSightStage(activeStageId);
    const isDualRow = Boolean(stage.supportsDualRowToggle) && props.prefs.dualRowGrandStaff;
    const startMidi =
      stage.id === 'L7' ? (q.clef === 'bass' ? 48 : 60) : stage.keyboardStartMidi;

    let dotMidis: number[] = [];
    if (q.kind === 'interval' && q.anchorPitch && q.pitches[1]) {
      audioEngine.playNote(q.anchorPitch.midi, { durationSec: 0.72, velocity: 0.8 });
      dotMidis = [q.pitches[1].midi];
    } else if (q.kind === 'phrase') {
      const expected = q.pitches[phraseCursorRef.current] ?? q.pitches[0]!;
      audioEngine.playNote(expected.midi, { durationSec: 0.72, velocity: 0.8 });
      dotMidis = [expected.midi];
    } else if (q.kind === 'chord') {
      audioEngine.playChord(q.targetMidis, { arpeggiateMs: 45, durationSec: 0.9, velocity: 0.76 });
      const remaining = q.targetMidis.filter((m) => !collectedMidisRef.current.includes(m));
      dotMidis = remaining.length > 0 ? remaining : [...q.targetMidis];
    } else if (q.kind === 'keyboard-warmup') {
      const target = q.pitches[0]!;
      audioEngine.playNote(target.midi, { durationSec: 0.72, velocity: 0.8 });
      dotMidis = target.letter === 'C' ? [60, 72] : [target.midi];
    } else {
      const target = q.pitches[0]!;
      audioEngine.playNote(target.midi, { durationSec: 0.72, velocity: 0.8 });
      const visibleMidi =
        q.staffMode === 'grand' && !isDualRow
          ? mapMidiToVisibleKeyboard(target.midi, startMidi, stage.keyboardWhiteKeyCount, false)
          : target.midi;
      dotMidis = [visibleMidi];
    }

    clearHintDots();
    setHintDotMidis(dotMidis);
    hintDotTimerRef.current = window.setTimeout(() => {
      setHintDotMidis([]);
      hintDotTimerRef.current = null;
    }, 2200);
  };

  const handleCycleDisplayMode = () => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    const order: DisplayMode[] = ['both', 'letter', 'solfege'];
    const next = order[(order.indexOf(props.prefs.displayMode) + 1) % order.length]!;
    props.onUpdatePrefs({ displayMode: next });
  };

  const handleCycleHintLevel = () => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    const order: HintLevel[] = ['beginner', 'guided', 'bare'];
    const next = order[(order.indexOf(props.prefs.hintLevel) + 1) % order.length]!;
    setPeekLabels(next === 'beginner');
    props.onUpdatePrefs({ hintLevel: next });
  };

  const handleToggleLookahead = () => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    const nextEnabled = !lookaheadEnabledRef.current;
    lookaheadEnabledRef.current = nextEnabled;
    setLookaheadEnabled(nextEnabled);
    if (
      nextEnabled &&
      SINGLE_NOTE_LOOKAHEAD_STAGES.has(activeStageId) &&
      !sessionRef.current.isMistakePractice
    ) {
      const fresh = createLookaheadQueue(
        activeStageId,
        sessionRef.current.currentQuestion.mistakeKey,
      );
      lookaheadQueueRef.current = fresh;
      setLookaheadQueue(fresh);
    }
  };

  const stage = getSightStage(activeStageId);
  const q = session.currentQuestion;
  const isDualRow = Boolean(stage.supportsDualRowToggle) && props.prefs.dualRowGrandStaff;
  const isLookaheadStage = SINGLE_NOTE_LOOKAHEAD_STAGES.has(stage.id);
  const showRegisterMiniMap = REGISTER_MAP_STAGES.has(stage.id);
  const keyboardStartMidi =
    stage.id === 'L7' ? (q.clef === 'bass' ? 48 : 60) : stage.keyboardStartMidi;
  const keyboardEndMidi = computeKeyboardEndMidi(keyboardStartMidi, stage.keyboardWhiteKeyCount);

  let upcomingLookahead: SightQuestion[] = [];
  if (isLookaheadStage && lookaheadEnabled) {
    if (session.isMistakePractice) {
      upcomingLookahead = session.reviewQuestions.slice(
        session.questionIndex + 1,
        session.questionIndex + 3,
      );
    } else {
      const remaining = Math.max(0, session.totalQuestions - 1 - session.questionIndex);
      upcomingLookahead = lookaheadQueue.slice(0, Math.min(2, remaining));
    }
  }

  const staffNotes = buildStaffNotes(
    q,
    session.phase,
    phraseCursor,
    collectedMidis,
    props.prefs,
    upcomingLookahead,
  );
  const preferFlatKeyboard =
    stage.id === 'L7' &&
    (q.keySignature === 'F' ||
      q.keySignature === 'Bb' ||
      q.pitches.some((p) => p.accidental === -1));

  // Compute keyboard highlights cleanly (adapts immediately if user toggles L1/L6 dual-row during wrong-retry).
  let highlightMidis: number[] | undefined;
  if (session.phase === 'wrong-retry' && session.wrongFeedback) {
    if (q.kind === 'single-note' && stage.supportsDualRowToggle) {
      const target = q.pitches[0]!;
      highlightMidis = [
        isDualRow
          ? target.midi
          : mapMidiToVisibleKeyboard(target.midi, stage.keyboardStartMidi, stage.keyboardWhiteKeyCount, false),
      ];
    } else {
      highlightMidis = session.wrongFeedback.highlightMidis;
    }
  } else if (
    session.phase === 'active' &&
    q.kind === 'interval' &&
    q.anchorPitch &&
    showIntAnchor &&
    props.prefs.hintLevel !== 'bare'
  ) {
    highlightMidis = [q.anchorPitch.midi];
  }

  const correctMidis =
    session.phase === 'round-summary'
      ? undefined
      : q.kind === 'chord'
        ? collectedMidis
        : flashCorrect
          ? flashCorrect.midis
          : undefined;
  const wrongMidis =
    session.phase === 'wrong-retry' && session.wrongFeedback?.wrongMidi !== undefined
      ? [session.wrongFeedback.wrongMidi]
      : undefined;

  let warmupRevealedLetter: Letter | null = null;
  if (
    q.kind === 'keyboard-warmup' &&
    (session.phase === 'wrong-retry' || hintDotMidis.length > 0)
  ) {
    warmupRevealedLetter = q.pitches[0]?.letter ?? null;
  }

  let miniMapActiveMidis: number[] = [];
  if (showRegisterMiniMap) {
    if (q.kind === 'chord') {
      if (collectedMidis.length > 0 || hintDotMidis.length > 0) {
        miniMapActiveMidis = [...collectedMidis, ...hintDotMidis];
      } else if (session.phase === 'wrong-retry' && highlightMidis && highlightMidis.length > 0) {
        miniMapActiveMidis = highlightMidis;
      }
    } else if (q.kind === 'phrase') {
      const playedMidis = q.pitches.slice(0, phraseCursor).map((p) => p.midi);
      if (playedMidis.length > 0 || hintDotMidis.length > 0) {
        miniMapActiveMidis = [...playedMidis, ...hintDotMidis];
      } else if (session.phase === 'wrong-retry' && highlightMidis && highlightMidis.length > 0) {
        miniMapActiveMidis = highlightMidis;
      }
    } else if (hintDotMidis.length > 0) {
      miniMapActiveMidis = hintDotMidis;
    } else if (session.phase === 'wrong-retry' && highlightMidis && highlightMidis.length > 0) {
      miniMapActiveMidis = highlightMidis;
    }
  }

  const registerMiniMapLabel =
    stage.id === 'CHD'
      ? '三和弦 · 根 / 三 / 五'
      : stage.id === 'PHR'
        ? '短句音域定位'
        : stage.id === 'L7'
          ? q.clef === 'bass'
            ? '低音调号音域'
            : '高音调号音域'
          : stage.id === 'L2'
            ? '键盘 C4-C5 · 题区 C4-G4'
            : stage.id === 'L4'
              ? '键盘 C3-C4 · 题区 F3-C4'
              : stage.id === 'L5'
                ? '低音音域定位'
                : '高音音域定位';

  let staffWidth: number | undefined;
  let staffMaxHeight: number | undefined;
  if (isLookaheadStage) {
    staffWidth = lookaheadEnabled ? 296 : 266;
    staffMaxHeight = 172;
  } else if (stage.id === 'L7') {
    staffWidth = 266;
    staffMaxHeight = 172;
  } else if (stage.id === 'PHR') {
    staffWidth = 304;
    staffMaxHeight = 174;
  } else if (stage.id === 'CHD') {
    staffWidth = 276;
    staffMaxHeight = 174;
  } else if (q.staffMode === 'grand') {
    staffMaxHeight = 196;
  }

  const labelsFaded =
    props.prefs.hintLevel === 'beginner' &&
    session.streak >= 2 &&
    session.phase !== 'wrong-retry' &&
    !peekLabels;

  const deckRightLabel =
    props.prefs.hintLevel === 'bare'
      ? '键标: 关闭'
      : props.prefs.hintLevel === 'guided'
        ? '键标: 仅C4'
        : labelsFaded
          ? '键标: 自动淡出'
          : '键标: 显示';

  const curNum = String(Math.min(session.questionIndex + 1, session.totalQuestions)).padStart(2, '0');
  const totNum = String(session.totalQuestions).padStart(2, '0');
  const progressText = session.isMistakePractice
    ? `错${curNum}/${totNum}`
    : session.mode === '60s-sprint'
      ? `${sprintRemainingSec}s·${session.correctCount}`
      : `${curNum}/${totNum}`;

  const displayBtnLabel =
    props.prefs.displayMode === 'both'
      ? 'C·Do'
      : props.prefs.displayMode === 'letter'
        ? 'C'
        : 'Do';

  const hintBtnLabel =
    props.prefs.hintLevel === 'bare'
      ? '键标:关'
      : props.prefs.hintLevel === 'guided'
        ? '键标:C4'
        : labelsFaded
          ? '键标:淡'
          : '键标:全';

  const shutterKey = (props.shutterTick ?? 0) * 1000 + localShutter;

  const totalAttempts = session.correctCount + session.wrongCount;
  const accuracy =
    totalAttempts === 0 ? 0 : Math.round((session.correctCount / totalAttempts) * 100);
  const avgMs = averageReactionMs(session.reactionTimesMs);

  return (
    <>
      {/* Zone 2: Stepped Dark Bezel + 1-Bit Reflective Sharp Memory LCD */}
      <section class="pk-screen-well">
        <div class="pk-bezel-bar">
          <span>SHARP MEMORY LCD · 1-BIT</span>
          <span>ZERO GLARE</span>
        </div>

        <div class="pk-lcd">
          {shutterKey > 0 ? <div key={shutterKey} class="pk-lcd-shutter" /> : null}

          {/* 1-Bit LCD Top Status Bar */}
          <div class="lcd-statusbar">
            <button
              type="button"
              class="lcd-inv-tag"
              data-testid="sight-stage-picker-btn"
              aria-expanded={stagePickerOpen}
              onClick={() => {
                audioEngine.unlock();
                audioEngine.playMechanicalClick('switch');
                triggerHaptic('tap');
                setStagePickerOpen((v) => !v);
              }}
              style={{ maxWidth: '58%', overflow: 'hidden', textOverflow: 'ellipsis' }}
            >
              <span>
                01 识谱 · {stage.badge} {STAGE_SHORT_TITLE[stage.id]} {stagePickerOpen ? '▴' : '▾'}
              </span>
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
              <span
                class={`mono tnum ${session.mode === '60s-sprint' && sprintRemainingSec <= 10 ? 'lcd-inv-tag' : ''}`}
                style={{ fontSize: '10.5px', fontWeight: 800 }}
              >
                {progressText}
              </span>
              <button
                type="button"
                class="lcd-btn"
                data-testid="toggle-display-mode"
                aria-label="切换音名唱名显示"
                style={{ minHeight: '22px', padding: '1px 5px', fontSize: '10px' }}
                onClick={handleCycleDisplayMode}
              >
                {displayBtnLabel}
              </button>
              <button
                type="button"
                class="lcd-btn"
                data-testid="sight-theory-link"
                aria-label="打开乐理原理卡"
                style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10.5px' }}
                onClick={() => {
                  audioEngine.unlock();
                  audioEngine.playMechanicalClick('switch');
                  props.onOpenTheoryCard(session.wrongFeedback?.theoryCardId ?? stage.theoryCardId);
                }}
              >
                ?
              </button>
            </div>
          </div>

          {/* LCD Body: Stage Picker Overlay | Round Summary | Active Playable Drill */}
          {stagePickerOpen ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
              <div class="row-between" style={{ gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span class="mono" style={{ fontSize: '10px', fontWeight: 800 }}>
                    模式
                  </span>
                  <button
                    type="button"
                    class={`lcd-btn ${mode === '10-quiz' ? 'active' : ''}`}
                    data-testid="sight-mode-10"
                    style={{ minHeight: '22px', padding: '1px 7px', fontSize: '10.5px' }}
                    onClick={() => handleSelectMode('10-quiz')}
                  >
                    10题
                  </button>
                  <button
                    type="button"
                    class={`lcd-btn ${mode === '60s-sprint' ? 'active' : ''}`}
                    data-testid="sight-mode-60"
                    style={{ minHeight: '22px', padding: '1px 7px', fontSize: '10.5px' }}
                    onClick={() => handleSelectMode('60s-sprint')}
                  >
                    60s
                  </button>
                </div>
                <button
                  type="button"
                  class="lcd-btn"
                  style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10px' }}
                  onClick={() => setStagePickerOpen(false)}
                >
                  ✕ 关闭
                </button>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '4px',
                }}
              >
                {SIGHT_STAGES.map((s) => {
                  const isActive = s.id === activeStageId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      class={`lcd-btn ${isActive ? 'active' : ''}`}
                      data-testid={`sight-stage-${s.id}`}
                      style={{
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        justifyContent: 'center',
                        gap: '1px',
                        padding: '4px 6px',
                        minHeight: '38px',
                        textAlign: 'left',
                      }}
                      onClick={() => handleSelectStageFromPicker(s.id)}
                    >
                      <span
                        class="mono"
                        style={{ fontSize: '9.5px', fontWeight: 800, opacity: isActive ? 0.9 : 0.72 }}
                      >
                        {s.badge}
                      </span>
                      <span style={{ fontSize: '10.5px', fontWeight: 800, lineHeight: 1.1 }}>
                        {STAGE_SHORT_TITLE[s.id]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : session.phase === 'round-summary' ? (
            <div
              data-testid="sight-summary"
              style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}
            >
              <div class="row-between">
                <span class="mono" style={{ fontSize: '11px', fontWeight: 800 }}>
                  {session.isMistakePractice ? '错音重练完成' : 'ROUND CLEAR · 本局结算'}
                </span>
                <span class="mono tnum" style={{ fontSize: '10px', fontWeight: 700 }}>
                  {session.mode === '60s-sprint' ? '60s 冲刺' : `${session.totalQuestions} 题`}
                </span>
              </div>

              <div
                class="lcd-dither-box"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '6px',
                  textAlign: 'center',
                }}
              >
                <div>
                  <div class="mono tnum" style={{ fontSize: '20px', fontWeight: 900, lineHeight: 1.1 }}>
                    {accuracy}%
                  </div>
                  <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--lcd-mid)' }}>
                    正确率
                  </div>
                </div>
                <div>
                  <div class="mono tnum" style={{ fontSize: '20px', fontWeight: 900, lineHeight: 1.1 }}>
                    {avgMs > 0 ? `${avgMs}ms` : '--'}
                  </div>
                  <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--lcd-mid)' }}>
                    均速ms
                  </div>
                </div>
                <div>
                  <div class="mono tnum" style={{ fontSize: '20px', fontWeight: 900, lineHeight: 1.1 }}>
                    ×{session.bestStreak}
                  </div>
                  <div style={{ fontSize: '10px', fontWeight: 700, color: 'var(--lcd-mid)' }}>
                    最高连击
                  </div>
                </div>
              </div>

              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
                  maxHeight: '78px',
                  overflowY: 'auto',
                }}
              >
                {session.mistakes.length === 0 ? (
                  <div
                    class="mono"
                    style={{ fontSize: '11px', fontWeight: 800, textAlign: 'center', padding: '10px 0' }}
                  >
                    ★ 全对通关 · 本局零错音
                  </div>
                ) : (
                  session.mistakes.map((m) => (
                    <div
                      key={m.key}
                      class="row-between"
                      style={{
                        borderBottom: '1px dashed var(--lcd-mid)',
                        paddingBottom: '2px',
                        fontSize: '10.5px',
                        fontWeight: 700,
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {m.label}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        <span class="mono tnum">×{m.count}</span>
                        <button
                          type="button"
                          class="lcd-btn"
                          style={{ minHeight: '19px', padding: '0 4px', fontSize: '9.5px' }}
                          onClick={() => props.onOpenTheoryCard(m.theoryCardId ?? stage.theoryCardId)}
                        >
                          原理
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div class="lcd-footer" style={{ paddingTop: '6px' }}>
                {session.retryQueue.length > 0 && (
                  <button
                    type="button"
                    class="lcd-btn active"
                    data-testid="sight-retry-mistakes"
                    style={{ flex: 1 }}
                    onClick={handleStartMistakeReview}
                  >
                    重练错音 ({session.retryQueue.length})
                  </button>
                )}
                <button
                  type="button"
                  class={`lcd-btn ${session.retryQueue.length > 0 ? '' : 'active'}`}
                  style={{ flex: 1 }}
                  onClick={() => startStage(stage.id, mode, { withShutter: true })}
                >
                  再来一局
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Compact 1-Line LCD Micro-HUD */}
              <div class="row-between" style={{ minHeight: '22px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0 }}>
                  {stage.supportsDualRowToggle && (
                    <button
                      type="button"
                      class={`lcd-btn ${isDualRow ? 'active' : ''}`}
                      data-testid="toggle-dual-row"
                      aria-pressed={isDualRow}
                      aria-label="切换单排键盘与双排键盘"
                      style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10px' }}
                      onClick={() => {
                        audioEngine.unlock();
                        audioEngine.playMechanicalClick('switch');
                        props.onUpdatePrefs({ dualRowGrandStaff: !props.prefs.dualRowGrandStaff });
                      }}
                    >
                      {isDualRow ? '双排键盘' : '单排键盘'}
                    </button>
                  )}

                  {stage.id === 'INT' && q.anchorPitch && (
                    <>
                      <span class="mono" style={{ fontSize: '10.5px', fontWeight: 800 }}>
                        起始 {q.anchorPitch.label}({q.anchorPitch.solfegeLabel})
                      </span>
                      <button
                        type="button"
                        class={`lcd-btn ${showIntAnchor ? 'active' : ''}`}
                        style={{ minHeight: '21px', padding: '0 5px', fontSize: '9.5px' }}
                        onClick={() => setShowIntAnchor((v) => !v)}
                      >
                        标键
                      </button>
                    </>
                  )}

                  {stage.id === 'L7' && (
                    <span class="mono" style={{ fontSize: '10.5px', fontWeight: 800 }}>
                      {formatKeySigBadge(q.keySignature)}
                    </span>
                  )}

                  {stage.id === 'PHR' && (
                    <span class="mono tnum" style={{ fontSize: '10.5px', fontWeight: 800 }}>
                      连弹 {phraseCursor}/{q.pitches.length}
                    </span>
                  )}

                  {stage.id === 'CHD' && (
                    <span class="mono tnum" style={{ fontSize: '10.5px', fontWeight: 800 }}>
                      三和弦 {collectedMidis.length}/3
                    </span>
                  )}

                  {STAGE_RANGE_HINT[stage.id] && (
                    <span
                      class="mono"
                      style={{ fontSize: '10px', fontWeight: 700, color: 'var(--lcd-mid)' }}
                    >
                      {STAGE_RANGE_HINT[stage.id]}
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                  {isLookaheadStage && (
                    <button
                      type="button"
                      class={`lcd-btn ${lookaheadEnabled ? 'active' : ''}`}
                      data-testid="toggle-lookahead"
                      aria-pressed={lookaheadEnabled}
                      aria-label="切换预读后续两音"
                      style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10px' }}
                      onClick={handleToggleLookahead}
                    >
                      预读
                    </button>
                  )}
                  <button
                    type="button"
                    class={`lcd-btn ${props.prefs.hintLevel === 'bare' ? '' : 'active'}`}
                    data-testid="toggle-hint-level"
                    aria-label="切换琴键标注等级"
                    style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10px' }}
                    onClick={handleCycleHintLevel}
                  >
                    {hintBtnLabel}
                  </button>
                </div>
              </div>

              {/* Main 1-Bit Visual Stage */}
              <div
                style={{
                  flex: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                {q.staffMode === 'none' ? (
                  <>
                    <WarmupLcdPrompt question={q} displayMode={props.prefs.displayMode} />
                    <BlackGroupDiagram highlightLetter={warmupRevealedLetter} />
                  </>
                ) : (
                  <>
                    <StaffView
                      mode={q.staffMode}
                      notes={staffNotes}
                      keySignature={q.keySignature}
                      width={staffWidth}
                      maxHeight={staffMaxHeight}
                      showAnchorGuides={
                        props.prefs.hintLevel !== 'bare' &&
                        (stage.id === 'L1' ||
                          stage.id === 'L2' ||
                          stage.id === 'L3' ||
                          stage.id === 'L4' ||
                          stage.id === 'L5' ||
                          stage.id === 'L6')
                      }
                      arcBetween={
                        q.kind === 'interval'
                          ? {
                              fromIndex: 0,
                              toIndex: 1,
                              label: session.phase === 'wrong-retry' ? q.interval?.nameZh : '?',
                            }
                          : undefined
                      }
                      ariaLabel={`${stage.title}五线谱`}
                    />
                    {showRegisterMiniMap && (
                      <RegisterMiniMap
                        rangeStartMidi={keyboardStartMidi}
                        rangeEndMidi={keyboardEndMidi}
                        activeMidis={miniMapActiveMidis}
                        label={registerMiniMapLabel}
                      />
                    )}
                  </>
                )}

                {/* Compact 1-bit interval choices inside LCD for INT */}
                {q.kind === 'interval' && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, 1fr)',
                      gap: '4px',
                    }}
                  >
                    {BEGINNER_INTERVALS.map((iv) => (
                      <button
                        key={iv.id}
                        type="button"
                        class="lcd-btn"
                        data-testid={`sight-interval-${iv.id}`}
                        style={{ minHeight: '24px', padding: '1px 4px', fontSize: '10.5px' }}
                        onClick={() => handleIntervalChoice(iv.id)}
                      >
                        {iv.nameZh}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Concise 1-Line 1-Bit Micro-Feedback Footer */}
              <div class="lcd-footer" data-testid="sight-feedback">
                {session.phase === 'wrong-retry' && session.wrongFeedback ? (
                  <>
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        minWidth: 0,
                      }}
                    >
                      ✕ {formatCompactWrongHint(q, session.wrongFeedback, phraseCursor)}
                    </span>
                    <button
                      type="button"
                      class="lcd-btn"
                      style={{ minHeight: '20px', padding: '0 5px', fontSize: '10px', flexShrink: 0 }}
                      onClick={() =>
                        props.onOpenTheoryCard(session.wrongFeedback?.theoryCardId ?? stage.theoryCardId)
                      }
                    >
                      ? 原理
                    </button>
                  </>
                ) : flashCorrect ? (
                  <>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      ✓ {flashCorrect.text}
                    </span>
                    <span class="mono" style={{ fontSize: '10px', flexShrink: 0 }}>
                      {labelsFaded ? '连中2次自动淡标' : `×${session.streak}`}
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      style={{
                        color: 'var(--lcd-mid)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {hintDotMidis.length > 0
                        ? '提示音已响 · 橙点标示目标键'
                        : isLookaheadStage && lookaheadEnabled
                          ? '仅弹框内当前音 · 右侧 2 音为预读'
                          : labelsFaded
                            ? `连中${session.streak}次 · 键标自动淡出`
                            : getIdlePromptLine(q)}
                    </span>
                    <span class="mono tnum" style={{ fontSize: '10px', flexShrink: 0 }}>
                      {session.mode === '60s-sprint' ? `对${session.correctCount}` : `连×${session.streak}`}
                    </span>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {/* Zone 3: Braun ET66 Tactile Function Strip */}
      <BraunControlStrip
        combo={session.streak}
        comboSweep={comboSweep}
        rockerLabel="关卡 − / +"
        onRockerMinus={() => handleStepStage(-1)}
        onRockerPlus={() => handleStepStage(1)}
        actionLabel={session.phase === 'round-summary' ? '再来一局' : '提示音'}
        actionTestId="sight-hint-action"
        onAction={handleBraunAction}
        muted={props.prefs.muted}
        onToggleMute={() => props.onUpdatePrefs({ muted: !props.prefs.muted })}
      />

      {/* Zone 4: Recessed Mechanical Keybed */}
      <LowerHardwareDeck leftLabel="MOD-A · MECHANICAL KEYBED" rightLabel={deckRightLabel}>
        <PianoKeyboard
          mode={isDualRow ? 'dual-row' : 'single-octave'}
          startMidi={keyboardStartMidi}
          whiteKeyCount={stage.keyboardWhiteKeyCount}
          preferFlat={preferFlatKeyboard}
          displayMode={props.prefs.displayMode}
          hintLevel={props.prefs.hintLevel}
          labelsFaded={labelsFaded}
          showBlackGroupGuides={false}
          highlightMidis={highlightMidis}
          correctMidis={correctMidis}
          wrongMidis={wrongMidis}
          dotMidis={hintDotMidis}
          onPress={(midi) => handleKeyPress(midi)}
        />
      </LowerHardwareDeck>
    </>
  );
}

function WarmupLcdPrompt(props: {
  question: SightQuestion;
  displayMode: UserPreferences['displayMode'];
}) {
  const target = props.question.pitches[0]!;
  const lbl = formatPitchLabel(target, props.displayMode);
  return (
    <div
      class="lcd-dither-box"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '12px 10px',
        gap: '4px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: '10px' }}>
        <span
          class="mono"
          style={{
            fontSize: '48px',
            fontWeight: 900,
            lineHeight: 1,
            letterSpacing: '-0.03em',
          }}
        >
          {lbl.primary}
        </span>
        {lbl.secondary && (
          <span
            class="mono"
            style={{
              fontSize: '20px',
              fontWeight: 800,
              color: 'var(--lcd-mid)',
            }}
          >
            ({lbl.secondary})
          </span>
        )}
      </div>
      <span class="mono" style={{ fontSize: '10px', fontWeight: 700, color: 'var(--lcd-mid)' }}>
        找目标白键并按下
      </span>
    </div>
  );
}

function formatKeySigBadge(keySig?: KeySignatureId): string {
  if (!keySig || keySig === 'C') return 'C大调 · 临时记号';
  const info = KEY_SIGNATURES[keySig];
  const marks = info.accidentals.map((a) => `${a.letter}${a.accidental === 1 ? '#' : 'b'}`).join(' ');
  return `${info.nameZh} · ${marks}`;
}

function getIdlePromptLine(q: SightQuestion): string {
  switch (q.kind) {
    case 'keyboard-warmup':
      return '借黑键分组定位下方白键';
    case 'interval':
      return '按目标琴键或点选音程名';
    case 'phrase':
      return '跟随方框光标逐音连弹';
    case 'chord':
      return '同按或依次收集 3 个和弦音';
    case 'single-note':
      return q.promptHint ?? '看谱按下方对应琴键';
  }
}

function formatShortAnchorStep(pitch: Pitch, clef: Clef): string {
  const natural = makePitch(pitch.letter, pitch.octave, 0);
  const anchors = clef === 'treble' ? TREBLE_SHORT_ANCHORS : BASS_SHORT_ANCHORS;
  let closest = anchors[0]!;
  let bestDist = Math.abs(natural.diatonicStep - closest.diatonicStep);
  for (const a of anchors) {
    const d = Math.abs(natural.diatonicStep - a.diatonicStep);
    if (d < bestDist) {
      bestDist = d;
      closest = a;
    }
  }
  const diff = natural.diatonicStep - closest.diatonicStep;
  const accWord = pitch.accidental === 1 ? '升半音' : pitch.accidental === -1 ? '降半音' : '';
  if (diff === 0) {
    return accWord
      ? `${closest.name} 锚点${accWord} → ${pitch.name}`
      : `锚点音 ${pitch.name}（${pitch.solfegeLabel}）`;
  }
  const dir = diff > 0 ? '往上' : '往下';
  const steps = Math.abs(diff);
  return `${closest.name} 锚点${dir} ${steps} 步${accWord} → ${pitch.name}`;
}

function formatCompactWrongHint(
  q: SightQuestion,
  feedback: WrongFeedback,
  phraseCursor: number,
): string {
  if (q.kind === 'keyboard-warmup') {
    const target = q.pitches[0]!;
    return WHITE_LANDMARK_SHORT[target.letter];
  }

  if (q.kind === 'interval' && q.pitches.length >= 2 && q.interval) {
    const [anchor, target] = q.pitches;
    return `${anchor!.label} 往上 ${q.interval.nameZh} → ${target!.name}`;
  }

  if (q.kind === 'phrase') {
    const target = q.pitches[phraseCursor] ?? q.pitches[0]!;
    return `第${phraseCursor + 1}音 · ${formatShortAnchorStep(target, q.clef)}`;
  }

  if (q.kind === 'chord') {
    const names = q.pitches.map((p) => p.label).join('-');
    return `${q.chordSymbol ?? '三和弦'} 组成音：${names}`;
  }

  const target = q.pitches[0]!;
  if (feedback.message.includes('八度不对')) {
    return `八度不对 · ${q.clef === 'treble' ? '高音按上排' : '低音按下排'} → ${target.name}`;
  }
  if (q.keySignature && q.keySignature !== 'C') {
    const keyAcc = accidentalInKey(target.letter, q.keySignature);
    if (target.accidental === 0 && keyAcc !== 0) {
      return `还原 ♮ 取消调号 → 白键 ${target.name}`;
    }
    if (target.accidental !== 0 && keyAcc === target.accidental) {
      return `${KEY_SIGNATURES[q.keySignature].nameZh}调号 → ${target.name}（${target.solfegeLabel}）`;
    }
  }
  return formatShortAnchorStep(target, q.clef);
}

function buildStaffNotes(
  question: SightQuestion,
  phase: SessionState<SightQuestion>['phase'],
  phraseCursor: number,
  collectedMidis: readonly number[],
  prefs: UserPreferences,
  lookaheadQuestions: readonly SightQuestion[] = [],
): StaffNoteInput[] {
  const isWrong = phase === 'wrong-retry';

  if (question.kind === 'interval' && question.pitches.length >= 2) {
    const anchor = question.pitches[0]!;
    const target = question.pitches[1]!;
    return [
      {
        pitches: [anchor],
        clef: 'treble',
        duration: 'quarter',
        highlight: 'default',
        label: prefs.hintLevel === 'beginner' ? anchor.label : undefined,
      },
      {
        pitches: [target],
        clef: 'treble',
        duration: 'quarter',
        highlight: isWrong ? 'wrong' : 'active',
      },
    ];
  }

  if (question.kind === 'phrase') {
    return question.pitches.map((p, idx) => ({
      pitches: [p],
      clef: 'treble',
      duration: 'quarter',
      highlight:
        idx < phraseCursor
          ? 'correct'
          : idx === phraseCursor
            ? isWrong
              ? 'wrong'
              : 'active'
            : 'default',
    }));
  }

  if (question.kind === 'chord') {
    const allCollected = collectedMidis.length >= question.targetMidis.length;
    return [
      {
        pitches: question.pitches,
        clef: 'treble',
        duration: 'half',
        highlight: isWrong ? 'wrong' : allCollected ? 'correct' : 'active',
        label:
          isWrong || allCollected
            ? question.chordSymbol
            : `${collectedMidis.length}/3 音`,
      },
    ];
  }

  const primary: StaffNoteInput = {
    pitches: question.pitches,
    clef: question.clef,
    duration: 'quarter',
    forceAccidental: question.forceAccidental,
    highlight: isWrong ? 'wrong' : 'active',
  };

  if (lookaheadQuestions.length === 0) {
    return [primary];
  }

  return [
    primary,
    ...lookaheadQuestions.map(
      (nq): StaffNoteInput => ({
        pitches: nq.pitches,
        clef: nq.clef,
        duration: 'quarter',
        forceAccidental:
          nq.keySignature === question.keySignature ? nq.forceAccidental : undefined,
        highlight: 'muted',
      }),
    ),
  ];
}
