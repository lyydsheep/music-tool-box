import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { UserPreferences } from '../../adapters/preferences';
import {
  DIRECTION_DIFFICULTIES,
  DirectionAnswer,
  DirectionDifficulty,
  DirectionEvaluation,
  DirectionQuestion,
  EAR_MODES,
  EarModeId,
  EarQuestion,
  MelodyQuestion,
  PlaybackStyle,
  QualityAnswerId,
  QualityEvaluation,
  QualityQuestion,
  QualitySubTrack,
  buildDirectionAudioEvents,
  buildMelodyAudioEvents,
  evaluateDirectionAnswer,
  evaluateMelodyStep,
  evaluateQualityAnswer,
  generateDirectionQuestion,
  generateMelodyQuestion,
  generateQualityQuestion,
} from '../../core/engine/generators/earTraining';
import { StaffNoteInput } from '../../core/engraving/staffLayout';
import { MistakeEntry } from '../../core/engine/session';
import { formatPitchLabel } from '../../core/music/pitch';
import { BraunControlStrip, LowerHardwareDeck } from '../components/HandheldShell';
import { IntervalDistanceViz } from '../components/LcdWidgets';
import { PianoKeyboard } from '../components/PianoKeyboard';
import { StaffView } from '../components/StaffView';

export interface EarTrainingPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  shutterTick?: number;
}

const SESSION_LENGTH = 10;

const SUB_MODE_LABELS: Readonly<Record<EarModeId, string>> = {
  direction: '音高方向',
  quality: '和弦音程',
  melody: '听音模弹',
};

const DIFFICULTY_SHORT_LABELS: Readonly<Record<DirectionDifficulty, string>> = {
  easy: '大跨度',
  medium: '全音',
  hard: '半音',
};

const DIFFICULTY_ORDER: readonly DirectionDifficulty[] = ['easy', 'medium', 'hard'];

const QUALITY_SWITCH_COPY: Readonly<Record<QualityAnswerId, { title: string; sub: string }>> = {
  major: { title: '大三 · 明亮', sub: '阳光开朗' },
  minor: { title: '小三 · 柔和', sub: '内敛忧伤' },
  P8: { title: '纯八度 · P8', sub: '12 半音' },
  P5: { title: '纯五度 · P5', sub: '7 半音' },
  M3: { title: '大三度 · M3', sub: '4 半音' },
  M2: { title: '大二度 · M2', sub: '2 半音' },
};

const INTERVAL_SEMITONES: Readonly<Partial<Record<QualityAnswerId, number>>> = {
  P8: 12,
  P5: 7,
  M3: 4,
  M2: 2,
};

interface EarSession {
  questionIndex: number;
  totalQuestions: number;
  answeredCount: number;
  correctCount: number;
  wrongCount: number;
  streak: number;
  bestStreak: number;
  mistakes: MistakeEntry[];
  reviewQueue: EarQuestion[];
  retryQueue: EarQuestion[];
  isMistakePractice: boolean;
  finished: boolean;
}

function createEarSession(
  totalQuestions = SESSION_LENGTH,
  isMistakePractice = false,
  reviewQueue: EarQuestion[] = [],
): EarSession {
  return {
    questionIndex: 0,
    totalQuestions,
    answeredCount: 0,
    correctCount: 0,
    wrongCount: 0,
    streak: 0,
    bestStreak: 0,
    mistakes: [],
    reviewQueue,
    retryQueue: [],
    isMistakePractice,
    finished: false,
  };
}

function recordEarResult(
  session: EarSession,
  question: EarQuestion,
  correct: boolean,
): EarSession {
  if (correct) {
    const nextStreak = session.streak + 1;
    return {
      ...session,
      answeredCount: session.answeredCount + 1,
      correctCount: session.correctCount + 1,
      streak: nextStreak,
      bestStreak: Math.max(session.bestStreak, nextStreak),
    };
  }

  const existing = session.mistakes.find((m) => m.key === question.mistakeKey);
  const mistakes = existing
    ? session.mistakes.map((m) =>
        m.key === question.mistakeKey ? { ...m, count: m.count + 1 } : m,
      )
    : [
        ...session.mistakes,
        {
          key: question.mistakeKey,
          label: question.mistakeLabel,
          count: 1,
        },
      ];

  const alreadyQueued = session.retryQueue.some((q) => q.mistakeKey === question.mistakeKey);
  return {
    ...session,
    answeredCount: session.answeredCount + 1,
    wrongCount: session.wrongCount + 1,
    streak: 0,
    mistakes,
    retryQueue: alreadyQueued ? session.retryQueue : [...session.retryQueue, question],
  };
}

function directionAnswerShortZh(answer: DirectionAnswer): string {
  if (answer === 'higher') return '更高 ↑';
  if (answer === 'lower') return '更低 ↓';
  return '相同 =';
}

function DirectionSonarSvg(props: {
  playingStep: number | null;
  isPlaying: boolean;
}) {
  const { isPlaying } = props;
  const step0 = props.playingStep === 0;
  const step1 = props.playingStep === 1;

  return (
    <svg
      width="140"
      height="102"
      viewBox="0 0 148 108"
      fill="none"
      aria-hidden="true"
      style={{ display: 'block', maxWidth: '100%', height: 'auto', flexShrink: 0 }}
    >
      {/* Outer concentric 1-bit sonar rings */}
      <circle
        cx="74"
        cy="54"
        r="48"
        stroke="#181A17"
        stroke-width={step1 ? '2.2' : '1.1'}
        stroke-dasharray={step1 ? 'none' : '4 3'}
        opacity={step1 ? '1' : '0.45'}
      />
      <circle
        cx="74"
        cy="54"
        r="35"
        stroke="#181A17"
        stroke-width={isPlaying ? '2' : '1.2'}
        stroke-dasharray={step0 ? 'none' : '3 2.5'}
        opacity={isPlaying ? '0.95' : '0.65'}
      />

      {/* Crisp 1-bit expanding pulse rings strictly while audio is playing */}
      {isPlaying && (
        <g>
          <circle cx="74" cy="54" r="22" stroke="#181A17" stroke-width="2" fill="none">
            <animate attributeName="r" values="22;36;49" dur="0.58s" repeatCount="indefinite" />
            <animate attributeName="opacity" values="1;0.75;0" dur="0.58s" repeatCount="indefinite" />
          </circle>
          <circle
            cx="74"
            cy="54"
            r="22"
            stroke="#181A17"
            stroke-width="1.5"
            stroke-dasharray="4 3"
            fill="none"
          >
            <animate
              attributeName="r"
              values="22;36;49"
              dur="0.58s"
              begin="0.29s"
              repeatCount="indefinite"
            />
            <animate
              attributeName="opacity"
              values="0.9;0.6;0"
              dur="0.58s"
              begin="0.29s"
              repeatCount="indefinite"
            />
          </circle>
        </g>
      )}

      {/* Center hub */}
      <circle
        cx="74"
        cy="54"
        r="22"
        fill={isPlaying ? '#181A17' : 'none'}
        stroke="#181A17"
        stroke-width="1.8"
      />

      {/* Radar wave arcs on left & right when sounding */}
      {isPlaying && (
        <g>
          <path
            d="M19 32 A 34 34 0 0 0 19 76"
            stroke="#181A17"
            stroke-width={step1 ? '2.4' : '1.6'}
            stroke-linecap="round"
          />
          <path
            d="M129 32 A 34 34 0 0 1 129 76"
            stroke="#181A17"
            stroke-width={step1 ? '2.4' : '1.6'}
            stroke-linecap="round"
          />
          <path
            d="M10 24 A 44 44 0 0 0 10 84"
            stroke="#181A17"
            stroke-width="1.6"
            stroke-linecap="round"
          >
            <animate
              attributeName="opacity"
              values="0.2;1;0.2"
              dur="0.48s"
              calcMode="discrete"
              repeatCount="indefinite"
            />
          </path>
          <path
            d="M138 24 A 44 44 0 0 1 138 84"
            stroke="#181A17"
            stroke-width="1.6"
            stroke-linecap="round"
          >
            <animate
              attributeName="opacity"
              values="0.2;1;0.2"
              dur="0.48s"
              calcMode="discrete"
              repeatCount="indefinite"
            />
          </path>
        </g>
      )}

      {/* Center speaker glyph (inverted when sounding) */}
      <polygon
        points="63,48.5 68.5,48.5 75.5,43 75.5,65 68.5,59.5 63,59.5"
        fill={isPlaying ? '#CAD2C0' : '#181A17'}
      />
      <path
        d="M79.5 49 C82.8 51.8 82.8 56.2 79.5 59"
        stroke={isPlaying ? '#CAD2C0' : '#181A17'}
        stroke-width="1.8"
        stroke-linecap="round"
      />
      {isPlaying && (
        <path
          d="M83.5 45.2 C88.2 49.8 88.2 58.2 83.5 62.8"
          stroke="#CAD2C0"
          stroke-width="1.7"
          stroke-linecap="round"
        />
      )}

      {/* Crisp vertical calibration tick marks */}
      <line x1="74" y1="1" x2="74" y2="6" stroke="#181A17" stroke-width="1.4" />
      <line x1="74" y1="102" x2="74" y2="107" stroke="#181A17" stroke-width="1.4" />
    </svg>
  );
}

