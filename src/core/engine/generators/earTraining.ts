import { buildTriadPitches } from '../../music/keys';
import { Pitch, makePitch, pitchFromMidi } from '../../music/pitch';
import { BaseQuestion } from '../session';

export type EarModeId = 'direction' | 'quality' | 'melody';
export type DirectionDifficulty = 'easy' | 'medium' | 'hard';
export type DirectionAnswer = 'higher' | 'same' | 'lower';
export type QualitySubTrack = 'chord-color' | 'interval-ear';
export type PlaybackStyle = 'block' | 'arpeggio';
export type ChordColorId = 'major' | 'minor';
export type IntervalEarId = 'P8' | 'P5' | 'M3' | 'M2';
export type QualityAnswerId = ChordColorId | IntervalEarId;

export interface EarModeMeta {
  id: EarModeId;
  badge: string;
  title: string;
  shortTitle: string;
  subtitle: string;
  tipZh: string;
}

export const EAR_MODES: readonly EarModeMeta[] = [
  {
    id: 'direction',
    badge: '听觉 1',
    title: '音高方向判断',
    shortTitle: '音高方向',
    subtitle: '听连续两个音，判断第二个音更高、相同还是更低',
    tipZh: '先在脑海里跟着哼出第一个音，再感受第二个音是往上走还是往下走。',
  },
  {
    id: 'quality',
    badge: '听觉 2',
    title: '音程与和弦色彩',
    shortTitle: '和弦与音程',
    subtitle: '分辨大三和弦的明亮与小三和弦的柔和，以及纯八/五/大三/大二度',
    tipZh: '别急着数半音，先感受整体的情绪色彩与宽窄距离。',
  },
  {
    id: 'melody',
    badge: '听觉 3',
    title: '听音模弹',
    shortTitle: '听音模弹',
    subtitle: '听 3–4 个音的 C 大调五指短句，在琴键上逐音弹出来',
    tipZh: '已为你标出起点音，顺着相邻白键的上下走向就能轻松摸出来。',
  },
];

export interface DirectionDifficultySpec {
  id: DirectionDifficulty;
  label: string;
  desc: string;
  minSemitones: number;
  maxSemitones: number;
}

export const DIRECTION_DIFFICULTIES: readonly DirectionDifficultySpec[] = [
  {
    id: 'easy',
    label: '入门大跨度',
    desc: '5–12 个半音，高低对比鲜明',
    minSemitones: 5,
    maxSemitones: 12,
  },
  {
    id: 'medium',
    label: '进阶全音',
    desc: '2–4 个半音，分辨级进与小跳',
    minSemitones: 2,
    maxSemitones: 4,
  },
  {
    id: 'hard',
    label: '精细半音',
    desc: '1–2 个半音，训练敏锐音准耳朵',
    minSemitones: 1,
    maxSemitones: 2,
  },
];

export const DIRECTION_GAP_MS = 450;
export const MELODY_STEP_GAP_MS = 480;

export interface KeyboardRange {
  startMidi: number;
  whiteKeyCount: number;
}

export interface DirectionQuestion extends BaseQuestion {
  kind: 'direction';
  difficulty: DirectionDifficulty;
  first: Pitch;
  second: Pitch;
  expected: DirectionAnswer;
  semitoneDelta: number;
  gapMs: number;
  keyboardRange: KeyboardRange;
}

export interface DirectionEvaluation {
  correct: boolean;
  expected: DirectionAnswer;
  explanationZh: string;
  highlightMidis: number[];
}

export interface QualityChoiceMeta {
  id: QualityAnswerId;
  title: string;
  shortLabel: string;
  moodZh: string;
  semitones: readonly number[];
}

export const CHORD_COLOR_CHOICES: readonly QualityChoiceMeta[] = [
  {
    id: 'major',
    title: '大三和弦 · 明亮',
    shortLabel: '大三和弦',
    moodZh: '明亮、开朗、稳定阳光（大三度 + 小三度）',
    semitones: [0, 4, 7],
  },
  {
    id: 'minor',
    title: '小三和弦 · 柔和忧伤',
    shortLabel: '小三和弦',
    moodZh: '柔和、内敛、略带忧伤（小三度 + 大三度）',
    semitones: [0, 3, 7],
  },
];

