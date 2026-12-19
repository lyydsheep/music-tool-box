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
import { MistakeEntry } from '../../core/engine/session';
import { formatPitchLabel } from '../../core/music/pitch';
import { PianoKeyboard } from '../components/PianoKeyboard';
import { StaffView } from '../components/StaffView';

export interface EarTrainingPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
}

const SESSION_LENGTH = 10;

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

function directionLabelZh(answer: DirectionAnswer): string {
  if (answer === 'higher') return '更高';
  if (answer === 'lower') return '更低';
  return '相同';
}

function SpeakerPlayIcon({ playing }: { playing: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      {playing && <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />}
    </svg>
  );
}

function DirectionGlyph({ dir }: { dir: DirectionAnswer }) {
  if (dir === 'higher') {
    return (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <line x1="7" y1="17" x2="17" y2="7" />
        <polyline points="8 7 17 7 17 16" />
      </svg>
    );
  }
  if (dir === 'lower') {
    return (
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <line x1="7" y1="7" x2="17" y2="17" />
        <polyline points="17 8 17 17 8 17" />
      </svg>
    );
  }
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <line x1="5" y1="9.5" x2="19" y2="9.5" />
      <line x1="5" y1="14.5" x2="19" y2="14.5" />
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

  // Refs keep rapid multi-touch / double-tap scoring synchronous and prevent stale closures.
  const melodyStateRef = useRef({
    step: 0,
    completed: false,
    hadError: false,
  });
  const questionScoredRef = useRef(false);
  const cancelPlaybackRef = useRef<(() => void) | null>(null);
  const visualTimersRef = useRef<number[]>([]);
  const flashTimerRef = useRef<number | null>(null);
  const isShakingRef = useRef(false);
  const shakeTimerRef = useRef<number | null>(null);
  const shakeRafRef = useRef<number | null>(null);

  const clearFlashTimer = () => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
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
      }, 260);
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
    setMode(nextMode);
    setDifficulty(nextDiff);
    setQualityTrack(nextTrack);
    setSession(createEarSession());
    const nextQ = makeNextQuestion(nextMode, nextDiff, nextTrack);
    setQuestion(nextQ);
  };

  const handleModeSelect = (nextMode: EarModeId) => {
    triggerHaptic('tap');
    startFreshSession(nextMode);
  };

  const handleDifficultySelect = (nextDiff: DirectionDifficulty) => {
    triggerHaptic('tap');
    startFreshSession('direction', nextDiff, qualityTrack);
  };

  const handleQualityTrackSelect = (nextTrack: QualitySubTrack) => {
    triggerHaptic('tap');
    startFreshSession('quality', difficulty, nextTrack);
  };

  const handlePlaybackStyleSelect = (nextStyle: PlaybackStyle) => {
    triggerHaptic('tap');
    stopPlayback();
    setPlaybackStyle(nextStyle);
    if (question.kind === 'quality' && (hasPlayed || qualReveal !== null) && !prefs.muted) {
      playQuestionAudio(question, nextStyle);
    }
  };

  const handleDirectionAnswer = (answer: DirectionAnswer) => {
    if (question.kind !== 'direction' || dirReveal !== null || questionScoredRef.current) return;
    questionScoredRef.current = true;
    const evalResult = evaluateDirectionAnswer(question, answer);
    triggerHaptic(evalResult.correct ? 'success' : 'error');
    setDirReveal({ chosen: answer, evalResult });
    setSession((prev) => recordEarResult(prev, question, evalResult.correct));
  };

  const handleQualityAnswer = (answer: QualityAnswerId) => {
    if (question.kind !== 'quality' || qualReveal !== null || questionScoredRef.current) return;
    questionScoredRef.current = true;
    const evalResult = evaluateQualityAnswer(question, answer);
    triggerHaptic(evalResult.correct ? 'success' : 'error');
    setQualReveal({ chosen: answer, evalResult });
    setSession((prev) => recordEarResult(prev, question, evalResult.correct));
  };

  const handleMelodyKeyPress = (midi: number) => {
    stopPlayback();
    audioEngine.unlock();
    audioEngine.playNote(midi, { durationSec: 0.65 });
    const ms = melodyStateRef.current;
    if (question.kind !== 'melody' || ms.completed) return;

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
        ? `正确 · ${question.notes.map((n) => `${n.label}(${n.solfege})`).join(' → ')}`
        : `第 ${currentIdx + 1} 音 ${stepResult.expectedPitch.label}(${stepResult.expectedPitch.solfege}) 正确，请弹第 ${stepResult.nextIndex + 1} 音`;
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
        setSession((prev) => recordEarResult(prev, question, cleanPass));
      }
    } else {
      triggerHaptic('error');
      ms.hadError = true;
      setMelodyWrongMidi(midi);
      setMelodyFlashCorrectMidi(null);
      triggerDotsShake();

      let wrongText: string;
      if (currentIdx === 0) {
        wrongText = `起点音为 ${question.startNote.name}(${question.startNote.solfege})，已在琴键上高亮标出`;
      } else if (midi < stepResult.expectedPitch.midi) {
        wrongText = '偏低，往右找更高的白键';
      } else {
        wrongText = '偏高，往左找更低的白键';
      }
      setMelodyFeedback({ kind: 'wrong', text: wrongText });

      flashTimerRef.current = window.setTimeout(() => {
        setMelodyWrongMidi(null);
        flashTimerRef.current = null;
      }, 420);
    }
  };

  const handleAdvanceNext = () => {
    if (session.finished) return;
    triggerHaptic('tap');
    const nextIdx = session.questionIndex + 1;
    if (nextIdx >= session.totalQuestions) {
      stopPlayback();
      setSession((prev) => ({ ...prev, finished: true }));
      return;
    }

    const nextQ =
      session.isMistakePractice && session.reviewQueue[nextIdx]
        ? session.reviewQueue[nextIdx]!
        : makeNextQuestion(mode, difficulty, qualityTrack, question);

    resetQuestionUi();
    setSession((prev) => ({ ...prev, questionIndex: nextIdx }));
    setQuestion(nextQ);
    if (!prefs.muted) {
      playQuestionAudio(nextQ);
    }
  };

  const handleStartMistakeReview = () => {
    if (session.retryQueue.length === 0) return;
    triggerHaptic('tap');
    const queue = [...session.retryQueue];
    const first = queue[0]!;
    resetQuestionUi();
    setSession(createEarSession(queue.length, true, queue));
    setQuestion(first);
    if (!prefs.muted) {
      playQuestionAudio(first);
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

  const renderDirectionDrill = (q: DirectionQuestion) => {
    const firstLbl = formatPitchLabel(q.first, prefs.displayMode);
    const secondLbl = formatPitchLabel(q.second, prefs.displayMode);
    const isSame = q.first.midi === q.second.midi;
    const absDelta = Math.abs(q.semitoneDelta);
    const fingerLabels: Record<number, string> = isSame
      ? { [q.first.midi]: '同' }
      : { [q.first.midi]: '1', [q.second.midi]: '2' };

    const directionDetail =
      q.expected === 'same'
        ? `两音均为 ${q.first.name}(${q.first.solfegeLabel})，音高相同`
        : `${q.first.name}(${q.first.solfegeLabel}) → ${q.second.name}(${q.second.solfegeLabel})，${
            q.expected === 'higher' ? '上行' : '下行'
          } ${absDelta} 个半音`;

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div class="row-between">
          <span style={{ fontSize: '12px', color: 'var(--ink-3)', fontWeight: 500 }}>跨度</span>
          <div class="chip-row">
            {DIRECTION_DIFFICULTIES.map((spec) => (
              <button
                key={spec.id}
                type="button"
                data-testid={`ear-diff-${spec.id}`}
                class={`chip ${difficulty === spec.id ? 'active' : ''}`}
                onClick={() => handleDifficultySelect(spec.id)}
              >
                {spec.label}
              </button>
            ))}
          </div>
        </div>

        <div
          class="sheet-stage"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '16px',
            paddingTop: '20px',
            paddingBottom: '20px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '14px',
              width: '100%',
            }}
          >
            {[0, 1].map((idx) => {
              const isPlayingThis = playingStep === idx;
              const revealedPitch = idx === 0 ? q.first : q.second;
              const revealedLbl = idx === 0 ? firstLbl : secondLbl;
              const slotBorder = isPlayingThis
                ? 'var(--accent)'
                : dirReveal
                  ? idx === 0
                    ? 'var(--accent)'
                    : 'var(--ok)'
                  : 'var(--rule-strong)';
              const slotBg = isPlayingThis ? 'var(--accent-tint)' : 'var(--bg-surface)';

              return (
                <Fragment key={idx}>
                  {idx === 1 && (
                    <span
                      style={{
                        fontSize: '14px',
                        color: 'var(--ink-3)',
                        fontFamily: 'var(--font-mono)',
                      }}
                      aria-hidden="true"
                    >
                      →
                    </span>
                  )}
                  <div
                    style={{
                      minWidth: '108px',
                      padding: '10px 14px',
                      borderRadius: '6px',
                      border: `1.5px solid ${slotBorder}`,
                      background: slotBg,
                      textAlign: 'center',
                      transition: 'border-color 0.12s, background 0.12s',
                    }}
                  >
                    <div
                      class="mono"
                      style={{
                        fontSize: '10px',
                        letterSpacing: '0.08em',
                        color: isPlayingThis ? 'var(--accent)' : 'var(--ink-3)',
                      }}
                    >
                      NOTE 0{idx + 1}
                    </div>
                    <div
                      class="serif"
                      style={{
                        fontSize: '18px',
                        fontWeight: 700,
                        marginTop: '3px',
                        color: isPlayingThis
                          ? 'var(--accent)'
                          : dirReveal
                            ? 'var(--ink)'
                            : 'var(--ink-3)',
                      }}
                    >
                      {dirReveal
                        ? `${revealedPitch.name} (${revealedLbl.secondary ?? revealedPitch.solfege})`
                        : isPlayingThis
                          ? '发声'
                          : '—'}
                    </div>
                  </div>
                </Fragment>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="ear-play-btn"
            class="primary-btn"
            style={{
              width: '100%',
              maxWidth: '220px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
            }}
            onClick={() => playQuestionAudio(q)}
          >
            <SpeakerPlayIcon playing={playingStep !== null} />
            <span>
              {playingStep !== null ? '播放中' : hasPlayed ? '重听题目' : '播放题目'}
            </span>
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: '8px',
          }}
        >
          {(
            [
              { id: 'higher', label: '更高', sub: '第二音上行' },
              { id: 'same', label: '相同', sub: '两音等高' },
              { id: 'lower', label: '更低', sub: '第二音下行' },
            ] as const
          ).map((opt) => {
            const isChosen = dirReveal?.chosen === opt.id;
            const isExpected = dirReveal?.evalResult.expected === opt.id;
            let borderColor = 'var(--rule-strong)';
            let background = 'var(--bg-surface)';
            let color = 'var(--ink)';
            if (dirReveal) {
              if (isExpected) {
                borderColor = 'var(--ok)';
                background = 'var(--ok-tint)';
                color = 'var(--ok)';
              } else if (isChosen) {
                borderColor = 'var(--err)';
                background = 'var(--err-tint)';
                color = 'var(--err)';
              }
            }
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`ear-ans-${opt.id}`}
                disabled={dirReveal !== null}
                onClick={() => handleDirectionAnswer(opt.id)}
                style={{
                  border: `${dirReveal && (isExpected || isChosen) ? '1.5px' : '1px'} solid ${borderColor}`,
                  background,
                  color,
                  borderRadius: '6px',
                  minHeight: '64px',
                  padding: '10px 6px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '4px',
                  opacity: dirReveal && !isExpected && !isChosen ? 0.45 : 1,
                  transition: 'border-color 0.12s, background 0.12s, color 0.12s',
                }}
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <DirectionGlyph dir={opt.id} />
                  <span style={{ fontSize: '15px', fontWeight: 700 }}>{opt.label}</span>
                </div>
                <span style={{ fontSize: '11px', fontWeight: 500, opacity: 0.72 }}>{opt.sub}</span>
              </button>
            );
          })}
        </div>

        {dirReveal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div class={`feedback-box ${dirReveal.evalResult.correct ? 'correct' : 'wrong'}`}>
              <strong>
                {dirReveal.evalResult.correct
                  ? '判断正确'
                  : `正确答案 · ${directionLabelZh(q.expected)}`}
              </strong>
              <span>{directionDetail}</span>
            </div>

            <div style={{ fontSize: '12px', color: 'var(--ink-3)' }}>
              琴键对照（高亮为第 1 音，绿为第 2 音，可点按对比音高）
            </div>

            <PianoKeyboard
              startMidi={q.keyboardRange.startMidi}
              whiteKeyCount={q.keyboardRange.whiteKeyCount}
              preferFlat={q.first.accidental === -1 || q.second.accidental === -1}
              displayMode={prefs.displayMode}
              hintLevel={prefs.hintLevel === 'bare' ? 'guided' : 'beginner'}
              highlightMidis={isSame ? [] : [q.first.midi]}
              correctMidis={[q.second.midi]}
              fingerLabels={fingerLabels}
              onPress={(midi) => {
                stopPlayback();
                audioEngine.unlock();
                audioEngine.playNote(midi, { durationSec: 0.65 });
              }}
            />

            <div class="row-between" style={{ paddingTop: '4px' }}>
              <button
                type="button"
                class="secondary-btn"
                onClick={() => playQuestionAudio(q)}
              >
                重听两音
              </button>
              <button
                type="button"
                data-testid="ear-next-btn"
                class="primary-btn"
                onClick={handleAdvanceNext}
              >
                {isLastQuestion ? '查看本轮总结' : '下一题'}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderQualityDrill = (q: QualityQuestion) => {
    const upperMidis = q.pitches.slice(1).map((p) => p.midi);
    const fingerLabels: Record<number, string> = { [q.root.midi]: '根' };
    if (q.subTrack === 'chord-color') {
      if (q.pitches[1]) fingerLabels[q.pitches[1].midi] = '3';
      if (q.pitches[2]) fingerLabels[q.pitches[2].midi] = '5';
    } else if (q.pitches[1]) {
      fingerLabels[q.pitches[1].midi] = '上';
    }

    const expectedMeta = q.choices.find((c) => c.id === q.expected) ?? q.choices[0]!;
    const noteNames = q.pitches.map((p) => `${p.name}(${p.solfegeLabel})`).join(' · ');
    const styleLabel = playbackStyle === 'block' ? '柱式' : '琶音';

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div
          class="row-between"
          style={{ flexWrap: 'wrap', borderBottom: '1px solid var(--rule)', paddingBottom: '6px' }}
        >
          <div class="segmented" role="tablist" aria-label="听辨子项">
            <button
              type="button"
              data-testid="ear-track-chord-color"
              class={qualityTrack === 'chord-color' ? 'active' : ''}
              onClick={() => handleQualityTrackSelect('chord-color')}
            >
              和弦色彩
            </button>
            <button
              type="button"
              data-testid="ear-track-interval-ear"
              class={qualityTrack === 'interval-ear' ? 'active' : ''}
              onClick={() => handleQualityTrackSelect('interval-ear')}
            >
              基础音程
            </button>
          </div>

          <div class="segmented" role="group" aria-label="弹奏方式">
            <button
              type="button"
              data-testid="ear-style-block"
              class={playbackStyle === 'block' ? 'active' : ''}
              onClick={() => handlePlaybackStyleSelect('block')}
            >
              柱式同时
            </button>
            <button
              type="button"
              data-testid="ear-style-arpeggio"
              class={playbackStyle === 'arpeggio' ? 'active' : ''}
              onClick={() => handlePlaybackStyleSelect('arpeggio')}
            >
              分解琶音
            </button>
          </div>
        </div>

        <div
          class="sheet-stage"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '12px',
            paddingTop: '20px',
            paddingBottom: '20px',
          }}
        >
          <div style={{ fontSize: '13px', color: 'var(--ink-2)', textAlign: 'center' }}>
            {q.subTrack === 'chord-color'
              ? '听辨三和弦色彩：大三和弦（明亮）或小三和弦（柔和）'
              : '听辨两音距离：纯八度、纯五度、大三度或大二度'}
          </div>
          <button
            type="button"
            data-testid="ear-play-btn"
            class="primary-btn"
            style={{
              width: '100%',
              maxWidth: '220px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
            }}
            onClick={() => playQuestionAudio(q)}
          >
            <SpeakerPlayIcon playing={playingStep !== null} />
            <span>
              {playingStep !== null
                ? '播放中'
                : hasPlayed
                  ? `重听 · ${styleLabel}`
                  : `播放 · ${styleLabel}`}
            </span>
          </button>
        </div>

        <div
          class={q.choices.length === 2 ? undefined : 'grid-2'}
          style={
            q.choices.length === 2
              ? { display: 'flex', flexDirection: 'column', gap: '8px' }
              : undefined
          }
        >
          {q.choices.map((choice) => {
            const isChosen = qualReveal?.chosen === choice.id;
            const isExpected = qualReveal?.evalResult.expected === choice.id;
            let borderColor = 'var(--rule-strong)';
            let background = 'var(--bg-surface)';
            let color = 'var(--ink)';
            if (qualReveal) {
              if (isExpected) {
                borderColor = 'var(--ok)';
                background = 'var(--ok-tint)';
                color = 'var(--ok)';
              } else if (isChosen) {
                borderColor = 'var(--err)';
                background = 'var(--err-tint)';
                color = 'var(--err)';
              }
            }

            return (
              <button
                key={choice.id}
                type="button"
                data-testid={`ear-choice-${choice.id}`}
                disabled={qualReveal !== null}
                onClick={() => handleQualityAnswer(choice.id)}
                style={{
                  textAlign: 'left',
                  border: `${qualReveal && (isExpected || isChosen) ? '1.5px' : '1px'} solid ${borderColor}`,
                  background,
                  color,
                  borderRadius: '6px',
                  minHeight: '48px',
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
                  opacity: qualReveal && !isExpected && !isChosen ? 0.45 : 1,
                  transition: 'border-color 0.12s, background 0.12s, color 0.12s',
                }}
              >
                <span style={{ fontSize: '14px', fontWeight: 700 }}>{choice.title}</span>
                <span style={{ fontSize: '12px', opacity: 0.72, lineHeight: 1.4 }}>
                  {choice.moodZh}
                </span>
              </button>
            );
          })}
        </div>

        {qualReveal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div class={`feedback-box ${qualReveal.evalResult.correct ? 'correct' : 'wrong'}`}>
              <strong>
                {qualReveal.evalResult.correct
                  ? `正确 · ${expectedMeta.shortLabel}`
                  : `正确答案 · ${expectedMeta.shortLabel}`}
              </strong>
              <span>
                组成音 {noteNames} · {expectedMeta.moodZh}
              </span>
            </div>

            <div class="row-between" style={{ flexWrap: 'wrap', gap: '6px' }}>
              <span style={{ fontSize: '12px', color: 'var(--ink-3)' }}>
                组成音位置（高亮为根音，绿为上方音）
              </span>
              <span class="mono" style={{ fontSize: '11px', color: 'var(--ink-2)' }}>
                {q.pitches.map((p) => `${p.name}/${p.solfegeLabel}`).join(' · ')}
              </span>
            </div>

            <PianoKeyboard
              startMidi={q.keyboardRange.startMidi}
              whiteKeyCount={q.keyboardRange.whiteKeyCount}
              preferFlat={q.pitches.some((p) => p.accidental === -1)}
              displayMode={prefs.displayMode}
              hintLevel={prefs.hintLevel === 'bare' ? 'guided' : 'beginner'}
              highlightMidis={[q.root.midi]}
              correctMidis={upperMidis}
              fingerLabels={fingerLabels}
              onPress={(midi) => {
                stopPlayback();
                audioEngine.unlock();
                audioEngine.playNote(midi, { durationSec: 0.7 });
              }}
            />

            <div class="row-between" style={{ paddingTop: '4px' }}>
              <button
                type="button"
                class="secondary-btn"
                onClick={() => playQuestionAudio(q)}
              >
                重听对比
              </button>
              <button
                type="button"
                data-testid="ear-next-btn"
                class="primary-btn"
                onClick={handleAdvanceNext}
              >
                {isLastQuestion ? '查看本轮总结' : '下一题'}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderMelodyDrill = (q: MelodyQuestion) => {
    const startLbl = formatPitchLabel(q.startNote, prefs.displayMode);
    const highlightMidis = melodyCompleted ? [] : [q.startNote.midi];
    const correctMidis = melodyCompleted
      ? Array.from(new Set(q.notes.map((n) => n.midi)))
      : melodyFlashCorrectMidi !== null
        ? [melodyFlashCorrectMidi]
        : [];
    const wrongMidis = melodyWrongMidi !== null ? [melodyWrongMidi] : [];
    const fingerLabels: Record<number, string> = melodyCompleted
      ? {}
      : { [q.startNote.midi]: '起' };
    const preferFlat = q.notes.some((n) => n.accidental === -1);

    return (
      <div class="drill-layout">
        <div class="row-between">
          <div
            data-testid="ear-melody-start-badge"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              fontSize: '13px',
              color: 'var(--ink)',
            }}
          >
            <span
              style={{
                width: '7px',
                height: '7px',
                borderRadius: '50%',
                background: 'var(--accent)',
                display: 'inline-block',
                flexShrink: 0,
              }}
              aria-hidden="true"
            />
            <span style={{ color: 'var(--ink-3)', fontSize: '12px' }}>起点</span>
            <strong class="mono" style={{ fontSize: '13px', fontWeight: 700 }}>
              {q.startNote.name} ({startLbl.secondary ?? q.startNote.solfege})
            </strong>
          </div>

          <button
            type="button"
            data-testid="ear-play-btn"
            class="primary-btn"
            style={{
              minHeight: '38px',
              padding: '7px 14px',
              fontSize: '13px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
            }}
            onClick={() => playQuestionAudio(q)}
          >
            <SpeakerPlayIcon playing={playingStep !== null} />
            <span>
              {playingStep !== null ? '播放中' : hasPlayed ? '重听旋律' : '播放旋律'}
            </span>
          </button>
        </div>

        <div
          data-testid="ear-melody-dots"
          class={isShaking ? 'ear-shake' : undefined}
          style={{
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '16px',
            padding: '14px 4px',
            borderTop: '1px solid var(--rule)',
            borderBottom: '1px solid var(--rule)',
          }}
        >
          {q.notes.map((pitch, idx) => {
            const done = idx < melodyStep || melodyCompleted;
            const isCurrent = !melodyCompleted && idx === melodyStep;
            const isSounding = playingStep === idx;
            const lbl = formatPitchLabel(pitch, prefs.displayMode);

            const circleBorder = done
              ? 'var(--ok)'
              : isSounding || isCurrent
                ? 'var(--accent)'
                : 'var(--rule-strong)';
            const circleBg = done
              ? 'var(--ok-tint)'
              : isSounding
                ? 'var(--accent-tint)'
                : 'var(--bg-surface)';
            const circleColor = done
              ? 'var(--ok)'
              : isSounding || isCurrent
                ? 'var(--accent)'
                : 'var(--ink-3)';

            return (
              <div
                key={`${q.id}-dot-${idx}`}
                data-testid={`ear-melody-dot-${idx}`}
                data-status={done ? 'done' : isCurrent ? 'current' : 'pending'}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '5px',
                }}
              >
                <div
                  class="mono tnum"
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: '13px',
                    border: `1.5px solid ${circleBorder}`,
                    background: circleBg,
                    color: circleColor,
                    transform: isSounding ? 'scale(1.08)' : 'scale(1)',
                    transition: 'transform 0.12s, background 0.12s, border-color 0.12s',
                  }}
                >
                  {done ? pitch.label : idx === 0 ? pitch.label : idx + 1}
                </div>
                <span
                  style={{
                    fontSize: '11px',
                    color: done || isCurrent ? 'var(--ink-2)' : 'var(--ink-3)',
                  }}
                >
                  {done ? (lbl.secondary ?? pitch.solfege) : idx === 0 ? '起点' : `第 ${idx + 1} 音`}
                </span>
              </div>
            );
          })}
        </div>

        {melodyFeedback && (
          <div class={`feedback-box ${melodyFeedback.kind}`}>
            <span>{melodyFeedback.text}</span>
          </div>
        )}

        {melodyCompleted && (
          <div
            class="sheet-stage"
            data-testid="ear-melody-staff"
            style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
          >
            <div class="section-rule">
              <h3 class="section-title">五线谱对照</h3>
              <span class="mono" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
                高音谱号 · C4–G4
              </span>
            </div>

            <StaffView
              mode="treble"
              showAnchorGuides={prefs.hintLevel !== 'bare'}
              ariaLabel="模弹旋律五线谱"
              notes={q.notes.map((pitch) => {
                const lbl = formatPitchLabel(pitch, prefs.displayMode);
                return {
                  pitches: [pitch],
                  clef: 'treble',
                  duration: 'quarter',
                  highlight: 'correct',
                  label: lbl.secondary ? `${lbl.primary}/${lbl.secondary}` : lbl.primary,
                };
              })}
            />

            <div class="row-between">
              <button
                type="button"
                class="secondary-btn"
                onClick={() => playQuestionAudio(q)}
              >
                重听旋律
              </button>
              <button
                type="button"
                data-testid="ear-next-btn"
                class="primary-btn"
                onClick={handleAdvanceNext}
              >
                {isLastQuestion ? '查看本轮总结' : '下一题'}
              </button>
            </div>
          </div>
        )}

        <div class="thumb-dock" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ fontSize: '12px', color: 'var(--ink-3)' }}>
            {melodyCompleted
              ? '旋律已完成，可继续点按琴键试弹'
              : '在 C4–G4 五指范围逐音弹出，起点键已高亮标出'}
          </div>
          <PianoKeyboard
            startMidi={60}
            whiteKeyCount={8}
            preferFlat={preferFlat}
            displayMode={prefs.displayMode}
            hintLevel={prefs.hintLevel}
            highlightMidis={highlightMidis}
            correctMidis={correctMidis}
            wrongMidis={wrongMidis}
            fingerLabels={fingerLabels}
            onPress={handleMelodyKeyPress}
          />
        </div>
      </div>
    );
  };

  return (
    <div class="drill-layout">
      {prefs.muted && (
        <div class="banner-warn" data-testid="ear-mute-banner" role="alert">
          <span>当前处于静音模式，听觉训练需开启声音</span>
          <button
            type="button"
            class="pill-btn warn"
            style={{ flexShrink: 0 }}
            onClick={() => {
              audioEngine.setMuted(false);
              audioEngine.unlock();
              onUpdatePrefs({ muted: false });
            }}
          >
            开启声音
          </button>
        </div>
      )}

      <header class="page-masthead">
        <div>
          <div class="page-kicker">EAR TRAINING</div>
          <h1 class="page-title">听觉训练</h1>
        </div>
        {!session.finished ? (
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div
              class="mono tnum"
              style={{
                fontSize: '15px',
                fontWeight: 600,
                color: 'var(--ink)',
                letterSpacing: '0.04em',
                lineHeight: 1.2,
              }}
            >
              {currentNum} / {totalNum}
            </div>
            <div
              class="mono tnum"
              style={{
                fontSize: '11px',
                color: 'var(--ink-3)',
                marginTop: '3px',
              }}
            >
              {session.isMistakePractice ? '错题 · ' : ''}
              {accuracyPct}%
              {session.streak > 0 ? ` · 连对 ${session.streak}` : ''}
            </div>
          </div>
        ) : (
          <span
            class="mono"
            style={{
              fontSize: '11px',
              color: 'var(--ink-3)',
              letterSpacing: '0.08em',
            }}
          >
            COMPLETE
          </span>
        )}
      </header>

      <div class="underline-tabs" role="tablist" aria-label="听觉训练模式">
        {EAR_MODES.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={mode === item.id}
            data-testid={`ear-sub-${item.id}`}
            class={`underline-tab ${mode === item.id ? 'active' : ''}`}
            onClick={() => handleModeSelect(item.id)}
          >
            {item.shortTitle}
          </button>
        ))}
      </div>

      {session.finished ? (
        <div
          data-testid="ear-summary-card"
          style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
        >
          <div class="section-rule">
            <h2 class="section-title">本轮总结</h2>
            <span class="mono" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
              {activeMeta.title}
            </span>
          </div>

          <div class="stat-grid">
            <div class="stat-tile">
              <div class="stat-val">{accuracyPct}%</div>
              <div class="stat-lbl">正确率</div>
            </div>
            <div class="stat-tile">
              <div class="stat-val">
                {session.correctCount}/{session.totalQuestions}
              </div>
              <div class="stat-lbl">答对题数</div>
            </div>
            <div class="stat-tile">
              <div class="stat-val">{session.bestStreak}</div>
              <div class="stat-lbl">最高连击</div>
            </div>
          </div>

          {session.mistakes.length > 0 ? (
            <div class="feedback-box info">
              <strong>本轮易混记录</strong>
              {session.mistakes.map((m) => (
                <div key={m.key} class="row-between" style={{ fontSize: '13px' }}>
                  <span>{m.label}</span>
                  <span class="mono tnum" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
                    错 {m.count} 次
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div class="feedback-box correct">
              <strong>本轮全部答对</strong>
              <span>可提高难度跨度，或切换至下一项听觉练习。</span>
            </div>
          )}

          <div class="row-between" style={{ paddingTop: '4px' }}>
            {session.retryQueue.length > 0 && (
              <button
                type="button"
                class="secondary-btn"
                onClick={handleStartMistakeReview}
              >
                复习错题（{session.retryQueue.length}）
              </button>
            )}
            <button
              type="button"
              data-testid="ear-restart-btn"
              class="primary-btn"
              style={{ marginLeft: 'auto' }}
              onClick={() => startFreshSession(mode)}
            >
              再来一轮
            </button>
          </div>
        </div>
      ) : (
        <>
          {question.kind === 'direction' && renderDirectionDrill(question)}
          {question.kind === 'quality' && renderQualityDrill(question)}
          {question.kind === 'melody' && renderMelodyDrill(question)}
        </>
      )}
    </div>
  );
}
