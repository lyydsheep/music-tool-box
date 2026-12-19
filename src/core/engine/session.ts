import { Clef, Pitch } from '../music/pitch';

export type SessionMode = '10-quiz' | '60s-sprint';
export type SessionPhase = 'intro-card' | 'active' | 'wrong-retry' | 'round-summary';

export interface MistakeEntry {
  key: string;
  label: string;
  count: number;
  pitch?: Pitch;
  clef?: Clef;
  theoryCardId?: string;
}

export interface WrongFeedback {
  message: string;
  highlightMidis: number[];
  wrongMidi?: number;
  theoryCardId?: string;
}

export interface BaseQuestion {
  id: string;
  mistakeKey: string;
  mistakeLabel: string;
  theoryCardId?: string;
}

export interface SessionState<Q extends BaseQuestion> {
  exerciseId: string;
  mode: SessionMode;
  phase: SessionPhase;
  questionIndex: number;
  totalQuestions: number;
  correctCount: number;
  wrongCount: number;
  streak: number;
  bestStreak: number;
  currentQuestion: Q;
  wrongFeedback: WrongFeedback | null;
  mistakes: MistakeEntry[];
  reviewQuestions: Q[];
  retryQueue: Q[];
  isMistakePractice: boolean;
  reactionTimesMs: number[];
  questionStartedAtMs: number;
}

export type SessionAction<Q extends BaseQuestion> =
  | { type: 'DISMISS_INTRO'; nowMs: number }
  | { type: 'ANSWER_CORRECT'; nowMs: number; nextQuestion: Q }
  | { type: 'ANSWER_WRONG'; feedback: WrongFeedback; pitch?: Pitch; clef?: Clef }
  | { type: 'RETRY_RESOLVED'; nowMs: number; nextQuestion: Q }
  | { type: 'FINISH_SPRINT' }
  | { type: 'START_MISTAKE_REVIEW'; nowMs: number };

export function createSession<Q extends BaseQuestion>(params: {
  exerciseId: string;
  mode: SessionMode;
  firstQuestion: Q;
  showIntro: boolean;
  nowMs: number;
  totalQuestions?: number;
}): SessionState<Q> {
  return {
    exerciseId: params.exerciseId,
    mode: params.mode,
    phase: params.showIntro ? 'intro-card' : 'active',
    questionIndex: 0,
    totalQuestions: params.mode === '60s-sprint' ? Infinity : (params.totalQuestions ?? 10),
    correctCount: 0,
    wrongCount: 0,
    streak: 0,
    bestStreak: 0,
    currentQuestion: params.firstQuestion,
    wrongFeedback: null,
    mistakes: [],
    reviewQuestions: [],
    retryQueue: [],
    isMistakePractice: false,
    reactionTimesMs: [],
    questionStartedAtMs: params.nowMs,
  };
}

function recordMistake<Q extends BaseQuestion>(
  mistakes: MistakeEntry[],
  q: Q,
  pitch?: Pitch,
  clef?: Clef,
): MistakeEntry[] {
  const existing = mistakes.find((m) => m.key === q.mistakeKey);
  if (existing) {
    return mistakes.map((m) => (m.key === q.mistakeKey ? { ...m, count: m.count + 1 } : m));
  }
  return [
    ...mistakes,
    {
      key: q.mistakeKey,
      label: q.mistakeLabel,
      count: 1,
      pitch,
      clef,
      theoryCardId: q.theoryCardId,
    },
  ];
}

export function reduceSession<Q extends BaseQuestion>(
  state: SessionState<Q>,
  action: SessionAction<Q>,
): SessionState<Q> {
  switch (action.type) {
    case 'DISMISS_INTRO':
      return {
        ...state,
        phase: 'active',
        questionStartedAtMs: action.nowMs,
      };

    case 'ANSWER_CORRECT': {
      const elapsed = Math.max(0, action.nowMs - state.questionStartedAtMs);
      const nextIndex = state.questionIndex + 1;
      const nextStreak = state.streak + 1;
      const bestStreak = Math.max(state.bestStreak, nextStreak);
      const finished = nextIndex >= state.totalQuestions;
      return {
        ...state,
        phase: finished ? 'round-summary' : 'active',
        questionIndex: nextIndex,
        correctCount: state.correctCount + 1,
        streak: nextStreak,
        bestStreak,
        currentQuestion: finished ? state.currentQuestion : action.nextQuestion,
        wrongFeedback: null,
        reactionTimesMs: [...state.reactionTimesMs, elapsed],
        questionStartedAtMs: action.nowMs,
      };
    }

    case 'ANSWER_WRONG': {
      const alreadyQueued = state.retryQueue.some((q) => q.mistakeKey === state.currentQuestion.mistakeKey);
      return {
        ...state,
        phase: 'wrong-retry',
        wrongCount: state.wrongCount + 1,
        streak: 0,
        wrongFeedback: action.feedback,
        mistakes: recordMistake(state.mistakes, state.currentQuestion, action.pitch, action.clef),
        retryQueue: alreadyQueued ? state.retryQueue : [...state.retryQueue, state.currentQuestion],
      };
    }

    case 'RETRY_RESOLVED': {
      const nextIndex = state.questionIndex + 1;
      const finished = nextIndex >= state.totalQuestions;
      return {
        ...state,
        phase: finished ? 'round-summary' : 'active',
        questionIndex: nextIndex,
        currentQuestion: finished ? state.currentQuestion : action.nextQuestion,
        wrongFeedback: null,
        questionStartedAtMs: action.nowMs,
      };
    }

    case 'FINISH_SPRINT':
      return {
        ...state,
        phase: 'round-summary',
        wrongFeedback: null,
      };

    case 'START_MISTAKE_REVIEW': {
      const pool = state.retryQueue;
      const first = pool[0];
      if (!first) return state;
      return {
        ...state,
        mode: '10-quiz',
        phase: 'active',
        questionIndex: 0,
        totalQuestions: pool.length,
        correctCount: 0,
        wrongCount: 0,
        streak: 0,
        bestStreak: 0,
        currentQuestion: first,
        wrongFeedback: null,
        mistakes: [],
        reviewQuestions: pool,
        retryQueue: [],
        reactionTimesMs: [],
        isMistakePractice: true,
        questionStartedAtMs: action.nowMs,
      };
    }
  }
}

export function averageReactionMs(times: readonly number[]): number {
  if (times.length === 0) return 0;
  return Math.round(times.reduce((a, b) => a + b, 0) / times.length);
}
