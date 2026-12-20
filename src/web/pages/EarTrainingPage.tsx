import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { TheoryCardId } from '../../core/catalog/theoryCards';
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
import { DisplayMode, formatPitchLabel } from '../../core/music/pitch';
import { ActionBar, ActionButton, LowerHardwareDeck, ScreenWell } from '../components/HandheldShell';
import { IconGear, IconVolumeOn } from '../components/Icons';
import { IntervalDistanceViz, PixelProgressBar } from '../components/LcdWidgets';
import { PianoKeyboard } from '../components/PianoKeyboard';
import { StaffView } from '../components/StaffView';

export interface EarTrainingPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onOpenTheoryCard?: (cardId: string) => void;
  onNavigate?: (target: { tab: 'sight' | 'rhythm' | 'ear' | 'theory'; targetId?: string }) => void;
  onActiveGuideChange?: (cardId: TheoryCardId) => void;
  initialStageId?: string;
  initialSubTab?: string;
  navNonce?: number;
  shutterTick?: number;
}

const SESSION_LENGTH = 10;

const SUB_MODE_LABELS: Readonly<Record<EarModeId, string>> = {
  direction: '音高方向',
  quality: '和弦音程',
  melody: '听音模弹',
};

const MODE_PAYOFF: Readonly<Record<EarModeId, string>> = {
  direction: '分辨音高升降，听歌能摸出旋律',
  quality: '听辨明暗情绪，靠耳认出伴奏',
  melody: '听完短句模弹，打通耳与手',
};

function parseEarMode(raw?: string): EarModeId | null {
  if (raw === 'direction' || raw === 'quality' || raw === 'melody') return raw;
  return null;
}