export const INTERVAL_EAR_CHOICES: readonly QualityChoiceMeta[] = [
  {
    id: 'P8',
    title: '纯八度 · P8',
    shortLabel: '纯八度',
    moodZh: '同名高低音完全融合，像同一个声音的高低回声',
    semitones: [0, 12],
  },
  {
    id: 'P5',
    title: '纯五度 · P5',
    shortLabel: '纯五度',
    moodZh: '空旷清澈、很有支撑感（像《小星星》开头 Do–Sol）',
    semitones: [0, 7],
  },
  {
    id: 'M3',
    title: '大三度 · M3',
    shortLabel: '大三度',
    moodZh: '温暖甜美，大调主和弦的开门声（Do–Mi）',
    semitones: [0, 4],
  },
  {
    id: 'M2',
    title: '大二度 · M2',
    shortLabel: '大二度',
    moodZh: '紧挨着上一步，像爬楼梯或《生日快乐》开头（Do–Re）',
    semitones: [0, 2],
  },
];

export interface QualityQuestion extends BaseQuestion {
  kind: 'quality';
  subTrack: QualitySubTrack;
  root: Pitch;
  pitches: Pitch[];
  expected: QualityAnswerId;
  choices: readonly QualityChoiceMeta[];
  keyboardRange: KeyboardRange;
}

export interface QualityEvaluation {
  correct: boolean;
  expected: QualityAnswerId;
  explanationZh: string;
  highlightMidis: number[];
}

export interface MelodyQuestion extends BaseQuestion {
  kind: 'melody';
  notes: Pitch[];
  startNote: Pitch;
  stepGapMs: number;
  keyboardRange: KeyboardRange;
}

export interface MelodyStepEvaluation {
  correct: boolean;
  completed: boolean;
  nextIndex: number;
  expectedPitch: Pitch;
  playedMidi: number;
  hintZh: string;
}

export type EarQuestion = DirectionQuestion | QualityQuestion | MelodyQuestion;

export const FIVE_FINGER_C_MAJOR: readonly Pitch[] = [
  makePitch('C', 4),
  makePitch('D', 4),
  makePitch('E', 4),
  makePitch('F', 4),
  makePitch('G', 4),
];

const DIRECTION_RANGE_MIN = 60; // C4
const DIRECTION_RANGE_MAX = 72; // C5

const CHORD_ROOTS: readonly Pitch[] = [
  makePitch('C', 4),
  makePitch('D', 4),
  makePitch('E', 4),
  makePitch('F', 4),
];

const INTERVAL_ROOTS: readonly Pitch[] = [
  makePitch('C', 4),
  makePitch('D', 4),
  makePitch('E', 4),
];

let questionSeq = 0;
function nextQuestionId(prefix: string): string {
  questionSeq += 1;
  return `${prefix}-${questionSeq}`;
}

function randomInt(min: number, max: number, rng: () => number): number {
  const span = max - min + 1;
  return min + Math.min(span - 1, Math.floor(rng() * span));
}

function pickOne<T>(items: readonly T[], rng: () => number): T {
  const idx = Math.min(items.length - 1, Math.floor(rng() * items.length));
  return items[idx]!;
}

function keyboardRangeForMidis(midis: readonly number[]): KeyboardRange {
  const maxMidi = Math.max(...midis);
  if (maxMidi <= 72) return { startMidi: 60, whiteKeyCount: 8 };
  if (maxMidi <= 74) return { startMidi: 60, whiteKeyCount: 9 };
  return { startMidi: 60, whiteKeyCount: 10 };
}

function directionAnswerZh(answer: DirectionAnswer): string {
  if (answer === 'higher') return '更高';
  if (answer === 'lower') return '更低';
  return '相同';
}