function SonarPlayPill(props: { isPlaying: boolean }) {
  return (
    <span
      class="mono"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '4px',
        minWidth: '88px',
        fontSize: '10px',
        fontWeight: 800,
        letterSpacing: '0.04em',
        border: '1.5px solid var(--lcd-ink)',
        borderRadius: '999px',
        padding: '2px 9px',
        background: props.isPlaying ? 'var(--lcd-ink)' : 'var(--lcd-bg)',
        color: props.isPlaying ? 'var(--lcd-bg)' : 'var(--lcd-ink)',
        textShadow: props.isPlaying ? 'none' : undefined,
      }}
    >
      {props.isPlaying ? '● 播放中...' : '▶ 点击听音'}
    </span>
  );
}

function QualityWaveformSvg(props: {
  styleMode: PlaybackStyle;
  isPlaying: boolean;
  noteCount: number;
}) {
  const { isPlaying, styleMode, noteCount } = props;
  const leftBars =
    styleMode === 'block' ? [20, 38, 56, 44, 28] : [14, 24, 34, 46, 56];
  const rightBars =
    styleMode === 'block' ? [28, 44, 56, 38, 20] : [56, 46, 34, 24, 14];
  const cy = 44;

  const renderBar = (key: string, x: number, baseH: number, idx: number, filledWhenIdle: boolean) => {
    const y = cy - baseH / 2;
    const peakH = Math.min(76, baseH + 16);
    const lowH = Math.max(12, Math.round(baseH * 0.5));
    const beginSec = styleMode === 'arpeggio' ? (idx * 0.07).toFixed(2) : ((idx % 2) * 0.08).toFixed(2);
    const durSec = styleMode === 'arpeggio' ? '0.48s' : '0.40s';

    return (
      <rect
        key={key}
        x={x}
        y={y}
        width="8"
        height={baseH}
        rx="1.5"
        fill={isPlaying || filledWhenIdle ? '#181A17' : 'none'}
        stroke="#181A17"
        stroke-width="1.6"
        opacity={isPlaying ? '1' : filledWhenIdle ? '0.84' : '0.92'}
      >
        {isPlaying && (
          <>
            <animate
              attributeName="height"
              values={`${baseH};${peakH};${lowH};${baseH}`}
              dur={durSec}
              begin={`${beginSec}s`}
              repeatCount="indefinite"
            />
            <animate
              attributeName="y"
              values={`${cy - baseH / 2};${cy - peakH / 2};${cy - lowH / 2};${cy - baseH / 2}`}
              dur={durSec}
              begin={`${beginSec}s`}
              repeatCount="indefinite"
            />
          </>
        )}
      </rect>
    );
  };

  return (
    <svg
      width="236"
      height="88"
      viewBox="0 0 236 88"
      fill="none"
      aria-hidden="true"
      style={{ display: 'block', maxWidth: '100%', height: 'auto', flexShrink: 0 }}
    >
      {/* 1-bit horizontal baseline */}
      <line
        x1="4"
        y1={cy}
        x2="232"
        y2={cy}
        stroke="#181A17"
        stroke-width="1.1"
        stroke-dasharray="3 2.5"
        opacity="0.55"
      />

      {/* Left 5 waveform bars */}
      {leftBars.map((h, i) => renderBar(`l-${i}`, 10 + i * 14, h, i, false))}

      {/* Center sonar speaker circle */}
      <circle
        cx="118"
        cy={cy}
        r="32"
        stroke="#181A17"
        stroke-width={isPlaying ? '1.6' : '1.2'}
        stroke-dasharray={isPlaying ? 'none' : '3 2.5'}
        opacity={isPlaying ? '0.95' : '0.55'}
      />
      {isPlaying && (
        <circle cx="118" cy={cy} r="21" stroke="#181A17" stroke-width="1.8" fill="none">
          <animate attributeName="r" values="21;31;39" dur="0.54s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="1;0.65;0" dur="0.54s" repeatCount="indefinite" />
        </circle>
      )}
      <circle
        cx="118"
        cy={cy}
        r="21"
        fill={isPlaying ? '#181A17' : 'none'}
        stroke="#181A17"
        stroke-width="1.8"
      />
      <polygon
        points="108,39 113,39 119.5,33.5 119.5,54.5 113,49 108,49"
        fill={isPlaying ? '#CAD2C0' : '#181A17'}
      />
      <path
        d="M123.5 39.2 C126.6 41.8 126.6 46.2 123.5 48.8"
        stroke={isPlaying ? '#CAD2C0' : '#181A17'}
        stroke-width="1.7"
        stroke-linecap="round"
      />
      {isPlaying && (
        <path
          d="M127.2 35.8 C131.4 40 131.4 48 127.2 52.2"
          stroke="#CAD2C0"
          stroke-width="1.6"
          stroke-linecap="round"
        />
      )}

      {/* Right 5 waveform bars */}
      {rightBars.map((h, i) => renderBar(`r-${i}`, 162 + i * 14, h, i + 2, i < noteCount))}
    </svg>
  );
}