function getActiveGuideCardId(mode: EarModeId, qualityTrack: QualitySubTrack): TheoryCardId {
  if (mode === 'direction') return 'steps-intervals';
  if (mode === 'quality') {
    return qualityTrack === 'chord-color' ? 'triads-basics' : 'steps-intervals';
  }
  return 'names-solfege';
}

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
      width="132"
      height="96"
      viewBox="0 0 148 108"
      fill="none"
      aria-hidden="true"
      style={{
        display: 'block',
        maxWidth: '100%',
        maxHeight: 'clamp(74px, 13dvh, 96px)',
        height: 'auto',
        flexShrink: 0,
      }}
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
      width="224"
      height="84"
      viewBox="0 0 236 88"
      fill="none"
      aria-hidden="true"
      style={{
        display: 'block',
        maxWidth: '100%',
        maxHeight: 'clamp(64px, 11.5dvh, 84px)',
        height: 'auto',
        flexShrink: 0,
      }}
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
  const { prefs, onUpdatePrefs, onActiveGuideChange } = props;

  const initialMode = parseEarMode(props.initialSubTab) ?? 'direction';
  const [mode, setMode] = useState<EarModeId>(initialMode);
  const [difficulty, setDifficulty] = useState<DirectionDifficulty>('easy');
  const [qualityTrack, setQualityTrack] = useState<QualitySubTrack>('chord-color');
  const [playbackStyle, setPlaybackStyle] = useState<PlaybackStyle>('arpeggio');
  const [prefsOpen, setPrefsOpen] = useState(false);

  const [session, setSession] = useState<EarSession>(() => createEarSession());
  const [question, setQuestion] = useState<EarQuestion>(() => {
    if (initialMode === 'quality') return generateQualityQuestion('chord-color');
    if (initialMode === 'melody') return generateMelodyQuestion();
    return generateDirectionQuestion('easy');
  });
  const [hasPlayed, setHasPlayed] = useState(false);
  const [playingStep, setPlayingStep] = useState<number | null>(null);
  const [comboSweep, setComboSweep] = useState(false);
  const [winFlashTick, setWinFlashTick] = useState(0);
  const [consecutiveMisses, setConsecutiveMisses] = useState(0);
  const lastNavNonceRef = useRef<number | null>(props.navNonce ?? null);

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
    if (correct) {
      setConsecutiveMisses(0);
      setWinFlashTick((t) => t + 1);
      if (nextSession.streak > 0 && nextSession.streak % 5 === 0) {
        triggerComboSweep();
        audioEngine.playClearChime();
      }
    } else if (q.kind !== 'melody') {
      setConsecutiveMisses((prev) => prev + 1);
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
    keepPrefsOpen = false,
  ) => {
    resetQuestionUi();
    if (!keepPrefsOpen) setPrefsOpen(false);
    setConsecutiveMisses(0);
    const fresh = createEarSession();
    sessionRef.current = fresh;
    setMode(nextMode);
    setDifficulty(nextDiff);
    setQualityTrack(nextTrack);
    setSession(fresh);
    const nextQ = makeNextQuestion(nextMode, nextDiff, nextTrack);
    setQuestion(nextQ);
  };

  useEffect(() => {
    onActiveGuideChange?.(getActiveGuideCardId(mode, qualityTrack));
  }, [mode, qualityTrack, onActiveGuideChange]);

  useEffect(() => {
    const targetMode = parseEarMode(props.initialSubTab);
    if (!targetMode) return;
    if (props.navNonce !== undefined && props.navNonce === lastNavNonceRef.current) return;
    if (props.navNonce === undefined && targetMode === mode) return;
    lastNavNonceRef.current = props.navNonce ?? null;
    startFreshSession(targetMode);
  }, [props.initialSubTab, props.navNonce]);

  const handleModeSelect = (nextMode: EarModeId) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    startFreshSession(nextMode);
  };

  const handleDifficultySelect = (nextDiff: DirectionDifficulty, keepPrefsOpen = false) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    startFreshSession('direction', nextDiff, qualityTrack, keepPrefsOpen);
  };

  const handleQualityTrackSelect = (nextTrack: QualitySubTrack, keepPrefsOpen = false) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    startFreshSession('quality', difficulty, nextTrack, keepPrefsOpen);
  };

  const handleDisplayModeSelect = (nextDisplayMode: DisplayMode) => {
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    onUpdatePrefs({ displayMode: nextDisplayMode });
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
      setConsecutiveMisses((prev) => prev + 1);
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
    setPrefsOpen(false);
    setConsecutiveMisses(0);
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

  const handleResetMelodyInput = () => {
    if (
      sessionRef.current.finished ||
      question.kind !== 'melody' ||
      melodyStateRef.current.completed
    ) {
      return;
    }
    stopPlayback();
    clearFlashTimer();
    clearShake();
    melodyStateRef.current.step = 0;
    setMelodyStep(0);
    setMelodyWrongMidi(null);
    setMelodyFlashCorrectMidi(null);
    setMelodyFeedback({ kind: 'info', text: '已回到第 1 音，从橙点重新弹起' });
  };

  const accuracyPct =
    session.answeredCount > 0
      ? Math.round((session.correctCount / session.answeredCount) * 100)
      : 100;

  const activeMeta = EAR_MODES.find((m) => m.id === mode) ?? EAR_MODES[0]!;
  const activeGuideCardId = getActiveGuideCardId(mode, qualityTrack);
  const isLastQuestion = session.questionIndex + 1 >= session.totalQuestions;
  const currentNum = String(
    Math.min(session.questionIndex + 1, session.totalQuestions),
  ).padStart(2, '0');
  const totalNum = String(session.totalQuestions).padStart(2, '0');

  const isQuestionAnswered =
    (question.kind === 'direction' && dirReveal !== null) ||
    (question.kind === 'quality' && qualReveal !== null) ||
    (question.kind === 'melody' && melodyCompleted);

  const showPayoff = !session.finished && session.answeredCount === 0 && !isQuestionAnswered;
  const showRescueBtn = !session.finished && consecutiveMisses >= 2;

  const renderRescueButton = () => {
    if (!showRescueBtn) return null;
    return (
      <button
        type="button"
        class="lcd-rescue-btn"
        data-testid="ear-rescue-guide"
        onClick={() => {
          audioEngine.unlock();
          audioEngine.playMechanicalClick('switch');
          triggerHaptic('tap');
          props.onOpenTheoryCard?.(activeGuideCardId);
        }}
      >
        看原理 →
      </button>
    );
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
        {dirReveal ? (
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              gap: '8px',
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
              <span class="mono" style={{ fontSize: '10px', fontWeight: 800, opacity: 0.78 }}>
                {DIFFICULTY_SHORT_LABELS[difficulty]}
              </span>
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
              minHeight: 0,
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
                gap: '4px',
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
              {renderRescueButton() ?? (
                <span class="mono" style={{ fontSize: '10px', opacity: 0.78, flexShrink: 0 }}>
                  {DIFFICULTY_SHORT_LABELS[difficulty]}
                </span>
              )}
            </Fragment>
          ) : (
            <Fragment>
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {playingStep !== null
                  ? `发声中 · NOTE 0${playingStep + 1}`
                  : hasPlayed
                    ? '听第二音相对第一音的高低'
                    : '点按声呐或重听键发声'}
              </span>
              {renderRescueButton() ?? (
                <span class="mono" style={{ fontSize: '10px', opacity: 0.78, flexShrink: 0 }}>
                  {DIFFICULTY_SHORT_LABELS[difficulty]}
                </span>
              )}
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
        {qualReveal ? (
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              gap: '6px',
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
              <span class="mono" style={{ fontSize: '10px', fontWeight: 800, opacity: 0.78, flexShrink: 0 }}>
                {playbackStyle === 'block' ? '柱式' : '琶音'}
              </span>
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
                padding: '4px 7px',
                fontSize: '10.5px',
                fontWeight: 700,
                lineHeight: 1.3,
              }}
            >
              {expectedMeta.moodZh}
            </div>
          </div>
        ) : (
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '5px',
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
                gap: '4px',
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
              {renderRescueButton() ?? (
                <span class="mono" style={{ fontSize: '10px', opacity: 0.78, flexShrink: 0 }}>
                  {qualityTrack === 'chord-color' ? '三和弦' : '音程'}
                </span>
              )}
            </Fragment>
          ) : (
            <Fragment>
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {playingStep !== null
                  ? `播放中 · ${playbackStyle === 'block' ? '柱式同时' : '分解琶音'}`
                  : '点按声波或重听键播放 · 下方开关作答'}
              </span>
              {renderRescueButton() ?? (
                <span class="mono" style={{ fontSize: '10px', opacity: 0.78, flexShrink: 0 }}>
                  {playbackStyle === 'block' ? '柱式' : '琶音'}
                </span>
              )}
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
                      width: '24px',
                      height: '24px',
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

        {/* Persistent 4-slot treble staff frame from step 0 through completion (zero spoilers, zero layout jump) */}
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
            width={300}
            height={136}
            maxHeight={132}
            showAnchorGuides={true}
            ariaLabel="模弹旋律五线谱"
            notes={staffNotes}
          />
        </div>

        <div class="lcd-footer">
          {melodyCompleted ? (
            <Fragment>
              <span
                class="mono"
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                ✓ {q.notes.map((n) => n.label).join(' → ')}
              </span>
              {renderRescueButton() ?? (
                <span class="mono" style={{ fontSize: '10px', opacity: 0.78, flexShrink: 0 }}>
                  CLEAR
                </span>
              )}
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
              {renderRescueButton()}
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
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: '7px',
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
                padding: '5px 4px',
                textAlign: 'center',
              }}
            >
              <div class="mono tnum" style={{ fontSize: '15px', fontWeight: 800, lineHeight: 1.1 }}>
                {stat.value}
              </div>
              <div style={{ fontSize: '9.5px', fontWeight: 700, opacity: 0.78, marginTop: '2px' }}>
                {stat.label}
              </div>
            </div>
          ))}
        </div>

        <div
          class="lcd-dither-box"
          style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '3px' }}
        >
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
          <span class="mono" style={{ fontSize: '10px', opacity: 0.78 }}>
            {session.mistakes.length > 0 ? '点下方橙键攻克错题' : 'READY FOR NEXT ROUND'}
          </span>
          <span class="mono tnum" style={{ fontSize: '10px', opacity: 0.78 }}>
            {accuracyPct}% ACC
          </span>
        </div>
      </div>
    );
  };

  const renderPrefsSheet = () => {
    return (
      <div
        class="lcd-sheet"
        data-testid="ear-prefs-sheet"
        role="dialog"
        aria-label={`${SUB_MODE_LABELS[mode]}偏好设置`}
      >
        <div class="lcd-sheet-head">
          <span class="lcd-inv-tag">
            <IconGear size={12} />
            <span>{SUB_MODE_LABELS[mode]}偏好</span>
          </span>
          <button
            type="button"
            class="lcd-btn active"
            data-testid="ear-prefs-done"
            style={{ minHeight: '36px', padding: '4px 12px' }}
            onClick={() => {
              audioEngine.unlock();
              audioEngine.playMechanicalClick('switch');
              triggerHaptic('tap');
              setPrefsOpen(false);
            }}
          >
            完成
          </button>
        </div>

        {mode === 'direction' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <div class="mono" style={{ fontSize: '10px', fontWeight: 800, color: 'var(--lcd-mid)' }}>
              跨度难度
            </div>
            {DIRECTION_DIFFICULTIES.map((spec) => {
              const active = difficulty === spec.id;
              return (
                <button
                  key={spec.id}
                  type="button"
                  data-testid={`ear-diff-${spec.id}`}
                  class={`lcd-sheet-row ${active ? 'active' : ''}`}
                  aria-pressed={active}
                  onClick={() => handleDifficultySelect(spec.id, true)}
                >
                  <span style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                    <span>{DIFFICULTY_SHORT_LABELS[spec.id]}</span>
                    <span style={{ fontSize: '10px', opacity: 0.78, fontWeight: 600 }}>
                      {spec.desc}
                    </span>
                  </span>
                  <span class="mono">{active ? '✓' : '○'}</span>
                </button>
              );
            })}
          </div>
        )}

        {mode === 'quality' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <div
                class="mono"
                style={{ fontSize: '10px', fontWeight: 800, color: 'var(--lcd-mid)' }}
              >
                听辨题型
              </div>
              {(
                [
                  { id: 'chord-color', label: '大小三和弦', desc: '大三明亮 / 小三柔和' },
                  { id: 'interval-ear', label: '基础音程', desc: '纯八 / 纯五 / 大三 / 大二' },
                ] as const
              ).map((opt) => {
                const active = qualityTrack === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`ear-track-${opt.id}`}
                    class={`lcd-sheet-row ${active ? 'active' : ''}`}
                    aria-pressed={active}
                    onClick={() => handleQualityTrackSelect(opt.id, true)}
                  >
                    <span style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                      <span>{opt.label}</span>
                      <span style={{ fontSize: '10px', opacity: 0.78, fontWeight: 600 }}>
                        {opt.desc}
                      </span>
                    </span>
                    <span class="mono">{active ? '✓' : '○'}</span>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
              <div
                class="mono"
                style={{ fontSize: '10px', fontWeight: 800, color: 'var(--lcd-mid)' }}
              >
                演奏方式
              </div>
              {(
                [
                  { id: 'arpeggio', label: '琶音分解', desc: '逐音展开，更易听清层次' },
                  { id: 'block', label: '柱式齐奏', desc: '同时发声，贴近实战伴奏' },
                ] as const
              ).map((opt) => {
                const active = playbackStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`ear-style-${opt.id}`}
                    class={`lcd-sheet-row ${active ? 'active' : ''}`}
                    aria-pressed={active}
                    onClick={() => handlePlaybackStyleSelect(opt.id)}
                  >
                    <span style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                      <span>{opt.label}</span>
                      <span style={{ fontSize: '10px', opacity: 0.78, fontWeight: 600 }}>
                        {opt.desc}
                      </span>
                    </span>
                    <span class="mono">{active ? '✓' : '○'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {mode === 'melody' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
            <div class="mono" style={{ fontSize: '10px', fontWeight: 800, color: 'var(--lcd-mid)' }}>
              音名显示
            </div>
            {(
              [
                { id: 'both', label: '音名+唱名', desc: 'C / Do 双标对照' },
                { id: 'letter', label: '仅音名', desc: 'C D E F G 字母音名' },
                { id: 'solfege', label: '仅唱名', desc: 'Do Re Mi Fa Sol 唱名' },
              ] as const
            ).map((opt) => {
              const active = prefs.displayMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`ear-display-${opt.id}`}
                  class={`lcd-sheet-row ${active ? 'active' : ''}`}
                  aria-pressed={active}
                  onClick={() => handleDisplayModeSelect(opt.id)}
                >
                  <span style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                    <span>{opt.label}</span>
                    <span style={{ fontSize: '10px', opacity: 0.78, fontWeight: 600 }}>
                      {opt.desc}
                    </span>
                  </span>
                  <span class="mono">{active ? '✓' : '○'}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderActionBar = () => {
    if (session.finished) {
      const hasMistakes = session.mistakes.length > 0 && session.retryQueue.length > 0;
      return (
        <ActionBar>
          <ActionButton
            variant="secondary"
            icon="↻"
            label="再来一局"
            testId="ear-restart-btn"
            onClick={() => startFreshSession(mode)}
          />
          {hasMistakes ? (
            <ActionButton
              variant="primary"
              label={`错题重练 (${session.mistakes.length})`}
              testId="ear-retry-mistakes"
              onClick={handleStartMistakeReview}
            />
          ) : (
            <ActionButton
              variant="primary"
              label="再练 10 题"
              testId="ear-restart-primary-btn"
              onClick={() => startFreshSession(mode)}
            />
          )}
        </ActionBar>
      );
    }

    if (isQuestionAnswered) {
      return (
        <ActionBar>
          <ActionButton
            variant="secondary"
            icon={<IconVolumeOn />}
            label="再听一遍"
            testId="ear-replay-btn"
            onClick={() => playQuestionAudio(question)}
          />
          <ActionButton
            variant="primary"
            label={isLastQuestion ? '查看结算 →' : '下一题 →'}
            testId="ear-next-btn"
            onClick={handleAdvanceNext}
          />
        </ActionBar>
      );
    }

    const secondaryLabel =
      mode === 'direction'
        ? `难度：${DIFFICULTY_SHORT_LABELS[difficulty]}`
        : mode === 'quality'
          ? qualityTrack === 'chord-color'
            ? '题型：三和弦'
            : '题型：音程'
          : '重头再试';

    const handleSecondaryClick = () => {
      if (mode === 'direction') {
        const nextIdx = (DIFFICULTY_ORDER.indexOf(difficulty) + 1) % DIFFICULTY_ORDER.length;
        const nextDiff = DIFFICULTY_ORDER[nextIdx]!;
        startFreshSession('direction', nextDiff, qualityTrack);
        return;
      }
      if (mode === 'quality') {
        const nextTrack: QualitySubTrack =
          qualityTrack === 'chord-color' ? 'interval-ear' : 'chord-color';
        startFreshSession('quality', difficulty, nextTrack);
        return;
      }
      handleResetMelodyInput();
    };

    return (
      <ActionBar>
        <ActionButton
          variant="secondary"
          label={secondaryLabel}
          testId="ear-secondary-btn"
          onClick={handleSecondaryClick}
        />
        <ActionButton
          variant="primary"
          icon={<IconVolumeOn />}
          label="重听本题"
          testId="ear-play-btn"
          onClick={() => playQuestionAudio(question)}
        />
      </ActionBar>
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
          leftLabel="MOD-C · ACTION SWITCHES"
          rightLabel="音高对比"
        >
          <div class="pk-ear-switches">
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
          leftLabel="MOD-C · ACTION SWITCHES"
          rightLabel="明暗与音程"
        >
          <div class={`pk-ear-switches ${isChordTrack ? 'cols-2' : 'cols-4'}`}>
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
      <LowerHardwareDeck leftLabel="MOD-A · KEYBED" rightLabel="C4–C5 模弹">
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
      {/* Zone 2: Ergonomics-First ScreenWell + 1-Bit Sharp Reflective LCD + LED Lip */}
      <ScreenWell
        shutterTick={props.shutterTick}
        flashKey={winFlashTick}
        combo={session.streak}
        comboSweep={comboSweep}
      >
        {/* Top Mode Tabs (≥36px) + Compact ⚙ Prefs Button (≥36×36px) */}
        <div
          class="lcd-statusbar"
          style={{ gap: '6px', paddingBottom: '5px', flexShrink: 0 }}
        >
          <div
            role="tablist"
            aria-label="听觉训练模式"
            style={{
              flex: 1,
              minWidth: 0,
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: '6px',
            }}
          >
            {EAR_MODES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={mode === item.id}
                data-testid={`ear-sub-${item.id}`}
                class={`lcd-btn ${mode === item.id ? 'active' : ''}`}
                style={{ minHeight: '36px', padding: '4px 6px', width: '100%' }}
                onClick={() => handleModeSelect(item.id)}
              >
                {SUB_MODE_LABELS[item.id]}
              </button>
            ))}
          </div>
          <button
            type="button"
            data-testid="ear-prefs-btn"
            class={`lcd-btn ${prefsOpen ? 'active' : ''}`}
            aria-label="训练偏好设置"
            aria-expanded={prefsOpen}
            style={{ minHeight: '36px', minWidth: '36px', padding: '0 8px', flexShrink: 0 }}
            onClick={() => {
              audioEngine.unlock();
              audioEngine.playMechanicalClick('switch');
              triggerHaptic('tap');
              setPrefsOpen((open) => !open);
            }}
          >
            <IconGear size={15} />
          </button>
        </div>

        {/* 7px Crisp Pixel Progress Bar + Compact Question Counter */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            flexShrink: 0,
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <PixelProgressBar current={session.answeredCount} total={session.totalQuestions} />
          </div>
          <span
            class="mono tnum"
            style={{ fontSize: '10px', fontWeight: 800, flexShrink: 0, lineHeight: 1 }}
          >
            {session.finished ? 'DONE' : `${currentNum}/${totalNum}`}
          </span>
        </div>

        {/* Mute Warning Banner (≥36px unmute button) */}
        {prefs.muted && (
          <div
            data-testid="ear-mute-banner"
            role="alert"
            style={{
              background: 'var(--lcd-ink)',
              color: 'var(--lcd-bg)',
              borderRadius: '3px',
              padding: '2px 2px 2px 8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              textShadow: 'none',
              flexShrink: 0,
            }}
          >
            <span style={{ fontSize: '11px', fontWeight: 800 }}>静音中 · 需开声作答</span>
            <button
              type="button"
              data-testid="ear-unmute-btn"
              style={{
                minHeight: '36px',
                padding: '0 10px',
                borderRadius: '2px',
                background: 'var(--lcd-bg)',
                color: 'var(--lcd-ink)',
                fontSize: '11px',
                fontWeight: 800,
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
              onClick={() => {
                audioEngine.setMuted(false);
                audioEngine.unlock();
                audioEngine.playMechanicalClick('switch');
                triggerHaptic('tap');
                onUpdatePrefs({ muted: false });
              }}
            >
              立即开启声音
            </button>
          </div>
        )}

        {/* Decision-Moment Payoff (visible only before first answer of session) */}
        {showPayoff && (
          <div class="lcd-payoff" data-testid="ear-payoff" style={{ flexShrink: 0 }}>
            {MODE_PAYOFF[mode]}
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

        {prefsOpen && renderPrefsSheet()}
      </ScreenWell>

      {/* Zone 3: Tactile Braun ActionBar (explicit verbs, 48px/44px floor) */}
      {renderActionBar()}

      {/* Zone 4: Swappable Lower Hardware Deck */}
      {renderLowerDeck()}
    </Fragment>
  );
}