export function generateDirectionQuestion(
  difficulty: DirectionDifficulty = 'easy',
  rng: () => number = Math.random,
  prevQuestion?: DirectionQuestion,
): DirectionQuestion {
  const spec =
    DIRECTION_DIFFICULTIES.find((d) => d.id === difficulty) ?? DIRECTION_DIFFICULTIES[0]!;

  for (let attempt = 0; attempt < 16; attempt++) {
    const roll = rng();
    const expected: DirectionAnswer = roll < 0.38 ? 'higher' : roll < 0.76 ? 'lower' : 'same';
    let firstMidi: number;
    let secondMidi: number;

    if (expected === 'same') {
      firstMidi = randomInt(DIRECTION_RANGE_MIN, DIRECTION_RANGE_MAX, rng);
      secondMidi = firstMidi;
    } else {
      const dist = randomInt(spec.minSemitones, spec.maxSemitones, rng);
      if (expected === 'higher') {
        firstMidi = randomInt(DIRECTION_RANGE_MIN, DIRECTION_RANGE_MAX - dist, rng);
        secondMidi = firstMidi + dist;
      } else {
        firstMidi = randomInt(DIRECTION_RANGE_MIN + dist, DIRECTION_RANGE_MAX, rng);
        secondMidi = firstMidi - dist;
      }
    }

    if (
      prevQuestion &&
      prevQuestion.first.midi === firstMidi &&
      prevQuestion.second.midi === secondMidi &&
      attempt < 15
    ) {
      continue;
    }

    const first = pitchFromMidi(firstMidi, false);
    const second = pitchFromMidi(secondMidi, false);
    const semitoneDelta = secondMidi - firstMidi;

    return {
      id: nextQuestionId('ear-dir'),
      kind: 'direction',
      difficulty,
      first,
      second,
      expected,
      semitoneDelta,
      gapMs: DIRECTION_GAP_MS,
      keyboardRange: { startMidi: 60, whiteKeyCount: 8 },
      mistakeKey: `dir:${difficulty}:${expected}`,
      mistakeLabel: `音高方向 · ${directionAnswerZh(expected)}（${spec.label}）`,
    };
  }

  // Fallback (unreachable under normal RNG)
  const first = makePitch('C', 4);
  const second = makePitch('G', 4);
  return {
    id: nextQuestionId('ear-dir'),
    kind: 'direction',
    difficulty,
    first,
    second,
    expected: 'higher',
    semitoneDelta: 7,
    gapMs: DIRECTION_GAP_MS,
    keyboardRange: { startMidi: 60, whiteKeyCount: 8 },
    mistakeKey: `dir:${difficulty}:higher`,
    mistakeLabel: `音高方向 · 更高（${spec.label}）`,
  };
}

export function evaluateDirectionAnswer(
  question: DirectionQuestion,
  answer: DirectionAnswer,
): DirectionEvaluation {
  const correct = answer === question.expected;
  const absDelta = Math.abs(question.semitoneDelta);
  const firstDesc = `${question.first.name}（${question.first.solfegeLabel}）`;
  const secondDesc = `${question.second.name}（${question.second.solfegeLabel}）`;

  let detail: string;
  if (question.expected === 'same') {
    detail = `两个音都是 ${firstDesc}，音高完全相同。`;
  } else if (question.expected === 'higher') {
    detail = `先弹 ${firstDesc}，再弹 ${secondDesc}，往上高了 ${absDelta} 个半音。`;
  } else {
    detail = `先弹 ${firstDesc}，再弹 ${secondDesc}，往下低了 ${absDelta} 个半音。`;
  }

  return {
    correct,
    expected: question.expected,
    explanationZh: correct
      ? `听得很准！${detail}`
      : `正确答案是「${directionAnswerZh(question.expected)}」。${detail}`,
    highlightMidis:
      question.first.midi === question.second.midi
        ? [question.first.midi]
        : [question.first.midi, question.second.midi],
  };
}