export function EarTrainingPage(props: EarTrainingPageProps) {
  const { prefs, onUpdatePrefs } = props;

  const [mode, setMode] = useState<EarModeId>('direction');
  const [difficulty, setDifficulty] = useState<DirectionDifficulty>('easy');
  const [qualityTrack, setQualityTrack] = useState<QualitySubTrack>('chord-color');
  const [playbackStyle, setPlaybackStyle] = useState<PlaybackStyle>('arpeggio');

  const [session, setSession] = useState<EarSession>(() => createEarSession());
  const [question, setQuestion] = useState<EarQuestion>(() => generateDirectionQuestion('easy'));
  const [hasPlayed, setHasPlayed] = useState(false);
  const [playingStep, setPlayingStep] = useState<number | null>(null);
  const [comboSweep, setComboSweep] = useState(false);

  // Direction & Quality reveal state
  const [dirReveal, setDirReveal] = useState<{
    chosen: DirectionAnswer;
    evalResult: DirectionEvaluation;
  } | null>(null);
  const [qualReveal, setQualReveal] = useState<{
    chosen: QualityAnswerId;
    evalResult: QualityEvaluation;
  } | null>(null);

  // Melody echo state
  const [melodyStep, setMelodyStep] = useState(0);
  const [melodyCompleted, setMelodyCompleted] = useState(false);
  const [melodyFeedback, setMelodyFeedback] = useState<{
    kind: 'info' | 'correct' | 'wrong';
    text: string;
  } | null>(null);
  const [melodyWrongMidi, setMelodyWrongMidi] = useState<number | null>(null);
  const [melodyFlashCorrectMidi, setMelodyFlashCorrectMidi] = useState<number | null>(null);
  const [isShaking, setIsShaking] = useState(false);

  // Synchronous refs keep rapid multi-touch / double-tap scoring immune to stale closures.
  const sessionRef = useRef<EarSession>(session);
  sessionRef.current = session;

  const melodyStateRef = useRef({
    step: 0,
    completed: false,
    hadError: false,
  });
  const questionScoredRef = useRef(false);
  const cancelPlaybackRef = useRef<(() => void) | null>(null);
  const visualTimersRef = useRef<number[]>([]);
  const flashTimerRef = useRef<number | null>(null);
  const sweepTimerRef = useRef<number | null>(null);
  const isShakingRef = useRef(false);
  const shakeTimerRef = useRef<number | null>(null);
  const shakeRafRef = useRef<number | null>(null);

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

  const triggerComboSweep = () => {
    clearSweepTimer();
    setComboSweep(true);
    sweepTimerRef.current = window.setTimeout(() => {
      setComboSweep(false);
      sweepTimerRef.current = null;
    }, 560);
  };

  const clearShake = () => {
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = null;
    }
    if (shakeRafRef.current !== null) {
      window.cancelAnimationFrame(shakeRafRef.current);
      shakeRafRef.current = null;
    }
    isShakingRef.current = false;
    setIsShaking(false);
  };

  const triggerDotsShake = () => {
    const startShake = () => {
      isShakingRef.current = true;
      setIsShaking(true);
      shakeTimerRef.current = window.setTimeout(() => {
        isShakingRef.current = false;
        setIsShaking(false);
        shakeTimerRef.current = null;
      }, 240);
    };

    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = null;
    }
    if (shakeRafRef.current !== null) {
      window.cancelAnimationFrame(shakeRafRef.current);
      shakeRafRef.current = null;
    }

    if (isShakingRef.current) {
      isShakingRef.current = false;
      setIsShaking(false);
      shakeRafRef.current = window.requestAnimationFrame(() => {
        shakeRafRef.current = null;
        startShake();
      });
    } else {
      startShake();
    }
  };

  const stopPlayback = () => {
    cancelPlaybackRef.current?.();
    cancelPlaybackRef.current = null;
    for (const id of visualTimersRef.current) {
      window.clearTimeout(id);
    }
    visualTimersRef.current = [];
    setPlayingStep((prev) => (prev === null ? prev : null));
  };

  useEffect(() => {
    audioEngine.setMuted(prefs.muted);
    if (prefs.muted) {
      stopPlayback();
    }
  }, [prefs.muted]);

  useEffect(() => {
    return () => {
      stopPlayback();
      clearFlashTimer();
      clearSweepTimer();
      clearShake();
    };
  }, []);

  const resetQuestionUi = () => {
    stopPlayback();
    clearFlashTimer();
    clearShake();
    questionScoredRef.current = false;
    melodyStateRef.current = { step: 0, completed: false, hadError: false };
    setHasPlayed(false);
    setDirReveal(null);
    setQualReveal(null);
    setMelodyStep(0);
    setMelodyCompleted(false);
    setMelodyFeedback(null);
    setMelodyWrongMidi(null);
    setMelodyFlashCorrectMidi(null);
  };

  const commitScore = (q: EarQuestion, correct: boolean) => {
    const nextSession = recordEarResult(sessionRef.current, q, correct);
    sessionRef.current = nextSession;
    setSession(nextSession);
    if (correct && nextSession.streak > 0 && nextSession.streak % 5 === 0) {
      triggerComboSweep();
      audioEngine.playClearChime();
    }
  };

  const makeNextQuestion = (
    targetMode: EarModeId,
    targetDiff: DirectionDifficulty,
    targetTrack: QualitySubTrack,
    prev?: EarQuestion,
  ): EarQuestion => {
    if (targetMode === 'direction') {
      return generateDirectionQuestion(
        targetDiff,
        Math.random,
        prev?.kind === 'direction' ? prev : undefined,
      );
    }
    if (targetMode === 'quality') {
      return generateQualityQuestion(
        targetTrack,
        Math.random,
        prev?.kind === 'quality' ? prev : undefined,
      );
    }
    return generateMelodyQuestion(
      undefined,
      Math.random,
      prev?.kind === 'melody' ? prev : undefined,
    );
  };

  const playQuestionAudio = (q: EarQuestion, styleOverride?: PlaybackStyle) => {
    stopPlayback();
    audioEngine.unlock();
    setHasPlayed(true);

    if (q.kind === 'direction') {
      const events = buildDirectionAudioEvents(q);
      cancelPlaybackRef.current = audioEngine.playSequence(events);
      setPlayingStep(0);
      visualTimersRef.current.push(
        window.setTimeout(() => setPlayingStep(1), q.gapMs),
        window.setTimeout(() => setPlayingStep(null), q.gapMs + 650),
      );
      return;
    }

    if (q.kind === 'quality') {
      const style = styleOverride ?? playbackStyle;
      const midis = q.pitches.map((p) => p.midi);
      const arpMs = style === 'arpeggio' ? 250 : 0;
      cancelPlaybackRef.current = audioEngine.playChord(midis, {
        arpeggiateMs: arpMs,
        durationSec: 1.2,
      });
      setPlayingStep(0);
      const totalMs = style === 'arpeggio' ? arpMs * midis.length + 550 : 850;
      visualTimersRef.current.push(window.setTimeout(() => setPlayingStep(null), totalMs));
      return;
    }

    const events = buildMelodyAudioEvents(q);
    cancelPlaybackRef.current = audioEngine.playSequence(events);
    q.notes.forEach((_, idx) => {
      visualTimersRef.current.push(
        window.setTimeout(() => setPlayingStep(idx), idx * q.stepGapMs),
      );
    });
    visualTimersRef.current.push(
      window.setTimeout(() => setPlayingStep(null), q.notes.length * q.stepGapMs + 450),
    );
  };

  const startFreshSession = (
    nextMode: EarModeId,
    nextDiff = difficulty,
    nextTrack = qualityTrack,
  ) => {
    resetQuestionUi();
    const fresh = createEarSession();
    sessionRef.current = fresh;
    setMode(nextMode);
    setDifficulty(nextDiff);
    setQualityTrack(nextTrack);
    setSession(fresh);
    const nextQ = makeNextQuestion(nextMode, nextDiff, nextTrack);
    setQuestion(nextQ);
  };

  const handleModeSelect = (nextMode: EarModeId) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    startFreshSession(nextMode);
  };

  const handleDifficultySelect = (nextDiff: DirectionDifficulty) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    startFreshSession('direction', nextDiff, qualityTrack);
  };

  const handleQualityTrackSelect = (nextTrack: QualitySubTrack) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    startFreshSession('quality', difficulty, nextTrack);
  };

  const handlePlaybackStyleSelect = (nextStyle: PlaybackStyle) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    stopPlayback();
    setPlaybackStyle(nextStyle);
    if (question.kind === 'quality' && (hasPlayed || qualReveal !== null) && !prefs.muted) {
      playQuestionAudio(question, nextStyle);
    }
  };

  const handleDirectionAnswer = (answer: DirectionAnswer) => {
    if (
      sessionRef.current.finished ||
      question.kind !== 'direction' ||
      dirReveal !== null ||
      questionScoredRef.current
    ) {
      return;
    }
    questionScoredRef.current = true;
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    const evalResult = evaluateDirectionAnswer(question, answer);
    triggerHaptic(evalResult.correct ? 'success' : 'error');
    setDirReveal({ chosen: answer, evalResult });
    commitScore(question, evalResult.correct);
  };

  const handleQualityAnswer = (answer: QualityAnswerId) => {
    if (
      sessionRef.current.finished ||
      question.kind !== 'quality' ||
      qualReveal !== null ||
      questionScoredRef.current
    ) {
      return;
    }
    questionScoredRef.current = true;
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    const evalResult = evaluateQualityAnswer(question, answer);
    triggerHaptic(evalResult.correct ? 'success' : 'error');
    setQualReveal({ chosen: answer, evalResult });
    commitScore(question, evalResult.correct);
  };

  const handleMelodyKeyPress = (midi: number) => {
    stopPlayback();
    audioEngine.unlock();
    audioEngine.playNote(midi, { durationSec: 0.65, mechanicalClick: true });
    const ms = melodyStateRef.current;
    if (sessionRef.current.finished || question.kind !== 'melody' || ms.completed) return;

    const currentIdx = ms.step;
    const stepResult = evaluateMelodyStep(question, currentIdx, midi);
    clearFlashTimer();

    if (stepResult.correct) {
      triggerHaptic('success');
      ms.step = stepResult.nextIndex;
      setMelodyWrongMidi(null);
      setMelodyFlashCorrectMidi(midi);
      setMelodyStep(stepResult.nextIndex);

      const feedbackText = stepResult.completed
        ? `完成 · ${question.notes.map((n) => n.name).join(' → ')}`
        : `第 ${currentIdx + 1} 音 ${stepResult.expectedPitch.label}(${stepResult.expectedPitch.solfege}) 正确`;
      setMelodyFeedback({ kind: 'correct', text: feedbackText });

      flashTimerRef.current = window.setTimeout(() => {
        setMelodyFlashCorrectMidi(null);
        flashTimerRef.current = null;
      }, 360);

      if (stepResult.completed && !questionScoredRef.current) {
        ms.completed = true;
        questionScoredRef.current = true;
        const cleanPass = !ms.hadError;
        setMelodyCompleted(true);
        commitScore(question, cleanPass);
      }
    } else {
      triggerHaptic('error');
      ms.hadError = true;
      setMelodyWrongMidi(midi);
      setMelodyFlashCorrectMidi(null);
      triggerDotsShake();

      let wrongText: string;
      if (currentIdx === 0) {
        wrongText = `起点音为 ${question.startNote.name}(${question.startNote.solfege}) · 找橙点键`;
      } else if (midi < stepResult.expectedPitch.midi) {
        wrongText = '偏低 · 往右找更高的白键';
      } else {
        wrongText = '偏高 · 往左找更低的白键';
      }
      setMelodyFeedback({ kind: 'wrong', text: wrongText });

      flashTimerRef.current = window.setTimeout(() => {
        setMelodyWrongMidi(null);
        flashTimerRef.current = null;
      }, 420);
    }
  };

  const handleAdvanceNext = () => {
    const cur = sessionRef.current;
    if (cur.finished) return;
    triggerHaptic('tap');
    const nextIdx = cur.questionIndex + 1;
    if (nextIdx >= cur.totalQuestions) {
      stopPlayback();
      const finishedSession: EarSession = { ...cur, finished: true };
      sessionRef.current = finishedSession;
      setSession(finishedSession);
      triggerComboSweep();
      audioEngine.playClearChime();
      return;
    }

    // Mistake review pulls strictly from immutable reviewQueue (never retryQueue) so it never loops.
    const nextQ =
      cur.isMistakePractice && cur.reviewQueue[nextIdx]
        ? cur.reviewQueue[nextIdx]!
        : makeNextQuestion(mode, difficulty, qualityTrack, question);

    resetQuestionUi();
    const advanced: EarSession = { ...cur, questionIndex: nextIdx };
    sessionRef.current = advanced;
    setSession(advanced);
    setQuestion(nextQ);
    if (!prefs.muted) {
      playQuestionAudio(nextQ);
    }
  };

  const handleStartMistakeReview = () => {
    const cur = sessionRef.current;
    if (cur.retryQueue.length === 0) return;
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    const queue = [...cur.retryQueue];
    const first = queue[0]!;
    resetQuestionUi();
    const reviewSession = createEarSession(queue.length, true, queue);
    sessionRef.current = reviewSession;
    setSession(reviewSession);
    setQuestion(first);
    if (!prefs.muted) {
      playQuestionAudio(first);
    }
  };

  const handleRockerMinus = () => {
    if (mode === 'direction') {
      const idx = DIFFICULTY_ORDER.indexOf(difficulty);
      const next = DIFFICULTY_ORDER[Math.max(0, idx - 1)]!;
      if (next !== difficulty) startFreshSession('direction', next, qualityTrack);
      return;
    }
    if (mode === 'quality') {
      stopPlayback();
      setPlaybackStyle('block');
      if (question.kind === 'quality' && !sessionRef.current.finished && !prefs.muted) {
        playQuestionAudio(question, 'block');
      }
      return;
    }
    // Melody: − replays the melody
    if (!sessionRef.current.finished) {
      playQuestionAudio(question);
    }
  };

  const handleRockerPlus = () => {
    if (mode === 'direction') {
      const idx = DIFFICULTY_ORDER.indexOf(difficulty);
      const next = DIFFICULTY_ORDER[Math.min(DIFFICULTY_ORDER.length - 1, idx + 1)]!;
      if (next !== difficulty) startFreshSession('direction', next, qualityTrack);
      return;
    }
    if (mode === 'quality') {
      stopPlayback();
      setPlaybackStyle('arpeggio');
      if (question.kind === 'quality' && !sessionRef.current.finished && !prefs.muted) {
        playQuestionAudio(question, 'arpeggio');
      }
      return;
    }
    // Melody: + advances only once completed (never silently skips an unanswered phrase)
    if (sessionRef.current.finished) {
      startFreshSession('melody');
    } else if (melodyStateRef.current.completed) {
      handleAdvanceNext();
    } else {
      setMelodyFeedback({ kind: 'info', text: '请先弹完当前短句' });
    }
  };

  const accuracyPct =
    session.answeredCount > 0
      ? Math.round((session.correctCount / session.answeredCount) * 100)
      : 100;

  const activeMeta = EAR_MODES.find((m) => m.id === mode) ?? EAR_MODES[0]!;
  const isLastQuestion = session.questionIndex + 1 >= session.totalQuestions;
  const currentNum = String(
    Math.min(session.questionIndex + 1, session.totalQuestions),
  ).padStart(2, '0');
  const totalNum = String(session.totalQuestions).padStart(2, '0');

  const isQuestionAnswered =
    (question.kind === 'direction' && dirReveal !== null) ||
    (question.kind === 'quality' && qualReveal !== null) ||
    (question.kind === 'melody' && melodyCompleted);

  const rockerLabel =
    mode === 'direction'
      ? '难度 − / +'
      : mode === 'quality'
        ? '柱 / 琶'
        : '重听 / 下一题';

  const actionLabel = session.finished
    ? '再来一局'
    : isQuestionAnswered
      ? isLastQuestion
        ? '查看结算'
        : '下一题'
      : playingStep !== null
        ? '播放中'
        : hasPlayed
          ? '重听'
          : '播放题目';

  const handleOrangeAction = () => {
    if (sessionRef.current.finished) {
      startFreshSession(mode);
      return;
    }
    if (isQuestionAnswered) {
      handleAdvanceNext();
      return;
    }
    playQuestionAudio(question);
  };

  const renderDirectionLcd = (q: DirectionQuestion) => {
    const vizTitle =
      q.expected === 'higher'
        ? '上行 · 第二音更高'
        : q.expected === 'lower'
          ? '下行 · 第二音更低'
          : '同音';
    const vizSubtitle = dirReveal
      ? dirReveal.evalResult.correct
        ? '答对了'
        : '答错了'
      : undefined;
    const footerTakeaway = dirReveal
      ? !dirReveal.evalResult.correct
        ? `你选 ${directionAnswerShortZh(dirReveal.chosen)}`
        : q.expected === 'higher'
          ? '音高向右上升'
          : q.expected === 'lower'
            ? '音高向左下降'
            : '两音落在同一键'
      : '';

    return (
      <Fragment>
        <div class="row-between" style={{ gap: '6px' }}>
          <span class="mono" style={{ fontSize: '10px', fontWeight: 700, opacity: 0.78 }}>
            跨度档位
          </span>
          <div style={{ display: 'flex', gap: '4px' }}>
            {DIRECTION_DIFFICULTIES.map((spec) => (
              <button
                key={spec.id}
                type="button"
                data-testid={`ear-diff-${spec.id}`}
                class={`lcd-btn ${difficulty === spec.id ? 'active' : ''}`}
                style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10.5px' }}
                onClick={() => handleDifficultySelect(spec.id)}
              >
                {DIFFICULTY_SHORT_LABELS[spec.id]}
              </button>
            ))}
          </div>
        </div>

        {dirReveal ? (
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-start',
              paddingTop: 'clamp(6px, 2dvh, 18px)',
              gap: '10px',
            }}
          >
            <div class="row-between" style={{ gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0 }}>
                <span
                  class={playingStep === 0 ? 'lcd-inv-tag mono tnum' : 'mono tnum'}
                  style={
                    playingStep === 0
                      ? { fontSize: '10.5px', padding: '1px 5px' }
                      : {
                          fontSize: '10.5px',
                          fontWeight: 800,
                          border: '1px solid var(--lcd-ink)',
                          borderRadius: '2px',
                          padding: '1px 5px',
                        }
                  }
                >
                  01 {q.first.solfegeLabel}
                </span>
                <span class="mono" style={{ fontSize: '11px', fontWeight: 800 }}>
                  {q.expected === 'higher' ? '↗' : q.expected === 'lower' ? '↘' : '='}
                </span>
                <span
                  class={playingStep === 1 ? 'lcd-inv-tag mono tnum' : 'mono tnum'}
                  style={
                    playingStep === 1
                      ? { fontSize: '10.5px', padding: '1px 5px' }
                      : {
                          fontSize: '10.5px',
                          fontWeight: 800,
                          border: '1px solid var(--lcd-ink)',
                          borderRadius: '2px',
                          padding: '1px 5px',
                        }
                  }
                >
                  02 {q.second.solfegeLabel}
                </span>
              </div>
              <button
                type="button"
                class="lcd-btn"
                aria-label="重听两音对比"
                style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10px' }}
                onClick={() => {
                  audioEngine.playMechanicalClick('switch');
                  playQuestionAudio(q);
                }}
              >
                ♪ 重听
              </button>
            </div>

            <IntervalDistanceViz
              fromMidi={q.first.midi}
              toMidi={q.second.midi}
              guessMidi={null}
              title={vizTitle}
              subtitle={vizSubtitle}
            />
          </div>
        ) : (
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '6px',
              padding: '2px 2px',
            }}
          >
            {/* Left slot: Note 01 */}
            <div
              style={{
                flex: '1',
                minWidth: 0,
                border: '1.5px solid var(--lcd-ink)',
                borderRadius: '3px',
                padding: '6px 3px',
                textAlign: 'center',
                background: playingStep === 0 ? 'var(--lcd-ink)' : 'transparent',
                color: playingStep === 0 ? 'var(--lcd-bg)' : 'var(--lcd-ink)',
                textShadow: playingStep === 0 ? 'none' : undefined,
              }}
            >
              <div class="mono" style={{ fontSize: '9px', fontWeight: 700, opacity: 0.78 }}>
                NOTE 01
              </div>
              <div class="mono tnum" style={{ fontSize: '15px', fontWeight: 800, marginTop: '2px' }}>
                {playingStep === 0 ? '♪' : '··'}
              </div>
            </div>

            {/* Center tappable 1-bit sonar */}
            <button
              type="button"
              aria-label="播放两音对比"
              onClick={() => {
                audioEngine.playMechanicalClick('switch');
                playQuestionAudio(q);
              }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
                padding: '2px',
                flexShrink: 0,
              }}
            >
              <DirectionSonarSvg playingStep={playingStep} isPlaying={playingStep !== null} />
              <SonarPlayPill isPlaying={playingStep !== null} />
            </button>

            {/* Right slot: Note 02 */}
            <div
              style={{
                flex: '1',
                minWidth: 0,
                border: '1.5px solid var(--lcd-ink)',
                borderRadius: '3px',
                padding: '6px 3px',
                textAlign: 'center',
                background: playingStep === 1 ? 'var(--lcd-ink)' : 'transparent',
                color: playingStep === 1 ? 'var(--lcd-bg)' : 'var(--lcd-ink)',
                textShadow: playingStep === 1 ? 'none' : undefined,
              }}
            >
              <div class="mono" style={{ fontSize: '9px', fontWeight: 700, opacity: 0.78 }}>
                NOTE 02
              </div>
              <div class="mono tnum" style={{ fontSize: '15px', fontWeight: 800, marginTop: '2px' }}>
                {playingStep === 1 ? '♪' : '··'}
              </div>
            </div>
          </div>
        )}

        <div class="lcd-footer">
          {dirReveal ? (
            <Fragment>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                <span class="lcd-inv-tag">
                  {dirReveal.evalResult.correct
                    ? '✓ 正确'
                    : `✗ 正解 ${directionAnswerShortZh(q.expected)}`}
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {footerTakeaway}
                </span>
              </div>
              <button
                type="button"
                data-testid="ear-next-btn"
                class="lcd-btn active"
                onClick={handleAdvanceNext}
              >
                {isLastQuestion ? '查看结算' : '下一题'}
              </button>
            </Fragment>
          ) : (
            <Fragment>
              <span>
                {playingStep !== null
                  ? `发声中 · NOTE 0${playingStep + 1}`
                  : hasPlayed
                    ? '听第二音相对第一音的高低'
                    : '点按声呐或橙键发声'}
              </span>
              <span class="mono" style={{ fontSize: '10px', opacity: 0.78 }}>
                {DIFFICULTY_SHORT_LABELS[difficulty]}
              </span>
            </Fragment>
          )}
        </div>
      </Fragment>
    );
  };

  const renderQualityLcd = (q: QualityQuestion) => {
    const expectedMeta = q.choices.find((c) => c.id === q.expected) ?? q.choices[0]!;
    const exactNotes = q.pitches.map((p) => p.name).join(' · ');
    const rootMidi = q.pitches[0]?.midi ?? q.root.midi;

    let qualVizFromMidi = rootMidi;
    let qualVizToMidi = q.pitches[1]?.midi ?? rootMidi;
    let qualVizExtraTargetMidis: number[] = [];
    let qualVizGuessMidi: number | null = null;
    let qualVizTitle = expectedMeta.shortLabel;
    let qualVizSubtitle: string | undefined = undefined;

    if (qualReveal) {
      const isCorrect = qualReveal.evalResult.correct;
      if (q.subTrack === 'interval-ear') {
        const targetTopMidi =
          q.pitches[1]?.midi ?? rootMidi + (INTERVAL_SEMITONES[q.expected] ?? 0);
        const guessedSemitones = INTERVAL_SEMITONES[qualReveal.chosen];
        const chosenMeta = q.choices.find((c) => c.id === qualReveal.chosen);
        qualVizFromMidi = rootMidi;
        qualVizToMidi = targetTopMidi;
        qualVizExtraTargetMidis = [];
        qualVizGuessMidi =
          !isCorrect && guessedSemitones !== undefined ? rootMidi + guessedSemitones : null;
        qualVizTitle = `${expectedMeta.shortLabel} (${q.expected})`;
        qualVizSubtitle = isCorrect
          ? '答对了'
          : `你选 ${chosenMeta?.shortLabel ?? qualReveal.chosen}`;
      } else {
        const isExpectedMajor = q.expected === 'major';
        const guessedMajor = qualReveal.chosen === 'major';
        qualVizFromMidi = rootMidi;
        qualVizToMidi = q.pitches[1]?.midi ?? rootMidi + (isExpectedMajor ? 4 : 3);
        qualVizExtraTargetMidis = q.pitches.slice(2).map((p) => p.midi);
        qualVizGuessMidi = !isCorrect ? rootMidi + (guessedMajor ? 4 : 3) : null;
        qualVizTitle = isExpectedMajor ? '大三和弦' : '小三和弦';
        qualVizSubtitle = isCorrect
          ? isExpectedMajor
            ? '三音定色彩 · 明亮'
            : '三音定色彩 · 柔和'
          : guessedMajor
            ? '你选 大三和弦'
            : '你选 小三和弦';
      }
    }

    return (
      <Fragment>
        <div class="row-between" style={{ gap: '4px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: '4px' }} role="tablist" aria-label="听辨子项">
            <button
              type="button"
              data-testid="ear-track-chord-color"
              class={`lcd-btn ${qualityTrack === 'chord-color' ? 'active' : ''}`}
              style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10.5px' }}
              onClick={() => handleQualityTrackSelect('chord-color')}
            >
              和弦色彩
            </button>
            <button
              type="button"
              data-testid="ear-track-interval-ear"
              class={`lcd-btn ${qualityTrack === 'interval-ear' ? 'active' : ''}`}
              style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10.5px' }}
              onClick={() => handleQualityTrackSelect('interval-ear')}
            >
              基础音程
            </button>
          </div>

          <div style={{ display: 'flex', gap: '4px' }} role="group" aria-label="弹奏方式">
            <button
              type="button"
              data-testid="ear-style-block"
              class={`lcd-btn ${playbackStyle === 'block' ? 'active' : ''}`}
              style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10.5px' }}
              onClick={() => handlePlaybackStyleSelect('block')}
            >
              柱式
            </button>
            <button
              type="button"
              data-testid="ear-style-arpeggio"
              class={`lcd-btn ${playbackStyle === 'arpeggio' ? 'active' : ''}`}
              style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10.5px' }}
              onClick={() => handlePlaybackStyleSelect('arpeggio')}
            >
              琶音
            </button>
          </div>
        </div>

        {qualReveal ? (
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-start',
              paddingTop: 'clamp(4px, 1.8dvh, 16px)',
              gap: '8px',
            }}
          >
            <div class="row-between" style={{ gap: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                <span class="lcd-inv-tag">
                  {qualReveal.evalResult.correct ? '✓ 正确' : '✗ 错题'}
                </span>
                <span
                  class="mono tnum"
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {exactNotes}
                </span>
              </div>
              <button
                type="button"
                class="lcd-btn"
                aria-label="重听当前音程或和弦"
                style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10px', flexShrink: 0 }}
                onClick={() => {
                  audioEngine.playMechanicalClick('switch');
                  playQuestionAudio(q);
                }}
              >
                ♪ 重听
              </button>
            </div>

            <IntervalDistanceViz
              fromMidi={qualVizFromMidi}
              toMidi={qualVizToMidi}
              extraTargetMidis={qualVizExtraTargetMidis}
              guessMidi={qualVizGuessMidi}
              title={qualVizTitle}
              subtitle={qualVizSubtitle}
            />

            <div
              class="lcd-dither-box"
              style={{
                padding: '5px 7px',
                fontSize: '10.5px',
                fontWeight: 700,
                lineHeight: 1.35,
              }}
            >
              {expectedMeta.moodZh}
            </div>
          </div>
        ) : (
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            <button
              type="button"
              aria-label="播放当前音程或和弦"
              onClick={() => {
                audioEngine.playMechanicalClick('switch');
                playQuestionAudio(q);
              }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '2px',
              }}
            >
              <QualityWaveformSvg
                styleMode={playbackStyle}
                isPlaying={playingStep !== null}
                noteCount={q.pitches.length}
              />
              <SonarPlayPill isPlaying={playingStep !== null} />
            </button>

            <div style={{ fontSize: '11px', fontWeight: 700, textAlign: 'center', opacity: 0.85 }}>
              {q.subTrack === 'chord-color'
                ? '听辨色彩：大三和弦（明亮）或小三和弦（柔和）'
                : '听辨音程：纯八 / 纯五 / 大三 / 大二度'}
            </div>
          </div>
        )}

        <div class="lcd-footer">
          {qualReveal ? (
            <Fragment>
              <span
                class="mono"
                style={{
                  fontSize: '10.5px',
                  fontWeight: 800,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {qualReveal.evalResult.correct ? '✓' : '正解'} {expectedMeta.shortLabel} ·{' '}
                {playbackStyle === 'block' ? '柱式' : '琶音'}
              </span>
              <button
                type="button"
                data-testid="ear-next-btn"
                class="lcd-btn active"
                onClick={handleAdvanceNext}
              >
                {isLastQuestion ? '查看结算' : '下一题'}
              </button>
            </Fragment>
          ) : (
            <Fragment>
              <span>
                {playingStep !== null
                  ? `播放中 · ${playbackStyle === 'block' ? '柱式同时' : '分解琶音'}`
                  : '点按声波或橙键播放 · 下方开关作答'}
              </span>
              <span class="mono" style={{ fontSize: '10px', opacity: 0.78 }}>
                {playbackStyle === 'block' ? 'BLOCK' : 'ARP'}
              </span>
            </Fragment>
          )}
        </div>
      </Fragment>
    );
  };

  const renderMelodyLcd = (q: MelodyQuestion) => {
    const startLbl = formatPitchLabel(q.startNote, prefs.displayMode);
    const enteredCount = melodyCompleted ? q.notes.length : melodyStep;

    const staffNotes: StaffNoteInput[] = q.notes.map((pitch, idx) => {
      if (melodyCompleted || idx < enteredCount || idx === 0) {
        const lbl = formatPitchLabel(pitch, prefs.displayMode);
        return {
          pitches: [pitch],
          clef: 'treble',
          duration: 'quarter',
          highlight: melodyCompleted || idx < enteredCount ? 'correct' : 'active',
          label: lbl.secondary ? `${lbl.primary}/${lbl.secondary}` : lbl.primary,
        };
      }
      return {
        pitches: [],
        clef: 'treble',
        isPlaceholder: true,
        duration: 'quarter',
        highlight: idx === enteredCount ? 'active' : 'muted',
      };
    });

    return (
      <Fragment>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <div class="row-between" style={{ gap: '6px' }}>
            <div
              data-testid="ear-melody-start-badge"
              class="lcd-inv-tag mono"
              style={{ fontSize: '10.5px' }}
            >
              <span>● 起点</span>
              <span>
                {q.startNote.name} ({startLbl.secondary ?? q.startNote.solfege})
              </span>
            </div>
            <span class="mono tnum" style={{ fontSize: '10.5px', fontWeight: 800 }}>
              {melodyCompleted
                ? `CLEAR · ${q.notes.length}/${q.notes.length}`
                : `STEP ${Math.min(melodyStep + 1, q.notes.length)}/${q.notes.length}`}
            </span>
          </div>

          {/* Compact 1-bit progress dots — constant size so zero layout jump & .ear-shake plays smoothly */}
          <div
            data-testid="ear-melody-dots"
            class={isShaking ? 'ear-shake' : undefined}
            style={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              gap: '12px',
              padding: '1px 0',
            }}
          >
            {q.notes.map((pitch, idx) => {
              const done = idx < melodyStep || melodyCompleted;
              const isCurrent = !melodyCompleted && idx === melodyStep;
              const isSounding = playingStep === idx;

              return (
                <div
                  key={`${q.id}-dot-${idx}`}
                  data-testid={`ear-melody-dot-${idx}`}
                  data-status={done ? 'done' : isCurrent ? 'current' : 'pending'}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <div
                    class="mono tnum"
                    style={{
                      width: '26px',
                      height: '26px',
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 800,
                      fontSize: '11px',
                      border: `${isCurrent || isSounding ? '2px' : '1.5px'} ${
                        done || isCurrent || isSounding ? 'solid' : 'dashed'
                      } var(--lcd-ink)`,
                      background: done || isSounding ? 'var(--lcd-ink)' : 'transparent',
                      color: done || isSounding ? 'var(--lcd-bg)' : 'var(--lcd-ink)',
                      textShadow: done || isSounding ? 'none' : undefined,
                      transform: isSounding ? 'scale(1.1)' : 'scale(1)',
                      transition: 'transform 0.1s',
                    }}
                  >
                    {done ? pitch.label : idx === 0 ? pitch.label : idx + 1}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Persistent treble staff frame from step 0 through completion (zero spoilers, zero layout jump) */}
        <div
          data-testid="ear-melody-staff"
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: '1.5px solid var(--lcd-ink)',
            borderRadius: '3px',
            padding: '2px 4px',
            background: 'rgba(24, 26, 23, 0.04)',
            overflow: 'hidden',
          }}
        >
          <StaffView
            mode="treble"
            width={286}
            height={146}
            maxHeight={148}
            showAnchorGuides={true}
            ariaLabel="模弹旋律五线谱"
            notes={staffNotes}
          />
        </div>

        <div class="lcd-footer" style={{ minHeight: '32px' }}>
          {melodyCompleted ? (
            <Fragment>
              <span class="mono" style={{ fontSize: '11px', fontWeight: 800 }}>
                ✓ {q.notes.map((n) => n.label).join(' → ')}
              </span>
              <button
                type="button"
                data-testid="ear-next-btn"
                class="lcd-btn active"
                onClick={handleAdvanceNext}
              >
                {isLastQuestion ? '查看结算' : '下一题'}
              </button>
            </Fragment>
          ) : (
            <Fragment>
              <span
                style={{
                  fontSize: '10.5px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {melodyFeedback
                  ? melodyFeedback.text
                  : '题目 C4–G4 · 橙点为起点，按下方琴键逐音弹出'}
              </span>
            </Fragment>
          )}
        </div>
      </Fragment>
    );
  };

  const renderSummaryLcd = () => {
    return (
      <div
        data-testid="ear-summary-card"
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}
      >
        <div class="row-between">
          <span class="lcd-inv-tag">
            {session.isMistakePractice ? '错题复训结算' : '本轮成绩单'}
          </span>
          <span class="mono" style={{ fontSize: '10.5px', fontWeight: 800 }}>
            {activeMeta.shortTitle} · CLEAR
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '6px',
          }}
        >
          {[
            { label: '正确率', value: `${accuracyPct}%` },
            { label: '答对', value: `${session.correctCount}/${session.totalQuestions}` },
            { label: '最高连击', value: `×${session.bestStreak}` },
          ].map((stat) => (
            <div
              key={stat.label}
              style={{
                border: '1.5px solid var(--lcd-ink)',
                borderRadius: '3px',
                padding: '6px 4px',
                textAlign: 'center',
              }}
            >
              <div class="mono tnum" style={{ fontSize: '16px', fontWeight: 800, lineHeight: 1.1 }}>
                {stat.value}
              </div>
              <div style={{ fontSize: '9.5px', fontWeight: 700, opacity: 0.78, marginTop: '2px' }}>
                {stat.label}
              </div>
            </div>
          ))}
        </div>

        <div class="lcd-dither-box" style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '3px' }}>
          {session.mistakes.length > 0 ? (
            <Fragment>
              <div class="mono" style={{ fontSize: '10px', fontWeight: 800 }}>
                易混错题记录
              </div>
              {session.mistakes.slice(0, 3).map((m) => (
                <div key={m.key} class="row-between" style={{ fontSize: '11px', fontWeight: 700 }}>
                  <span
                    style={{
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {m.label}
                  </span>
                  <span class="mono tnum">×{m.count}</span>
                </div>
              ))}
            </Fragment>
          ) : (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '12px',
              }}
            >
              ★ 全对通关 · 听觉雷达满分
            </div>
          )}
        </div>

        <div class="lcd-footer">
          {session.retryQueue.length > 0 ? (
            <button
              type="button"
              class="lcd-btn"
              onClick={handleStartMistakeReview}
            >
              重练错题 ({session.retryQueue.length})
            </button>
          ) : (
            <span class="mono" style={{ fontSize: '10px', opacity: 0.75 }}>
              READY FOR NEXT ROUND
            </span>
          )}
          <button
            type="button"
            data-testid="ear-restart-btn"
            class="lcd-btn active"
            onClick={() => {
              audioEngine.playMechanicalClick('switch');
              startFreshSession(mode);
            }}
          >
            再来一局
          </button>
        </div>
      </div>
    );
  };

  const renderLowerDeck = () => {
    if (mode === 'direction') {
      const options: ReadonlyArray<{ id: DirectionAnswer; main: string; sub: string }> = [
        { id: 'higher', main: '高 ↑', sub: '第二音更高' },
        { id: 'same', main: '同 =', sub: '两音等高' },
        { id: 'lower', main: '低 ↓', sub: '第二音更低' },
      ];
      return (
        <LowerHardwareDeck
          leftLabel="MOD-C · BRAUN ACTION SWITCHES"
          rightLabel={dirReveal ? (dirReveal.evalResult.correct ? 'PASS' : 'MISS') : 'PITCH COMPARE'}
        >
          <div class="pk-switch-grid">
            {options.map((opt) => {
              const isChosen = dirReveal?.chosen === opt.id;
              const isExpected = dirReveal?.evalResult.expected === opt.id;
              const stateCls = dirReveal
                ? isExpected
                  ? 'correct'
                  : isChosen
                    ? 'wrong'
                    : ''
                : '';
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`ear-ans-${opt.id}`}
                  disabled={dirReveal !== null || session.finished}
                  class={`pk-hw-switch ${stateCls}`}
                  style={{
                    opacity:
                      session.finished || (dirReveal !== null && !isExpected && !isChosen)
                        ? 0.45
                        : 1,
                  }}
                  onClick={() => handleDirectionAnswer(opt.id)}
                >
                  <span style={{ fontSize: '19px', fontWeight: 900, letterSpacing: '0.02em' }}>
                    {opt.main}
                  </span>
                  <span style={{ fontSize: '10.5px', fontWeight: 700, opacity: 0.68 }}>
                    {opt.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </LowerHardwareDeck>
      );
    }

    if (mode === 'quality' && question.kind === 'quality') {
      const isChordTrack = question.choices.length === 2;
      return (
        <LowerHardwareDeck
          leftLabel="MOD-C · BRAUN ACTION SWITCHES"
          rightLabel={isChordTrack ? 'CHORD COLOR' : 'INTERVAL ID'}
        >
          <div class={`pk-switch-grid ${isChordTrack ? 'cols-2' : 'cols-4'}`}>
            {question.choices.map((choice) => {
              const isChosen = qualReveal?.chosen === choice.id;
              const isExpected = qualReveal?.evalResult.expected === choice.id;
              const stateCls = qualReveal
                ? isExpected
                  ? 'correct'
                  : isChosen
                    ? 'wrong'
                    : ''
                : '';
              const copy = QUALITY_SWITCH_COPY[choice.id];
              return (
                <button
                  key={choice.id}
                  type="button"
                  data-testid={`ear-choice-${choice.id}`}
                  disabled={qualReveal !== null || session.finished}
                  class={`pk-hw-switch ${stateCls}`}
                  style={{
                    opacity:
                      session.finished || (qualReveal !== null && !isExpected && !isChosen)
                        ? 0.45
                        : 1,
                  }}
                  onClick={() => handleQualityAnswer(choice.id)}
                >
                  <span style={{ fontSize: isChordTrack ? '16px' : '14px', fontWeight: 900 }}>
                    {copy.title}
                  </span>
                  <span class="mono" style={{ fontSize: '10.5px', fontWeight: 700, opacity: 0.68 }}>
                    {copy.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </LowerHardwareDeck>
      );
    }

    // Melody echo -> MOD-A Mechanical Keybed
    const melodyQ = question.kind === 'melody' ? question : null;
    const dotMidis =
      melodyQ && !melodyCompleted && !session.finished ? [melodyQ.startNote.midi] : [];
    const correctMidis =
      melodyQ && melodyCompleted
        ? Array.from(new Set(melodyQ.notes.map((n) => n.midi)))
        : melodyFlashCorrectMidi !== null
          ? [melodyFlashCorrectMidi]
          : [];
    const wrongMidis = melodyWrongMidi !== null ? [melodyWrongMidi] : [];
    const preferFlat = melodyQ ? melodyQ.notes.some((n) => n.accidental === -1) : false;

    return (
      <LowerHardwareDeck leftLabel="MOD-A · MECHANICAL KEYBED" rightLabel="C4–C5 · 8 KEYS">
        <PianoKeyboard
          startMidi={60}
          whiteKeyCount={8}
          preferFlat={preferFlat}
          displayMode={prefs.displayMode}
          hintLevel={prefs.hintLevel}
          dotMidis={dotMidis}
          correctMidis={correctMidis}
          wrongMidis={wrongMidis}
          onPress={handleMelodyKeyPress}
        />
      </LowerHardwareDeck>
    );
  };

  return (
    <Fragment>
      {/* Zone 2: Stepped Dark Bezel Well + 1-Bit Sharp Reflective LCD */}
      <section class="pk-screen-well">
        <div class="pk-bezel-bar">
          <span>SHARP MEMORY LCD · 1-BIT</span>
          <span>EAR SONAR</span>
        </div>

        <div class="pk-lcd">
          {props.shutterTick ? <div key={props.shutterTick} class="pk-lcd-shutter" /> : null}

          <div class="lcd-statusbar">
            <div class="lcd-subtabs" role="tablist" aria-label="听觉训练模式">
              {EAR_MODES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={mode === item.id}
                  data-testid={`ear-sub-${item.id}`}
                  class={`lcd-btn ${mode === item.id ? 'active' : ''}`}
                  style={{ minHeight: '22px', padding: '1px 6px', fontSize: '10.5px' }}
                  onClick={() => handleModeSelect(item.id)}
                >
                  {SUB_MODE_LABELS[item.id]}
                </button>
              ))}
            </div>
            <span class="mono tnum" style={{ flexShrink: 0, fontSize: '11px' }}>
              {session.finished ? 'DONE' : `${currentNum}/${totalNum}`}
            </span>
          </div>

          {prefs.muted && (
            <div
              data-testid="ear-mute-banner"
              role="alert"
              style={{
                background: 'var(--lcd-ink)',
                color: 'var(--lcd-bg)',
                borderRadius: '3px',
                padding: '4px 8px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                textShadow: 'none',
              }}
            >
              <button
                type="button"
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '11px',
                  fontWeight: 800,
                  color: 'var(--lcd-bg)',
                }}
                onClick={() => {
                  audioEngine.setMuted(false);
                  audioEngine.unlock();
                  audioEngine.playMechanicalClick('switch');
                  onUpdatePrefs({ muted: false });
                }}
              >
                <span>静音中 · 点击开启声音</span>
                <span class="mono">[ON]</span>
              </button>
            </div>
          )}

          {session.finished ? (
            renderSummaryLcd()
          ) : (
            <Fragment>
              {question.kind === 'direction' && renderDirectionLcd(question)}
              {question.kind === 'quality' && renderQualityLcd(question)}
              {question.kind === 'melody' && renderMelodyLcd(question)}
            </Fragment>
          )}
        </div>
      </section>

      {/* Zone 3: Braun ET66 Control Strip */}
      <BraunControlStrip
        combo={session.streak}
        comboSweep={comboSweep}
        rockerLabel={rockerLabel}
        onRockerMinus={handleRockerMinus}
        onRockerPlus={handleRockerPlus}
        actionLabel={actionLabel}
        actionTestId="ear-play-btn"
        onAction={handleOrangeAction}
        muted={prefs.muted}
        onToggleMute={() => {
          const nextMuted = !prefs.muted;
          audioEngine.setMuted(nextMuted);
          if (!nextMuted) audioEngine.unlock();
          onUpdatePrefs({ muted: nextMuted });
        }}
      />

      {/* Zone 4: Swappable Lower Hardware Deck */}
      {renderLowerDeck()}
    </Fragment>
  );
}
