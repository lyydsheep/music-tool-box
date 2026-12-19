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
  const [_melodyHadError, setMelodyHadError] = useState(false);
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
    setMelodyHadError(false);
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

    const stepResult = evaluateMelodyStep(question, ms.step, midi);
    clearFlashTimer();

    if (stepResult.correct) {
      triggerHaptic('success');
      ms.step = stepResult.nextIndex;
      setMelodyWrongMidi(null);
      setMelodyFlashCorrectMidi(midi);
      setMelodyStep(stepResult.nextIndex);
      setMelodyFeedback({ kind: 'correct', text: stepResult.hintZh });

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
      setMelodyHadError(true);
      setMelodyWrongMidi(midi);
      setMelodyFlashCorrectMidi(null);
      triggerDotsShake();
      setMelodyFeedback({ kind: 'wrong', text: stepResult.hintZh });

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

  const renderDirectionDrill = (q: DirectionQuestion) => {
    const firstLbl = formatPitchLabel(q.first, prefs.displayMode);
    const secondLbl = formatPitchLabel(q.second, prefs.displayMode);
    const isSame = q.first.midi === q.second.midi;
    const fingerLabels: Record<number, string> = isSame
      ? { [q.first.midi]: '同' }
      : { [q.first.midi]: '1', [q.second.midi]: '2' };

    return (
      <>
        <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div class="row-between">
            <span class="section-sub">难度跨度</span>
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
            style={{
              background: 'var(--bg-subtle)',
              borderRadius: 'var(--radius-md)',
              padding: '14px 12px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <div class="row-wrap" style={{ justifyContent: 'center', gap: '12px' }}>
              {[0, 1].map((idx) => {
                const isPlayingThis = playingStep === idx;
                const revealedPitch = idx === 0 ? q.first : q.second;
                const revealedLbl = idx === 0 ? firstLbl : secondLbl;
                return (
                  <div
                    key={idx}
                    style={{
                      minWidth: '92px',
                      padding: '8px 12px',
                      borderRadius: '12px',
                      border: `1.5px solid ${
                        isPlayingThis
                          ? 'var(--accent)'
                          : dirReveal
                            ? idx === 0
                              ? '#2563EB'
                              : '#15803D'
                            : 'var(--border-soft)'
                      }`,
                      background: isPlayingThis ? 'var(--accent-soft)' : 'var(--bg-card)',
                      textAlign: 'center',
                      transition: 'transform 0.12s, background 0.12s',
                      transform: isPlayingThis ? 'scale(1.04)' : 'scale(1)',
                    }}
                  >
                    <div style={{ fontSize: '11px', color: 'var(--ink-secondary)' }}>
                      第 {idx + 1} 音
                    </div>
                    <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '2px' }}>
                      {dirReveal
                        ? `${revealedPitch.name} (${revealedLbl.secondary ?? revealedPitch.solfege})`
                        : isPlayingThis
                          ? '发声中…'
                          : '？'}
                    </div>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              data-testid="ear-play-btn"
              class="primary-btn"
              style={{ width: '100%', maxWidth: '240px' }}
              onClick={() => playQuestionAudio(q)}
            >
              {hasPlayed ? '重听题目' : '播放题目'}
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
                { id: 'higher', label: '更高', sub: '第二个音更高 ↑' },
                { id: 'same', label: '相同', sub: '两个音一样 =' },
                { id: 'lower', label: '更低', sub: '第二个音更低 ↓' },
              ] as const
            ).map((opt) => {
              const isChosen = dirReveal?.chosen === opt.id;
              const isExpected = dirReveal?.evalResult.expected === opt.id;
              let borderColor = 'var(--border-soft)';
              let background = 'var(--bg-card)';
              let color = 'var(--ink-primary)';
              if (dirReveal) {
                if (isExpected) {
                  borderColor = '#15803D';
                  background = 'var(--success-soft)';
                  color = '#166534';
                } else if (isChosen) {
                  borderColor = '#DC2626';
                  background = 'var(--danger-soft)';
                  color = '#991B1B';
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
                    border: `1.5px solid ${borderColor}`,
                    background,
                    color,
                    borderRadius: 'var(--radius-md)',
                    padding: '14px 6px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '4px',
                    fontWeight: 700,
                    fontSize: '16px',
                    opacity: dirReveal && !isExpected && !isChosen ? 0.65 : 1,
                  }}
                >
                  <span>{opt.label}</span>
                  <span style={{ fontSize: '11px', fontWeight: 500, opacity: 0.8 }}>
                    {opt.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {dirReveal && (
          <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div class={`feedback-box ${dirReveal.evalResult.correct ? 'correct' : 'wrong'}`}>
              <strong>{dirReveal.evalResult.correct ? '回答正确' : '再听一次对照'}</strong>
              <span>{dirReveal.evalResult.explanationZh}</span>
            </div>

            <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
              琴键对照（蓝=第 1 音，绿=第 2 音；点按琴键可自由对比音高）：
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

            <div class="row-between">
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
      </>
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

    return (
      <>
        <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div class="row-between" style={{ flexWrap: 'wrap' }}>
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
            style={{
              background: 'var(--bg-subtle)',
              borderRadius: 'var(--radius-md)',
              padding: '14px 12px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <div style={{ fontSize: '13px', color: 'var(--ink-secondary)', textAlign: 'center' }}>
              {q.subTrack === 'chord-color'
                ? '听整体色彩：明亮开朗（大三）还是柔和忧伤（小三）？'
                : '听两个音的宽窄距离：纯八度、纯五度、大三度还是大二度？'}
            </div>
            <button
              type="button"
              data-testid="ear-play-btn"
              class="primary-btn"
              style={{ width: '100%', maxWidth: '240px' }}
              onClick={() => playQuestionAudio(q)}
            >
              {playingStep !== null
                ? '正在播放…'
                : hasPlayed
                  ? `重听（${playbackStyle === 'block' ? '柱式' : '琶音'}）`
                  : `播放题目（${playbackStyle === 'block' ? '柱式' : '琶音'}）`}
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
              let borderColor = 'var(--border-soft)';
              let background = 'var(--bg-card)';
              let color = 'var(--ink-primary)';
              if (qualReveal) {
                if (isExpected) {
                  borderColor = '#15803D';
                  background = 'var(--success-soft)';
                  color = '#166534';
                } else if (isChosen) {
                  borderColor = '#DC2626';
                  background = 'var(--danger-soft)';
                  color = '#991B1B';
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
                    border: `1.5px solid ${borderColor}`,
                    background,
                    color,
                    borderRadius: 'var(--radius-md)',
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                    opacity: qualReveal && !isExpected && !isChosen ? 0.65 : 1,
                  }}
                >
                  <span style={{ fontSize: '15px', fontWeight: 700 }}>{choice.title}</span>
                  <span style={{ fontSize: '12px', opacity: 0.8, lineHeight: 1.35 }}>
                    {choice.moodZh}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {qualReveal && (
          <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div class={`feedback-box ${qualReveal.evalResult.correct ? 'correct' : 'wrong'}`}>
              <strong>{qualReveal.evalResult.correct ? '分辨准确' : '答案揭晓'}</strong>
              <span>{qualReveal.evalResult.explanationZh}</span>
            </div>

            <div class="row-between">
              <span style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
                组成音位置（蓝=根音，绿=上方音）：
              </span>
              <div class="chip-row">
                {q.pitches.map((p) => (
                  <span key={p.midi} class="stage-badge">
                    {p.name} · {p.solfegeLabel}
                  </span>
                ))}
              </div>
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

            <div class="row-between">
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
      </>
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
        <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div class="row-between">
            <span class="stage-badge" data-testid="ear-melody-start-badge">
              起点提示：{q.startNote.name}（{startLbl.secondary ?? q.startNote.solfege}）
            </span>
            <button
              type="button"
              data-testid="ear-play-btn"
              class="primary-btn"
              style={{ padding: '7px 14px', fontSize: '13px' }}
              onClick={() => playQuestionAudio(q)}
            >
              {playingStep !== null ? '播放中…' : hasPlayed ? '重听旋律' : '播放旋律'}
            </button>
          </div>

          <div
            data-testid="ear-melody-dots"
            class={isShaking ? 'ear-shake' : undefined}
            style={{
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              gap: '12px',
              padding: '10px 6px',
              background: 'var(--bg-subtle)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            {q.notes.map((pitch, idx) => {
              const done = idx < melodyStep || melodyCompleted;
              const isCurrent = !melodyCompleted && idx === melodyStep;
              const isSounding = playingStep === idx;
              const lbl = formatPitchLabel(pitch, prefs.displayMode);

              return (
                <div
                  key={`${q.id}-dot-${idx}`}
                  data-testid={`ear-melody-dot-${idx}`}
                  data-status={done ? 'done' : isCurrent ? 'current' : 'pending'}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <div
                    style={{
                      width: '38px',
                      height: '38px',
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 700,
                      fontSize: '13px',
                      border: `2px solid ${
                        done
                          ? '#15803D'
                          : isSounding || isCurrent
                            ? 'var(--accent)'
                            : 'var(--border-soft)'
                      }`,
                      background: done
                        ? 'var(--success-soft)'
                        : isSounding
                          ? 'var(--accent-soft)'
                          : 'var(--bg-card)',
                      color: done ? '#166534' : isCurrent ? 'var(--accent)' : 'var(--ink-muted)',
                      transform: isSounding ? 'scale(1.1)' : 'scale(1)',
                      transition: 'transform 0.12s, background 0.12s',
                    }}
                  >
                    {done ? pitch.label : idx === 0 ? pitch.label : idx + 1}
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--ink-secondary)' }}>
                    {done ? (lbl.secondary ?? pitch.solfege) : idx === 0 ? '起点' : `第${idx + 1}音`}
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
        </div>

        {melodyCompleted && (
          <div
            class="paper-card"
            data-testid="ear-melody-staff"
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div class="section-head" style={{ marginBottom: 0 }}>
              <h3 class="section-title">听觉 → 五线谱对照</h3>
              <span class="section-sub">高音谱号 · C4–G4</span>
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

        <div class="paper-card thumb-dock" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
            {melodyCompleted
              ? '旋律已完整弹出！可以继续点按琴键试弹：'
              : '在下方 C 大调五指范围（C4–G4）逐个弹出你听到的旋律：'}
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
          <span>当前处于静音通勤模式，听觉训练建议戴耳机并开启声音</span>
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
            立即开启声音
          </button>
        </div>
      )}

      <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div class="section-head" style={{ marginBottom: 0 }}>
          <div>
            <h2 class="section-title">听觉训练 · {activeMeta.title}</h2>
            <p class="section-sub">{activeMeta.subtitle}</p>
          </div>
        </div>

        <div
          class="segmented"
          style={{ width: '100%', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)' }}
          role="tablist"
          aria-label="听觉训练模式"
        >
          {EAR_MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`ear-sub-${item.id}`}
              class={mode === item.id ? 'active' : ''}
              onClick={() => handleModeSelect(item.id)}
            >
              {item.shortTitle}
            </button>
          ))}
        </div>

        {!session.finished && (
          <div class="row-between" style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
            <span>
              {session.isMistakePractice ? '错题巩固 ' : '本轮进度 '}
              <strong>
                {Math.min(session.questionIndex + 1, session.totalQuestions)} / {session.totalQuestions}
              </strong>
            </span>
            <div class="row-wrap" style={{ gap: '6px' }}>
              <span class="pill-btn">正确率 {accuracyPct}%</span>
              <span class={`pill-btn ${session.streak >= 3 ? 'active' : ''}`}>
                连击 {session.streak}
              </span>
            </div>
          </div>
        )}
      </div>

      {session.finished ? (
        <div
          class="paper-card"
          data-testid="ear-summary-card"
          style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
        >
          <div class="section-head" style={{ marginBottom: 0 }}>
            <h3 class="section-title">本轮听觉训练完成</h3>
            <span class="stage-badge">{activeMeta.title}</span>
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
              <strong>本轮易混点：</strong>
              {session.mistakes.map((m) => (
                <span key={m.key}>
                  • {m.label}（错 {m.count} 次）
                </span>
              ))}
            </div>
          ) : (
            <div class="feedback-box correct">
              <strong>全对通关！</strong>
              <span>你的耳朵越来越敏锐了，可以试着提高难度或切换到下一个听觉练习。</span>
            </div>
          )}

          <div class="row-between">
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

          <div
            style={{
              fontSize: '12px',
              color: 'var(--ink-secondary)',
              padding: '0 4px',
              lineHeight: 1.45,
            }}
          >
            小贴士：{activeMeta.tipZh}
          </div>
        </>
      )}
    </div>
  );
}