export function generateQualityQuestion(
  subTrack: QualitySubTrack = 'chord-color',
  rng: () => number = Math.random,
  prevQuestion?: QualityQuestion,
): QualityQuestion {
  const choices = subTrack === 'chord-color' ? CHORD_COLOR_CHOICES : INTERVAL_EAR_CHOICES;

  for (let attempt = 0; attempt < 16; attempt++) {
    const choice = pickOne(choices, rng);
    const root = pickOne(subTrack === 'chord-color' ? CHORD_ROOTS : INTERVAL_ROOTS, rng);

    if (
      prevQuestion &&
      prevQuestion.subTrack === subTrack &&
      prevQuestion.expected === choice.id &&
      prevQuestion.root.midi === root.midi &&
      attempt < 15
    ) {
      continue;
    }

    const pitches =
      subTrack === 'chord-color'
        ? buildTriadPitches(root, choice.id as ChordColorId, 0)
        : choice.semitones.map((semi) => pitchFromMidi(root.midi + semi, false));

    const midis = pitches.map((p) => p.midi);

    return {
      id: nextQuestionId('ear-qual'),
      kind: 'quality',
      subTrack,
      root,
      pitches,
      expected: choice.id,
      choices,
      keyboardRange: keyboardRangeForMidis(midis),
      mistakeKey: `qual:${subTrack}:${choice.id}`,
      mistakeLabel: choice.shortLabel,
    };
  }

  const fallbackRoot = makePitch('C', 4);
  const fallbackChoice = choices[0]!;
  const pitches =
    subTrack === 'chord-color'
      ? buildTriadPitches(fallbackRoot, 'major', 0)
      : fallbackChoice.semitones.map((semi) => pitchFromMidi(fallbackRoot.midi + semi, false));

  return {
    id: nextQuestionId('ear-qual'),
    kind: 'quality',
    subTrack,
    root: fallbackRoot,
    pitches,
    expected: fallbackChoice.id,
    choices,
    keyboardRange: keyboardRangeForMidis(pitches.map((p) => p.midi)),
    mistakeKey: `qual:${subTrack}:${fallbackChoice.id}`,
    mistakeLabel: fallbackChoice.shortLabel,
  };
}

export function evaluateQualityAnswer(
  question: QualityQuestion,
  answer: QualityAnswerId,
): QualityEvaluation {
  const correct = answer === question.expected;
  const meta =
    question.choices.find((c) => c.id === question.expected) ?? question.choices[0]!;
  const noteNames = question.pitches.map((p) => `${p.name}(${p.solfegeLabel})`).join(' · ');

  return {
    correct,
    expected: question.expected,
    explanationZh: correct
      ? `答对了！这是「${meta.shortLabel}」，组成音为 ${noteNames} —— ${meta.moodZh}。`
      : `这是「${meta.title}」，组成音为 ${noteNames}。听觉特征：${meta.moodZh}。`,
    highlightMidis: question.pitches.map((p) => p.midi),
  };
}

export function generateMelodyQuestion(
  options?: { length?: 3 | 4 },
  rng: () => number = Math.random,
  prevQuestion?: MelodyQuestion,
): MelodyQuestion {
  const length: 3 | 4 = options?.length ?? (rng() < 0.5 ? 3 : 4);

  for (let attempt = 0; attempt < 24; attempt++) {
    const startIdx = randomInt(0, FIVE_FINGER_C_MAJOR.length - 1, rng);
    const indices: number[] = [startIdx];
    let skipCount = 0;

    for (let i = 1; i < length; i++) {
      const prev = indices[i - 1]!;
      const candidates: Array<{ next: number; weight: number; isSkip: boolean }> = [];

      if (prev - 1 >= 0) candidates.push({ next: prev - 1, weight: 40, isSkip: false });
      if (prev + 1 < FIVE_FINGER_C_MAJOR.length) {
        candidates.push({ next: prev + 1, weight: 40, isSkip: false });
      }
      // Allow at most 1 small skip (a third) so the phrase stays mostly stepwise
      if (skipCount === 0) {
        if (prev - 2 >= 0) candidates.push({ next: prev - 2, weight: 10, isSkip: true });
        if (prev + 2 < FIVE_FINGER_C_MAJOR.length) {
          candidates.push({ next: prev + 2, weight: 10, isSkip: true });
        }
      }
      // Occasional repeated note (but not two identical repeats in a row)
      const prevPrev = i >= 2 ? indices[i - 2] : undefined;
      if (prevPrev !== prev) {
        candidates.push({ next: prev, weight: 8, isSkip: false });
      }

      const totalWeight = candidates.reduce((acc, c) => acc + c.weight, 0);
      let pick = rng() * totalWeight;
      let chosen = candidates[0]!;
      for (const c of candidates) {
        pick -= c.weight;
        if (pick <= 0) {
          chosen = c;
          break;
        }
      }
      if (chosen.isSkip) skipCount += 1;
      indices.push(chosen.next);
    }

    const uniqueCount = new Set(indices).size;
    if (uniqueCount < 2 && attempt < 23) continue;

    const notes = indices.map((idx) => FIVE_FINGER_C_MAJOR[idx]!);
    const sig = notes.map((n) => n.midi).join('-');
    const prevSig = prevQuestion?.notes.map((n) => n.midi).join('-');
    if (prevSig && sig === prevSig && attempt < 23) continue;

    const startNote = notes[0]!;
    return {
      id: nextQuestionId('ear-mel'),
      kind: 'melody',
      notes,
      startNote,
      stepGapMs: MELODY_STEP_GAP_MS,
      keyboardRange: { startMidi: 60, whiteKeyCount: 8 },
      mistakeKey: `mel:${sig}`,
      mistakeLabel: `模弹 ${notes.map((n) => n.label).join('-')}`,
    };
  }

  const fallbackNotes = [makePitch('C', 4), makePitch('D', 4), makePitch('E', 4)];
  return {
    id: nextQuestionId('ear-mel'),
    kind: 'melody',
    notes: fallbackNotes,
    startNote: fallbackNotes[0]!,
    stepGapMs: MELODY_STEP_GAP_MS,
    keyboardRange: { startMidi: 60, whiteKeyCount: 8 },
    mistakeKey: 'mel:60-62-64',
    mistakeLabel: '模弹 C-D-E',
  };
}

