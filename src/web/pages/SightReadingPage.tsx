import { useEffect, useRef, useState } from 'preact/hooks';
import {
  SIGHT_STAGES,
  SightQuestion,
  SightStageConfig,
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
  averageReactionMs,
  createSession,
  reduceSession,
} from '../../core/engine/session';
import { BEGINNER_INTERVALS, KEY_SIGNATURES } from '../../core/music/keys';
import { formatPitchLabel } from '../../core/music/pitch';
import { StaffNoteInput } from '../../core/engraving/staffLayout';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { UserPreferences } from '../../adapters/preferences';
import { StaffView } from '../components/StaffView';
import { PianoKeyboard } from '../components/PianoKeyboard';

export interface SightReadingPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onOpenTheoryCard: (cardId: string) => void;
}

const SPRINT_DURATION_SEC = 60;

export function SightReadingPage(props: SightReadingPageProps) {
  const [mode, setMode] = useState<SessionMode>('10-quiz');
  const [activeStageId, setActiveStageId] = useState<SightStageId | null>(null);
  const [session, setSession] = useState<SessionState<SightQuestion> | null>(null);
  const [sprintRemainingSec, setSprintRemainingSec] = useState<number>(SPRINT_DURATION_SEC);
  const [phraseCursor, setPhraseCursor] = useState<number>(0);
  const [collectedMidis, setCollectedMidis] = useState<number[]>([]);
  const [showIntAnchor, setShowIntAnchor] = useState<boolean>(true);
  const [flashCorrect, setFlashCorrect] = useState<{ text: string; midis: number[] } | null>(null);

  // Refs prevent stale closures when multi-touch fires several onPress events within one frame.
  const sessionRef = useRef<SessionState<SightQuestion> | null>(null);
  const phraseCursorRef = useRef<number>(0);
  const collectedMidisRef = useRef<number[]>([]);
  const hadWrongInQuestionRef = useRef<boolean>(false);
  const sprintEndsAtRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  sessionRef.current = session;

  const clearFlashTimer = () => {
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = null;
    }
  };

  const triggerFlash = (text: string, midis: number[]) => {
    clearFlashTimer();
    setFlashCorrect({ text, midis });
    flashTimerRef.current = window.setTimeout(() => {
      setFlashCorrect(null);
      flashTimerRef.current = null;
    }, 520);
  };

  const resetQuestionProgress = () => {
    phraseCursorRef.current = 0;
    collectedMidisRef.current = [];
    hadWrongInQuestionRef.current = false;
    setPhraseCursor(0);
    setCollectedMidis([]);
  };

  useEffect(() => {
    return () => {
      clearFlashTimer();
    };
  }, []);

  const finishSprintNow = () => {
    const cur = sessionRef.current;
    if (!cur || cur.mode !== '60s-sprint' || cur.phase === 'round-summary') return;
    sprintEndsAtRef.current = null;
    setSprintRemainingSec(0);
    clearFlashTimer();
    setFlashCorrect(null);
    const finished = reduceSession(cur, { type: 'FINISH_SPRINT' });
    sessionRef.current = finished;
    setSession((prev) =>
      prev && prev.phase !== 'round-summary' ? reduceSession(prev, { type: 'FINISH_SPRINT' }) : prev,
    );
  };

  useEffect(() => {
    if (!session || session.mode !== '60s-sprint') return;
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
  }, [session?.mode, session?.phase]);

  const startStage = (
    stageId: SightStageId,
    overrideMode?: SessionMode,
    forceSkipIntro = false,
  ) => {
    const selectedMode = overrideMode ?? mode;
    const firstQuestion = generateSightQuestion(stageId);
    const showIntro = !forceSkipIntro && !props.prefs.seenIntroIds.includes(stageId);
    const now = Date.now();

    clearFlashTimer();
    setFlashCorrect(null);
    resetQuestionProgress();

    const nextSession = createSession<SightQuestion>({
      exerciseId: stageId,
      mode: selectedMode,
      firstQuestion,
      showIntro,
      nowMs: now,
      totalQuestions: 10,
    });

    if (!showIntro && selectedMode === '60s-sprint') {
      sprintEndsAtRef.current = now + SPRINT_DURATION_SEC * 1000;
      setSprintRemainingSec(SPRINT_DURATION_SEC);
    } else {
      sprintEndsAtRef.current = null;
      setSprintRemainingSec(SPRINT_DURATION_SEC);
    }

    setActiveStageId(stageId);
    setSession(nextSession);
    sessionRef.current = nextSession;
  };

  const handleBackToLauncher = () => {
    clearFlashTimer();
    sprintEndsAtRef.current = null;
    setFlashCorrect(null);
    resetQuestionProgress();
    setActiveStageId(null);
    setSession(null);
    sessionRef.current = null;
  };

  const handleDismissIntro = () => {
    const cur = sessionRef.current;
    if (!cur || !activeStageId) return;
    audioEngine.unlock();
    const now = Date.now();

    if (!props.prefs.seenIntroIds.includes(activeStageId)) {
      props.onUpdatePrefs({
        seenIntroIds: [...props.prefs.seenIntroIds, activeStageId],
      });
    }

    if (cur.mode === '60s-sprint') {
      sprintEndsAtRef.current = now + SPRINT_DURATION_SEC * 1000;
      setSprintRemainingSec(SPRINT_DURATION_SEC);
    }

    const updated = reduceSession(cur, { type: 'DISMISS_INTRO', nowMs: now });
    setSession(updated);
    sessionRef.current = updated;
  };

  const buildNextQuestion = (cur: SessionState<SightQuestion>, stageId: SightStageId): SightQuestion => {
    if (cur.isMistakePractice) {
      const nextIndex = cur.questionIndex + 1;
      const queued = cur.reviewQuestions[nextIndex];
      if (queued) return queued;
      return cur.currentQuestion;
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
    triggerFlash(flashText, flashMidis);

    const updated = wasRetry
      ? reduceSession(cur, { type: 'RETRY_RESOLVED', nowMs: now, nextQuestion: nextQ })
      : reduceSession(cur, { type: 'ANSWER_CORRECT', nowMs: now, nextQuestion: nextQ });
    setSession(updated);
    sessionRef.current = updated;
  };

  const handleKeyPress = (midi: number) => {
    const cur = sessionRef.current;
    if (!cur || !activeStageId) return;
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
    const isDualRow =
      Boolean(getSightStage(activeStageId).supportsDualRowToggle) && props.prefs.dualRowGrandStaff;

    const evalRes = evaluateSightKeyPress(q, midi, {
      dualRowGrandStaff: isDualRow,
      progressIndex: phraseCursorRef.current,
      collectedMidis: collectedMidisRef.current,
    });

    if (evalRes.status === 'reference') {
      audioEngine.playNote(q.anchorPitch?.midi ?? midi, { durationSec: 0.65, velocity: 0.72 });
      triggerHaptic('tap');
      return;
    }

    if (evalRes.status === 'wrong') {
      audioEngine.playNote(midi, { durationSec: 0.35, velocity: 0.34 });
      triggerHaptic('error');
      hadWrongInQuestionRef.current = true;
      clearFlashTimer();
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
      audioEngine.playNote(midi, { durationSec: 0.55, velocity: 0.72 });
      triggerHaptic('tap');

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
      audioEngine.playChord(q.targetMidis, { arpeggiateMs: 22, durationSec: 0.95, velocity: 0.75 });
      completeCurrentQuestion(
        cur,
        activeStageId,
        `✓ ${q.chordNameZh ?? q.chordSymbol ?? '三和弦'} 正确！`,
        q.targetMidis,
      );
    } else if (q.kind === 'interval' && q.interval) {
      audioEngine.playNote(midi, { durationSec: 0.75, velocity: 0.76 });
      completeCurrentQuestion(
        cur,
        activeStageId,
        `✓ ${q.interval.nameZh}（${q.pitches[0]!.label} → ${q.pitches[1]!.label}）正确！`,
        [midi],
      );
    } else if (q.kind === 'phrase') {
      audioEngine.playNote(midi, { durationSec: 0.75, velocity: 0.76 });
      completeCurrentQuestion(cur, activeStageId, '✓ 短乐句连弹完成！', [midi]);
    } else {
      const target = q.pitches[0]!;
      const soundMidi =
        q.kind === 'single-note' && q.staffMode === 'grand' && !isDualRow ? target.midi : midi;
      audioEngine.playNote(soundMidi, { durationSec: 0.7, velocity: 0.76 });
      completeCurrentQuestion(
        cur,
        activeStageId,
        `✓ ${target.label}（${target.solfegeLabel}）正确！`,
        [midi],
      );
    }
  };

  const handleIntervalChoice = (intervalId: string) => {
    const cur = sessionRef.current;
    if (!cur || !activeStageId) return;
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
        `✓ ${q.interval.nameZh}（${q.pitches[0]!.label} → ${q.pitches[1]!.label}）正确！`,
        [q.pitches[1]!.midi],
      );
    } else if (res.feedback) {
      triggerHaptic('error');
      hadWrongInQuestionRef.current = true;
      clearFlashTimer();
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
    if (!cur || cur.retryQueue.length === 0) return;
    audioEngine.unlock();
    clearFlashTimer();
    setFlashCorrect(null);
    resetQuestionProgress();
    sprintEndsAtRef.current = null;
    const updated = reduceSession(cur, { type: 'START_MISTAKE_REVIEW', nowMs: Date.now() });
    setSession(updated);
    sessionRef.current = updated;
  };

  const handleToggleModeInIntro = (nextMode: SessionMode) => {
    setMode(nextMode);
    if (activeStageId && session?.phase === 'intro-card') {
      startStage(activeStageId, nextMode, false);
    }
  };

  // --- Stage Grid Launcher ---
  if (!activeStageId || !session) {
    const basicStages = SIGHT_STAGES.filter((s) => s.group === 'basic');
    const advancedStages = SIGHT_STAGES.filter((s) => s.group === 'advanced');

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div class="paper-card">
          <div class="row-between" style={{ alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div style={{ minWidth: 0 }}>
              <h2 class="section-title">识谱实战</h2>
              <p class="section-sub" style={{ marginTop: '2px' }}>
                按关卡循序渐进，选好局制直接开练
              </p>
            </div>
            <div class="segmented" role="tablist" aria-label="练习模式">
              <button
                type="button"
                class={mode === '10-quiz' ? 'active' : ''}
                data-testid="sight-mode-10"
                onClick={() => setMode('10-quiz')}
              >
                10 题短局
              </button>
              <button
                type="button"
                class={mode === '60s-sprint' ? 'active' : ''}
                data-testid="sight-mode-60"
                onClick={() => setMode('60s-sprint')}
              >
                60 秒冲刺
              </button>
            </div>
          </div>
        </div>

        <section>
          <div class="section-head">
            <h3 class="section-title">基础闯关（L0 到 L7）</h3>
            <span class="section-sub">琴键 → 锚点 → 双手 → 升降调号</span>
          </div>
          <div class="grid-2">
            {basicStages.map((stage) => (
              <StageCardButton key={stage.id} stage={stage} onSelect={() => startStage(stage.id)} />
            ))}
          </div>
        </section>

        <section>
          <div class="section-head">
            <h3 class="section-title">看谱进阶（音程 / 乐句 / 三和弦）</h3>
            <span class="section-sub">从单音升级到成组读谱</span>
          </div>
          <div class="grid-2">
            {advancedStages.map((stage) => (
              <StageCardButton key={stage.id} stage={stage} onSelect={() => startStage(stage.id)} />
            ))}
          </div>
        </section>
      </div>
    );
  }

  const stage = getSightStage(activeStageId);

  // --- Intro Card Phase ---
  if (session.phase === 'intro-card') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div class="row-between">
          <button type="button" class="pill-btn" onClick={handleBackToLauncher}>
            ← 返回关卡
          </button>
          <div class="segmented" role="tablist" aria-label="练习模式">
            <button
              type="button"
              class={mode === '10-quiz' ? 'active' : ''}
              data-testid="sight-mode-10"
              onClick={() => handleToggleModeInIntro('10-quiz')}
            >
              10 题短局
            </button>
            <button
              type="button"
              class={mode === '60s-sprint' ? 'active' : ''}
              data-testid="sight-mode-60"
              onClick={() => handleToggleModeInIntro('60s-sprint')}
            >
              60 秒冲刺
            </button>
          </div>
        </div>

        <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div class="row-wrap">
            <span class="stage-badge">{stage.badge}</span>
            <span style={{ fontSize: '12px', color: 'var(--ink-secondary)', fontWeight: 600 }}>
              15 秒微提示
            </span>
          </div>
          <h2 class="section-title" style={{ fontSize: '18px' }}>
            {stage.title} · {stage.introTitle}
          </h2>
          <ul
            style={{
              margin: 0,
              paddingLeft: '18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              fontSize: '13px',
              lineHeight: 1.5,
              color: 'var(--ink-secondary)',
            }}
          >
            {stage.introBullets.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>

          <div class="row-wrap" style={{ marginTop: '4px' }}>
            <button
              type="button"
              class="primary-btn"
              data-testid="sight-start-btn"
              onClick={handleDismissIntro}
              style={{ flex: 1 }}
            >
              开始练习
            </button>
            <button
              type="button"
              class="secondary-btn"
              data-testid="sight-theory-link"
              onClick={() => props.onOpenTheoryCard(stage.theoryCardId)}
            >
              查看完整乐理卡
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Round Summary Phase ---
  if (session.phase === 'round-summary') {
    const totalAttempts = session.correctCount + session.wrongCount;
    const accuracy =
      totalAttempts === 0 ? 0 : Math.round((session.correctCount / totalAttempts) * 100);
    const avgMs = averageReactionMs(session.reactionTimesMs);

    return (
      <div
        class="paper-card"
        data-testid="sight-summary"
        style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
      >
        <div class="row-between">
          <div>
            <span class="stage-badge">{stage.badge}</span>
            <h2 class="section-title" style={{ fontSize: '18px', marginTop: '4px' }}>
              {session.isMistakePractice ? `${stage.title} · 错音重练完成` : `${stage.title} · 练习结算`}
            </h2>
          </div>
          <span class="section-sub">
            {session.mode === '60s-sprint' ? '60 秒冲刺' : `${session.totalQuestions} 题短局`}
          </span>
        </div>

        <div class="stat-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
          <div class="stat-tile">
            <div class="stat-val">{accuracy}%</div>
            <div class="stat-lbl">正确率</div>
          </div>
          <div class="stat-tile">
            <div class="stat-val">{session.correctCount}</div>
            <div class="stat-lbl">一次答对题数</div>
          </div>
          <div class="stat-tile">
            <div class="stat-val">{avgMs > 0 ? `${(avgMs / 1000).toFixed(2)}s` : '--'}</div>
            <div class="stat-lbl">平均反应</div>
          </div>
          <div class="stat-tile">
            <div class="stat-val">{session.bestStreak}</div>
            <div class="stat-lbl">最高连对</div>
          </div>
        </div>

        <div>
          <h3 class="section-title" style={{ fontSize: '14px', marginBottom: '6px' }}>
            本局错音记录
          </h3>
          {session.mistakes.length === 0 ? (
            <div class="feedback-box correct">本局零失误，读谱手感非常稳！</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {session.mistakes.map((m) => (
                <div
                  key={m.key}
                  class="row-between"
                  style={{
                    padding: '8px 10px',
                    borderRadius: '10px',
                    background: 'var(--bg-subtle)',
                    fontSize: '13px',
                  }}
                >
                  <span style={{ fontWeight: 600 }}>{m.label}</span>
                  <div class="row-wrap" style={{ gap: '6px' }}>
                    <span style={{ color: 'var(--danger)', fontWeight: 600, fontSize: '12px' }}>
                      错 {m.count} 次
                    </span>
                    <button
                      type="button"
                      class="pill-btn"
                      onClick={() => props.onOpenTheoryCard(m.theoryCardId ?? stage.theoryCardId)}
                    >
                      看原理
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {session.retryQueue.length > 0 && (
            <button
              type="button"
              class="primary-btn"
              data-testid="sight-retry-mistakes"
              onClick={handleStartMistakeReview}
            >
              重练本局错音（{session.retryQueue.length} 题）
            </button>
          )}
          <div class="row-wrap">
            <button
              type="button"
              class={session.retryQueue.length > 0 ? 'secondary-btn' : 'primary-btn'}
              style={{ flex: 1 }}
              onClick={() => startStage(stage.id, mode, true)}
            >
              再来一局
            </button>
            <button
              type="button"
              class="secondary-btn"
              style={{ flex: 1 }}
              onClick={handleBackToLauncher}
            >
              返回关卡
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Active & Wrong-Retry Phases ---
  const q = session.currentQuestion;
  const isDualRow = Boolean(stage.supportsDualRowToggle) && props.prefs.dualRowGrandStaff;
  const keyboardStartMidi =
    stage.id === 'L7' ? (q.clef === 'bass' ? 48 : 60) : stage.keyboardStartMidi;

  const staffNotes = buildStaffNotes(q, session.phase, phraseCursor, collectedMidis, props.prefs);
  const preferFlatKeyboard =
    stage.id === 'L7' &&
    (q.keySignature === 'F' ||
      q.keySignature === 'Bb' ||
      q.pitches.some((p) => p.accidental === -1));

  // Compute keyboard highlights cleanly (also adapts immediately if user toggles L6 dual-row during wrong-retry).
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
  } else if (q.kind === 'interval' && q.anchorPitch && showIntAnchor && props.prefs.hintLevel !== 'bare') {
    highlightMidis = [q.anchorPitch.midi];
  }

  const correctMidis =
    q.kind === 'chord' ? collectedMidis : flashCorrect ? flashCorrect.midis : undefined;
  const wrongMidis =
    session.phase === 'wrong-retry' && session.wrongFeedback?.wrongMidi !== undefined
      ? [session.wrongFeedback.wrongMidi]
      : undefined;

  const progressText = session.isMistakePractice
    ? `错音 ${Math.min(session.questionIndex + 1, session.totalQuestions)}/${session.totalQuestions}`
    : session.mode === '60s-sprint'
      ? `${sprintRemainingSec}s · 对 ${session.correctCount}`
      : `第 ${Math.min(session.questionIndex + 1, session.totalQuestions)}/${session.totalQuestions} 题`;

  return (
    <div class="drill-layout" style={{ gap: '10px' }}>
      {/* Drill Top Header */}
      <div class="row-between">
        <button type="button" class="pill-btn" onClick={handleBackToLauncher}>
          ← 关卡
        </button>
        <div class="row-wrap" style={{ gap: '6px' }}>
          <span class="stage-badge">{stage.badge}</span>
          <span style={{ fontSize: '13px', fontWeight: 700 }}>{stage.title}</span>
        </div>
        <span
          class={`pill-btn ${session.mode === '60s-sprint' && sprintRemainingSec <= 10 ? 'warn' : ''}`}
          style={{ cursor: 'default' }}
        >
          {progressText}
        </span>
      </div>

      {/* Stage-specific toggles & streak bar */}
      {(stage.supportsDualRowToggle || stage.id === 'INT' || session.streak >= 2) && (
        <div class="row-between">
          <div class="row-wrap" style={{ gap: '6px' }}>
            {stage.supportsDualRowToggle && (
              <button
                type="button"
                class={`pill-btn ${props.prefs.dualRowGrandStaff ? 'active' : ''}`}
                data-testid="sight-dual-toggle"
                aria-label="切换单排音级与双排八度键盘"
                onClick={() =>
                  props.onUpdatePrefs({ dualRowGrandStaff: !props.prefs.dualRowGrandStaff })
                }
              >
                {props.prefs.dualRowGrandStaff ? '双排八度' : '单排音级'}
              </button>
            )}
            {stage.id === 'INT' && (
              <>
                <button
                  type="button"
                  class={`pill-btn ${showIntAnchor ? 'active' : ''}`}
                  onClick={() => setShowIntAnchor((v) => !v)}
                >
                  {showIntAnchor ? '已标起始键' : '隐藏起始键'}
                </button>
                {q.anchorPitch && (
                  <button
                    type="button"
                    class="pill-btn"
                    data-testid="sight-int-play-anchor"
                    onClick={() => {
                      audioEngine.unlock();
                      audioEngine.playNote(q.anchorPitch!.midi, { durationSec: 0.7, velocity: 0.74 });
                      triggerHaptic('tap');
                    }}
                  >
                    听起始音
                  </button>
                )}
              </>
            )}
          </div>
          {session.streak >= 2 && (
            <span
              style={{
                fontSize: '12px',
                fontWeight: 700,
                color: 'var(--amber)',
                background: 'var(--amber-soft)',
                padding: '3px 8px',
                borderRadius: '999px',
              }}
            >
              连对 {session.streak}
            </span>
          )}
        </div>
      )}

      {/* Question Card */}
      <div class="paper-card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {q.staffMode === 'none' ? (
          <WarmupPrompt question={q} displayMode={props.prefs.displayMode} />
        ) : (
          <>
            <QuestionSubHeader
              question={q}
              phraseCursor={phraseCursor}
              collectedCount={collectedMidis.length}
              hintLevel={props.prefs.hintLevel}
            />
            <StaffView
              mode={q.staffMode}
              notes={staffNotes}
              keySignature={q.keySignature}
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
          </>
        )}

        {/* Interval name choice pills for INT (alternative to tapping target key) */}
        {q.kind === 'interval' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '2px' }}>
            <span style={{ fontSize: '11px', color: 'var(--ink-secondary)' }}>
              按下方目标琴键，或直接点选音程名称：
            </span>
            <div class="chip-row">
              {BEGINNER_INTERVALS.map((iv) => (
                <button
                  key={iv.id}
                  type="button"
                  class="chip"
                  data-testid={`sight-interval-${iv.id}`}
                  onClick={() => handleIntervalChoice(iv.id)}
                >
                  {iv.nameZh}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Feedback Box */}
      {session.phase === 'wrong-retry' && session.wrongFeedback && (
        <div class="feedback-box wrong" data-testid="sight-feedback">
          <div>{session.wrongFeedback.message}</div>
          <div class="row-between" style={{ marginTop: '2px' }}>
            <span style={{ fontSize: '12px', fontWeight: 600 }}>
              请按下蓝标提示的正确琴键继续
            </span>
            <button
              type="button"
              class="pill-btn"
              data-testid="sight-theory-link"
              onClick={() =>
                props.onOpenTheoryCard(session.wrongFeedback?.theoryCardId ?? stage.theoryCardId)
              }
            >
              看不懂？看原理
            </button>
          </div>
        </div>
      )}

      {session.phase === 'active' && flashCorrect && (
        <div class="feedback-box correct" data-testid="sight-feedback">
          {flashCorrect.text}
        </div>
      )}

      {/* Interactive Piano Keyboard */}
      <div class="paper-card thumb-dock" style={{ padding: '10px 8px' }}>
        <PianoKeyboard
          mode={isDualRow ? 'dual-row' : 'single-octave'}
          startMidi={keyboardStartMidi}
          whiteKeyCount={stage.keyboardWhiteKeyCount}
          preferFlat={preferFlatKeyboard}
          displayMode={props.prefs.displayMode}
          hintLevel={props.prefs.hintLevel}
          showBlackGroupGuides={stage.showBlackGroupGuides}
          highlightMidis={highlightMidis}
          correctMidis={correctMidis}
          wrongMidis={wrongMidis}
          onPress={(midi) => handleKeyPress(midi)}
        />
      </div>
    </div>
  );
}

function StageCardButton(props: { stage: SightStageConfig; onSelect: () => void }) {
  const { stage } = props;
  return (
    <button
      type="button"
      class="stage-card"
      data-testid={`sight-stage-${stage.id}`}
      onClick={props.onSelect}
    >
      <span class="stage-badge">{stage.badge}</span>
      <span class="stage-name">{stage.title}</span>
      <span class="stage-desc">{stage.subtitle}</span>
    </button>
  );
}

function WarmupPrompt(props: {
  question: SightQuestion;
  displayMode: UserPreferences['displayMode'];
}) {
  const target = props.question.pitches[0]!;
  const lbl = formatPitchLabel(target, props.displayMode);
  return (
    <div style={{ textAlign: 'center', padding: '12px 6px' }}>
      <div style={{ fontSize: '12px', color: 'var(--ink-secondary)', marginBottom: '6px' }}>
        请在下方的白键上找到目标音
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: '10px' }}>
        <span style={{ fontSize: '44px', fontWeight: 800, letterSpacing: '-0.02em' }}>
          {lbl.primary}
        </span>
        {lbl.secondary && (
          <span style={{ fontSize: '22px', fontWeight: 600, color: 'var(--ink-secondary)' }}>
            {lbl.secondary}
          </span>
        )}
      </div>
    </div>
  );
}

function QuestionSubHeader(props: {
  question: SightQuestion;
  phraseCursor: number;
  collectedCount: number;
  hintLevel: UserPreferences['hintLevel'];
}) {
  const { question } = props;

  if (question.stageId === 'L7') {
    const keyName =
      question.keySignature && question.keySignature !== 'C'
        ? KEY_SIGNATURES[question.keySignature].nameZh
        : 'C 大调（看临时记号）';
    return (
      <div class="row-between" style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
        <span>调号：{keyName}</span>
        {props.hintLevel === 'beginner' && question.promptHint && (
          <span style={{ color: 'var(--amber)', fontWeight: 600 }}>{question.promptHint}</span>
        )}
      </div>
    );
  }

  if (question.kind === 'phrase') {
    return (
      <div class="row-between" style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
        <span>跟随蓝色高亮音逐个连弹</span>
        <span style={{ fontWeight: 700, color: 'var(--accent)' }}>
          {props.phraseCursor} / {question.pitches.length} 音
        </span>
      </div>
    );
  }

  if (question.kind === 'chord') {
    return (
      <div class="row-between" style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
        <span>多指同按或依次点按 3 个和弦音</span>
        <span style={{ fontWeight: 700, color: 'var(--success)' }}>
          已收集 {props.collectedCount} / 3 音
        </span>
      </div>
    );
  }

  if (question.kind === 'interval' && question.anchorPitch) {
    return (
      <div class="row-between" style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
        <span>起始音：{question.anchorPitch.label}（{question.anchorPitch.solfegeLabel}）</span>
        <span>看跨度找第二个音</span>
      </div>
    );
  }

  return null;
}

function buildStaffNotes(
  question: SightQuestion,
  phase: SessionState<SightQuestion>['phase'],
  phraseCursor: number,
  collectedMidis: readonly number[],
  prefs: UserPreferences,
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

  return [
    {
      pitches: question.pitches,
      clef: question.clef,
      duration: 'quarter',
      forceAccidental: question.forceAccidental,
      highlight: isWrong ? 'wrong' : 'active',
    },
  ];
}