export function evaluateMelodyStep(
  question: MelodyQuestion,
  currentStepIndex: number,
  playedMidi: number,
): MelodyStepEvaluation {
  const safeIdx = Math.max(0, Math.min(question.notes.length - 1, currentStepIndex));
  const expectedPitch = question.notes[safeIdx]!;
  const correct = playedMidi === expectedPitch.midi;

  if (correct) {
    const nextIndex = safeIdx + 1;
    const completed = nextIndex >= question.notes.length;
    return {
      correct: true,
      completed,
      nextIndex,
      expectedPitch,
      playedMidi,
      hintZh: completed
        ? `太棒了！完整弹出了 ${question.notes.map((n) => `${n.label}(${n.solfege})`).join(' → ')}，看看它在五线谱上的位置。`
        : `第 ${safeIdx + 1} 个音 ${expectedPitch.label}（${expectedPitch.solfege}）对了！继续弹第 ${nextIndex + 1} 个音。`,
    };
  }

  let hintZh: string;
  if (safeIdx === 0) {
    hintZh = `第一个起点音是 ${question.startNote.name}（${question.startNote.solfege}），已在琴键上用蓝色标出。`;
  } else if (playedMidi < expectedPitch.midi) {
    hintZh = `第 ${safeIdx + 1} 个音偏低了一点，往右边找更高的白键试试。`;
  } else {
    hintZh = `第 ${safeIdx + 1} 个音偏高了一点，往左边找更低的白键试试。`;
  }

  return {
    correct: false,
    completed: false,
    nextIndex: safeIdx,
    expectedPitch,
    playedMidi,
    hintZh,
  };
}

export interface EarAudioEvent {
  midis: number[];
  offsetSec: number;
  durationSec: number;
}

export function buildDirectionAudioEvents(question: DirectionQuestion): EarAudioEvent[] {
  const gapSec = question.gapMs / 1000;
  return [
    { midis: [question.first.midi], offsetSec: 0, durationSec: Math.max(0.35, gapSec - 0.03) },
    { midis: [question.second.midi], offsetSec: gapSec, durationSec: 0.78 },
  ];
}

export function buildMelodyAudioEvents(question: MelodyQuestion): EarAudioEvent[] {
  const gapSec = question.stepGapMs / 1000;
  return question.notes.map((pitch, idx) => ({
    midis: [pitch.midi],
    offsetSec: idx * gapSec,
    durationSec: idx === question.notes.length - 1 ? 0.78 : Math.max(0.34, gapSec - 0.04),
  }));
}
