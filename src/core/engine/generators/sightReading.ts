import {
  Clef,
  Pitch,
  explainFromAnchor,
  explainWhiteKeyLandmark,
  makePitch,
} from '../../music/pitch';
import {
  BEGINNER_INTERVALS,
  IntervalSpec,
  KEY_SIGNATURES,
  KeySignatureId,
  accidentalInKey,
  buildTriadPitches,
} from '../../music/keys';
import { BaseQuestion, WrongFeedback } from '../session';

export type SightStageId =
  | 'L0'
  | 'L1'
  | 'L2'
  | 'L3'
  | 'L4'
  | 'L5'
  | 'L6'
  | 'L7'
  | 'INT'
  | 'PHR'
  | 'CHD';

export type SightStageGroup = 'basic' | 'advanced';

export type SightQuestionKind =
  | 'keyboard-warmup'
  | 'single-note'
  | 'interval'
  | 'phrase'
  | 'chord';

export interface SightStageConfig {
  id: SightStageId;
  group: SightStageGroup;
  tier: 'starter' | 'advanced';
  badge: string;
  title: string;
  subtitle: string;
  payoff: string;
  kind: SightQuestionKind;
  staffMode: 'none' | 'treble' | 'bass' | 'grand';
  keyboardStartMidi: number;
  keyboardWhiteKeyCount: number;
  showBlackGroupGuides?: boolean;
  supportsDualRowToggle?: boolean;
  theoryCardId: string;
  introTitle: string;
  introBullets: readonly string[];
}

export interface SightQuestion extends BaseQuestion {
  stageId: SightStageId;
  kind: SightQuestionKind;
  clef: Clef;
  staffMode: 'none' | 'treble' | 'bass' | 'grand';
  keySignature?: KeySignatureId;
  forceAccidental?: 'sharp' | 'flat' | 'natural' | 'none';
  pitches: Pitch[];
  targetMidis: number[];
  anchorPitch?: Pitch;
  interval?: IntervalSpec;
  chordSymbol?: string;
  chordNameZh?: string;
  chordShapeHint?: string;
  promptHint?: string;
}

export interface EvaluateKeyPressOptions {
  /** On grand-staff stages (L1/L6), false matches pitchClass on 1-octave keyboard; true requires exact octave. */
  dualRowGrandStaff?: boolean;
  /** Active note cursor for PHR (short phrase) stage. */
  progressIndex?: number;
  /** Already collected MIDI keys for CHD (triad) stage. */
  collectedMidis?: readonly number[];
}

export interface SightKeyEvalResult {
  status: 'complete' | 'progress' | 'reference' | 'wrong';
  correct: boolean;
  nextProgressIndex: number;
  collectedMidis: number[];
  feedback?: WrongFeedback;
  expectedPitch?: Pitch;
}

export interface SightIntervalChoiceResult {
  correct: boolean;
  feedback?: WrongFeedback;
  expectedPitch?: Pitch;
}

export const SIGHT_STAGES: readonly SightStageConfig[] = [
  {
    id: 'L0',
    group: 'basic',
    tier: 'starter',
    badge: 'L0',
    title: '琴键定位热身',
    subtitle: '不看五线谱，借 2/3 黑键组秒找 C4-C5 白键',
    payoff: '3 秒盲找 C–B 任意白键',
    kind: 'keyboard-warmup',
    staffMode: 'none',
    keyboardStartMidi: 60,
    keyboardWhiteKeyCount: 8,
    showBlackGroupGuides: true,
    theoryCardId: 'keyboard-groups',
    introTitle: '先认清琴键地标，再看五线谱',
    introBullets: [
      '2 个黑键最左边紧挨的白键永远是 C（Do）。',
      '3 个黑键最左边紧挨的白键永远是 F（Fa）。',
      '看到目标音名/唱名，用黑键分组立刻定位对应白键。',
    ],
  },
  {
    id: 'L1',
    group: 'basic',
    tier: 'starter',
    badge: 'L1',
    title: '锚点三音',
    subtitle: '记住 C4、G4、F3 三个地标，看谱不再从头数',
    payoff: '靠 3 个地标不再逐线数谱',
    kind: 'single-note',
    staffMode: 'grand',
    keyboardStartMidi: 60,
    keyboardWhiteKeyCount: 8,
    supportsDualRowToggle: true,
    theoryCardId: 'clefs-anchors',
    introTitle: '三个核心地标音',
    introBullets: [
      '中央 C4：高音谱表下加一线，也是低音谱表上加一线（都带一条小短横线）。',
      '高音 G4：高音谱号螺旋中心包住的第二线。',
      '低音 F3：低音谱号两个小圆点夹住的第四线。',
    ],
  },
  {
    id: 'L2',
    group: 'basic',
    tier: 'starter',
    badge: 'L2',
    title: '右手五指位',
    subtitle: '高音谱表 C4 到 G4，建立右手手型与谱位对应',
    payoff: '右手五指位看谱直接落键',
    kind: 'single-note',
    staffMode: 'treble',
    keyboardStartMidi: 60,
    keyboardWhiteKeyCount: 8,
    theoryCardId: 'clefs-anchors',
    introTitle: '右手最常用的 5 个音',
    introBullets: [
      '覆盖 C4、D4、E4、F4、G4（对应 Do Re Mi Fa Sol）。',
      '从下加一线 C4 或第二线 G4 上下数 1 到 2 步就能秒认。',
    ],
  },
  {
    id: 'L3',
    group: 'basic',
    tier: 'starter',
    badge: 'L3',
    title: '高音谱表全白键',
    subtitle: '高音谱表 C4 到 C5 完整八度白键识谱',
    payoff: '读通整组高音区主旋律谱',
    kind: 'single-note',
    staffMode: 'treble',
    keyboardStartMidi: 60,
    keyboardWhiteKeyCount: 8,
    theoryCardId: 'names-solfege',
    introTitle: '完整掌握高音 C4 到 C5',
    introBullets: [
      '高音第三间就是高音 C5，和中央 C4 遥相呼应。',
      'A4 在第二间（G4 往上一格），B4 在正中间第三线。',
    ],
  },
  {
    id: 'L4',
    group: 'basic',
    tier: 'starter',
    badge: 'L4',
    title: '左手五指位',
    subtitle: '低音谱表 F3 到 C4，以第四线 F3 为锚点',
    payoff: '左手低音区不再一团雾水',
    kind: 'single-note',
    staffMode: 'bass',
    keyboardStartMidi: 48,
    keyboardWhiteKeyCount: 8,
    theoryCardId: 'clefs-anchors',
    introTitle: '左手上行五指位（F3 到 C4）',
    introBullets: [
      '低音第四线被两个点夹住，它是 F3（Fa）。',
      '低音上加一线是中央 C4，从 F3 往上走 G3、A3、B3 即达 C4。',
    ],
  },
  {
    id: 'L5',
    group: 'basic',
    tier: 'advanced',
    badge: 'L5',
    title: '低音谱表全白键',
    subtitle: '低音谱表 C3 到 C4 完整八度白键识谱',
    payoff: '完整读懂左手低音伴奏音域',
    kind: 'single-note',
    staffMode: 'bass',
    keyboardStartMidi: 48,
    keyboardWhiteKeyCount: 8,
    theoryCardId: 'names-solfege',
    introTitle: '完整掌握低音 C3 到 C4',
    introBullets: [
      '低音第二间是 C3，第四线是 F3，上加一线是中央 C4。',
      '把这三个地标牢记在心，所有低音白键都离地标不超过 2 步。',
    ],
  },
  {
    id: 'L6',
    group: 'basic',
    tier: 'advanced',
    badge: 'L6',
    title: '大谱表双手混合',
    subtitle: '高/低音谱表随机切换，支持单排音级或双排精确八度',
    payoff: '双手大谱表自由切换不迷路',
    kind: 'single-note',
    staffMode: 'grand',
    keyboardStartMidi: 60,
    keyboardWhiteKeyCount: 8,
    supportsDualRowToggle: true,
    theoryCardId: 'clefs-anchors',
    introTitle: '高音与低音谱表混合读谱',
    introBullets: [
      '默认“单排音级”模式：按对音名即可，聚焦认谱不拥挤。',
      '随时可切换“双排精确八度”：上排右手高音区，下排左手低音区。',
    ],
  },
  {
    id: 'L7',
    group: 'basic',
    tier: 'advanced',
    badge: 'L7',
    title: '升降号与调号入门',
    subtitle: '高/低音谱表临时 #/b/♮ 与 G、F、D、Bb 调号识读',
    payoff: '看懂升降号与常见调号黑键',
    kind: 'single-note',
    staffMode: 'treble',
    keyboardStartMidi: 60,
    keyboardWhiteKeyCount: 8,
    theoryCardId: 'accidentals',
    introTitle: '读懂黑键记号与调号',
    introBullets: [
      '升号 # 往右移一个半音，降号 b 往左移一个半音，还原号 ♮ 回到白键。',
      '谱号旁的调号（G / F / D / Bb 大调）会对整行对应音名生效，即使音符旁没写也要按黑键！',
    ],
  },
  {
    id: 'INT',
    group: 'advanced',
    tier: 'advanced',
    badge: 'INT',
    title: '音程与跨度速读',
    subtitle: '看两音间距离（二/三/四/五/八度），按目标键或选音程名',
    payoff: '靠音程跨度提速视奏翻倍',
    kind: 'interval',
    staffMode: 'treble',
    keyboardStartMidi: 60,
    keyboardWhiteKeyCount: 8,
    theoryCardId: 'steps-intervals',
    introTitle: '看相对距离比逐个念音更快',
    introBullets: [
      '相邻线到间是二度；线到线/间到间是三度；五指自然张开是五度。',
      '本题支持两种作答：在琴键按下第二个目标音，或直接点选下方音程名。',
    ],
  },
  {
    id: 'PHR',
    group: 'advanced',
    tier: 'advanced',
    badge: 'PHR',
    title: '短乐句连弹视奏',
    subtitle: '4-6 音级进短句，跟随蓝色光标逐音连弹（等待模式）',
    payoff: '像读句子一样连贯弹出短旋律',
    kind: 'phrase',
    staffMode: 'treble',
    keyboardStartMidi: 60,
    keyboardWhiteKeyCount: 8,
    theoryCardId: 'clefs-anchors',
    introTitle: '像读句子一样连贯看谱',
    introBullets: [
      '看清第一个音后，跟着音符“上行/下行”的轮廓顺手推过去。',
      '等待模式不催促节拍：按对当前高亮音，光标自动跳到下一个音。',
    ],
  },
  {
    id: 'CHD',
    group: 'advanced',
    tier: 'advanced',
    badge: 'CHD',
    title: '基础三和弦图形快认',
    subtitle: 'C、F、G、Am、Dm、Em 柱式三和弦，支持多指同按或依次收集 3 音',
    payoff: '一眼认出柱式伴奏三和弦',
    kind: 'chord',
    staffMode: 'treble',
    keyboardStartMidi: 60,
    keyboardWhiteKeyCount: 10,
    theoryCardId: 'triads-basics',
    introTitle: '一眼认出“叠罗汉”三和弦',
    introBullets: [
      '原位三和弦在谱上呈现整齐的“线-线-线”或“间-间-间”形状。',
      '琴键上规律是隔一个白键按一个：可以三指同时按，也可以依次收集 3 个绿色键。',
    ],
  },
];

const STAGE_MAP: Record<SightStageId, SightStageConfig> = Object.fromEntries(
  SIGHT_STAGES.map((s) => [s.id, s]),
) as Record<SightStageId, SightStageConfig>;

export function getSightStage(stageId: SightStageId): SightStageConfig {
  return STAGE_MAP[stageId];
}

let questionCounter = 0;
function nextQuestionId(stageId: SightStageId): string {
  questionCounter += 1;
  return `${stageId}-${questionCounter}`;
}

function pickRandom<T>(items: readonly T[], rng: () => number): T {
  const idx = Math.floor(rng() * items.length);
  return items[Math.min(idx, items.length - 1)]!;
}

function pickAvoidingKey<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  prevMistakeKey: string | undefined,
  rng: () => number,
): T {
  if (!prevMistakeKey || items.length <= 1) return pickRandom(items, rng);
  const filtered = items.filter((item) => keyOf(item) !== prevMistakeKey);
  return pickRandom(filtered.length > 0 ? filtered : items, rng);
}

function pitchClassOf(midi: number): number {
  return ((midi % 12) + 12) % 12;
}

/**
 * Maps a target MIDI into the visible keyboard range so single-octave grand-staff mode
 * can still highlight the matching pitch class key on screen.
 */
export function mapMidiToVisibleKeyboard(
  midi: number,
  startMidi: number,
  whiteKeyCount: number,
  isDualRow: boolean,
): number {
  if (isDualRow) return midi;
  // Approximate max midi of an 8-white-key or 10-white-key C-based row.
  const endMidi = startMidi + Math.round((whiteKeyCount - 1) * (12 / 7));
  if (midi >= startMidi && midi <= endMidi) return midi;
  let shifted = midi;
  while (shifted < startMidi) shifted += 12;
  while (shifted > endMidi) shifted -= 12;
  return shifted;
}

const WHITE_C4_TO_B4: readonly Pitch[] = [
  makePitch('C', 4),
  makePitch('D', 4),
  makePitch('E', 4),
  makePitch('F', 4),
  makePitch('G', 4),
  makePitch('A', 4),
  makePitch('B', 4),
];

const WHITE_C4_TO_C5: readonly Pitch[] = [...WHITE_C4_TO_B4, makePitch('C', 5)];

const WHITE_C3_TO_C4: readonly Pitch[] = [
  makePitch('C', 3),
  makePitch('D', 3),
  makePitch('E', 3),
  makePitch('F', 3),
  makePitch('G', 3),
  makePitch('A', 3),
  makePitch('B', 3),
  makePitch('C', 4),
];

interface SingleNoteSpec {
  pitch: Pitch;
  clef: Clef;
  keySignature?: KeySignatureId;
  forceAccidental?: 'sharp' | 'flat' | 'natural' | 'none';
  mistakeKey: string;
  mistakeLabel: string;
  promptHint?: string;
}

const L1_POOL: readonly SingleNoteSpec[] = [
  { pitch: makePitch('C', 4), clef: 'treble', mistakeKey: 'L1-treble-C4', mistakeLabel: '高音中央 C4（Do）' },
  { pitch: makePitch('C', 4), clef: 'bass', mistakeKey: 'L1-bass-C4', mistakeLabel: '低音中央 C4（Do）' },
  { pitch: makePitch('G', 4), clef: 'treble', mistakeKey: 'L1-G4', mistakeLabel: '高音 G4（Sol）' },
  { pitch: makePitch('F', 3), clef: 'bass', mistakeKey: 'L1-F3', mistakeLabel: '低音 F3（Fa）' },
];

const L2_POOL: readonly SingleNoteSpec[] = ['C', 'D', 'E', 'F', 'G'].map((letter) => {
  const pitch = makePitch(letter as Pitch['letter'], 4);
  return {
    pitch,
    clef: 'treble',
    mistakeKey: `L2-${pitch.name}`,
    mistakeLabel: `${pitch.name}（${pitch.solfegeLabel}）`,
  };
});

const L3_POOL: readonly SingleNoteSpec[] = WHITE_C4_TO_C5.map((pitch) => ({
  pitch,
  clef: 'treble',
  mistakeKey: `L3-${pitch.name}`,
  mistakeLabel: `${pitch.name}（${pitch.solfegeLabel}）`,
}));

const L4_POOL: readonly SingleNoteSpec[] = [
  makePitch('F', 3),
  makePitch('G', 3),
  makePitch('A', 3),
  makePitch('B', 3),
  makePitch('C', 4),
].map((pitch) => ({
  pitch,
  clef: 'bass',
  mistakeKey: `L4-${pitch.name}`,
  mistakeLabel: `${pitch.name}（${pitch.solfegeLabel}）`,
}));

const L5_POOL: readonly SingleNoteSpec[] = WHITE_C3_TO_C4.map((pitch) => ({
  pitch,
  clef: 'bass',
  mistakeKey: `L5-${pitch.name}`,
  mistakeLabel: `${pitch.name}（${pitch.solfegeLabel}）`,
}));

const L6_POOL: readonly SingleNoteSpec[] = [
  ...WHITE_C4_TO_C5.map((pitch) => ({
    pitch,
    clef: 'treble' as const,
    mistakeKey: `L6-treble-${pitch.name}`,
    mistakeLabel: `高音 ${pitch.name}（${pitch.solfegeLabel}）`,
  })),
  ...WHITE_C3_TO_C4.map((pitch) => ({
    pitch,
    clef: 'bass' as const,
    mistakeKey: `L6-bass-${pitch.name}`,
    mistakeLabel: `低音 ${pitch.name}（${pitch.solfegeLabel}）`,
  })),
];

const L7_POOL: readonly SingleNoteSpec[] = [
  // Key-signature enforced accidentals (no inline symbol; user must read key sig)
  {
    pitch: makePitch('F', 4, 1),
    clef: 'treble',
    keySignature: 'G',
    mistakeKey: 'L7-G-treble-F#4',
    mistakeLabel: 'G大调 F#4',
    promptHint: '注意谱号旁的 G 大调调号（F 升半音）',
  },
  {
    pitch: makePitch('F', 3, 1),
    clef: 'bass',
    keySignature: 'G',
    mistakeKey: 'L7-G-bass-F#3',
    mistakeLabel: 'G大调低音 F#3',
    promptHint: '注意低音谱号旁的 G 大调调号（F 升半音）',
  },
  {
    pitch: makePitch('B', 4, -1),
    clef: 'treble',
    keySignature: 'F',
    mistakeKey: 'L7-F-treble-Bb4',
    mistakeLabel: 'F大调 Bb4',
    promptHint: '注意谱号旁的 F 大调调号（B 降半音）',
  },
  {
    pitch: makePitch('B', 3, -1),
    clef: 'bass',
    keySignature: 'F',
    mistakeKey: 'L7-F-bass-Bb3',
    mistakeLabel: 'F大调低音 Bb3',
    promptHint: '注意低音谱号旁的 F 大调调号（B 降半音）',
  },
  {
    pitch: makePitch('F', 4, 1),
    clef: 'treble',
    keySignature: 'D',
    mistakeKey: 'L7-D-treble-F#4',
    mistakeLabel: 'D大调 F#4',
    promptHint: 'D 大调有两个升号：F#、C#',
  },
  {
    pitch: makePitch('C', 4, 1),
    clef: 'treble',
    keySignature: 'D',
    mistakeKey: 'L7-D-treble-C#4',
    mistakeLabel: 'D大调 C#4',
    promptHint: 'D 大调有两个升号：F#、C#',
  },
  {
    pitch: makePitch('C', 3, 1),
    clef: 'bass',
    keySignature: 'D',
    mistakeKey: 'L7-D-bass-C#3',
    mistakeLabel: 'D大调低音 C#3',
    promptHint: 'D 大调有两个升号：F#、C#',
  },
  {
    pitch: makePitch('B', 4, -1),
    clef: 'treble',
    keySignature: 'Bb',
    mistakeKey: 'L7-Bb-treble-Bb4',
    mistakeLabel: 'Bb大调 Bb4',
    promptHint: 'Bb 大调有两个降号：Bb、Eb',
  },
  {
    pitch: makePitch('E', 4, -1),
    clef: 'treble',
    keySignature: 'Bb',
    mistakeKey: 'L7-Bb-treble-Eb4',
    mistakeLabel: 'Bb大调 Eb4',
    promptHint: 'Bb 大调有两个降号：Bb、Eb',
  },
  {
    pitch: makePitch('E', 3, -1),
    clef: 'bass',
    keySignature: 'Bb',
    mistakeKey: 'L7-Bb-bass-Eb3',
    mistakeLabel: 'Bb大调低音 Eb3',
    promptHint: 'Bb 大调有两个降号：Bb、Eb',
  },
  // Key-signature natural cancellations (♮)
  {
    pitch: makePitch('F', 4, 0),
    clef: 'treble',
    keySignature: 'G',
    mistakeKey: 'L7-G-treble-F4nat',
    mistakeLabel: 'G大调还原 F4（♮）',
    promptHint: '注意音符前的还原记号 ♮',
  },
  {
    pitch: makePitch('B', 4, 0),
    clef: 'treble',
    keySignature: 'F',
    mistakeKey: 'L7-F-treble-B4nat',
    mistakeLabel: 'F大调还原 B4（♮）',
    promptHint: '注意音符前的还原记号 ♮',
  },
  {
    pitch: makePitch('C', 4, 0),
    clef: 'treble',
    keySignature: 'D',
    mistakeKey: 'L7-D-treble-C4nat',
    mistakeLabel: 'D大调还原 C4（♮）',
    promptHint: '注意音符前的还原记号 ♮',
  },
  {
    pitch: makePitch('E', 3, 0),
    clef: 'bass',
    keySignature: 'Bb',
    mistakeKey: 'L7-Bb-bass-E3nat',
    mistakeLabel: 'Bb大调低音还原 E3（♮）',
    promptHint: '注意音符前的还原记号 ♮',
  },
  {
    pitch: makePitch('F', 3, 0),
    clef: 'bass',
    keySignature: 'G',
    mistakeKey: 'L7-G-bass-F3nat',
    mistakeLabel: 'G大调低音还原 F3（♮）',
    promptHint: '注意音符前的还原记号 ♮',
  },
  {
    pitch: makePitch('B', 3, 0),
    clef: 'bass',
    keySignature: 'F',
    mistakeKey: 'L7-F-bass-B3nat',
    mistakeLabel: 'F大调低音还原 B3（♮）',
    promptHint: '注意音符前的还原记号 ♮',
  },
  // Temporary accidentals (#, b) in C major
  {
    pitch: makePitch('F', 4, 1),
    clef: 'treble',
    keySignature: 'C',
    mistakeKey: 'L7-C-treble-F#4',
    mistakeLabel: '临时升号 F#4',
  },
  {
    pitch: makePitch('C', 4, 1),
    clef: 'treble',
    keySignature: 'C',
    mistakeKey: 'L7-C-treble-C#4',
    mistakeLabel: '临时升号 C#4',
  },
  {
    pitch: makePitch('G', 4, 1),
    clef: 'treble',
    keySignature: 'C',
    mistakeKey: 'L7-C-treble-G#4',
    mistakeLabel: '临时升号 G#4',
  },
  {
    pitch: makePitch('B', 4, -1),
    clef: 'treble',
    keySignature: 'C',
    mistakeKey: 'L7-C-treble-Bb4',
    mistakeLabel: '临时降号 Bb4',
  },
  {
    pitch: makePitch('E', 4, -1),
    clef: 'treble',
    keySignature: 'C',
    mistakeKey: 'L7-C-treble-Eb4',
    mistakeLabel: '临时降号 Eb4',
  },
  {
    pitch: makePitch('A', 4, -1),
    clef: 'treble',
    keySignature: 'C',
    mistakeKey: 'L7-C-treble-Ab4',
    mistakeLabel: '临时降号 Ab4',
  },
  {
    pitch: makePitch('F', 3, 1),
    clef: 'bass',
    keySignature: 'C',
    mistakeKey: 'L7-C-bass-F#3',
    mistakeLabel: '低音临时升号 F#3',
  },
  {
    pitch: makePitch('B', 3, -1),
    clef: 'bass',
    keySignature: 'C',
    mistakeKey: 'L7-C-bass-Bb3',
    mistakeLabel: '低音临时降号 Bb3',
  },
];

interface IntervalPairSpec {
  intervalId: string;
  anchor: Pitch;
  target: Pitch;
}

const INTERVAL_PAIRS_BY_ID: Readonly<Record<string, readonly IntervalPairSpec[]>> = {
  M2: [
    { intervalId: 'M2', anchor: makePitch('C', 4), target: makePitch('D', 4) },
    { intervalId: 'M2', anchor: makePitch('D', 4), target: makePitch('E', 4) },
    { intervalId: 'M2', anchor: makePitch('F', 4), target: makePitch('G', 4) },
    { intervalId: 'M2', anchor: makePitch('G', 4), target: makePitch('A', 4) },
    { intervalId: 'M2', anchor: makePitch('A', 4), target: makePitch('B', 4) },
  ],
  m3: [
    { intervalId: 'm3', anchor: makePitch('D', 4), target: makePitch('F', 4) },
    { intervalId: 'm3', anchor: makePitch('E', 4), target: makePitch('G', 4) },
    { intervalId: 'm3', anchor: makePitch('A', 4), target: makePitch('C', 5) },
  ],
  M3: [
    { intervalId: 'M3', anchor: makePitch('C', 4), target: makePitch('E', 4) },
    { intervalId: 'M3', anchor: makePitch('F', 4), target: makePitch('A', 4) },
    { intervalId: 'M3', anchor: makePitch('G', 4), target: makePitch('B', 4) },
  ],
  P4: [
    { intervalId: 'P4', anchor: makePitch('C', 4), target: makePitch('F', 4) },
    { intervalId: 'P4', anchor: makePitch('D', 4), target: makePitch('G', 4) },
    { intervalId: 'P4', anchor: makePitch('E', 4), target: makePitch('A', 4) },
    { intervalId: 'P4', anchor: makePitch('G', 4), target: makePitch('C', 5) },
  ],
  P5: [
    { intervalId: 'P5', anchor: makePitch('C', 4), target: makePitch('G', 4) },
    { intervalId: 'P5', anchor: makePitch('D', 4), target: makePitch('A', 4) },
    { intervalId: 'P5', anchor: makePitch('E', 4), target: makePitch('B', 4) },
    { intervalId: 'P5', anchor: makePitch('F', 4), target: makePitch('C', 5) },
  ],
  P8: [{ intervalId: 'P8', anchor: makePitch('C', 4), target: makePitch('C', 5) }],
};

interface TriadSpec {
  symbol: string;
  nameZh: string;
  pitches: Pitch[];
  shapeHint: string;
}

const TRIAD_POOL: readonly TriadSpec[] = [
  {
    symbol: 'C',
    nameZh: 'C 大三和弦',
    pitches: buildTriadPitches(makePitch('C', 4), 'major', 0),
    shapeHint: '三音都在“线”上（下加一线-一线-二线），隔一个白键按一个。',
  },
  {
    symbol: 'Dm',
    nameZh: 'Dm 小三和弦',
    pitches: buildTriadPitches(makePitch('D', 4), 'minor', 0),
    shapeHint: '三音都在“间”里（下加一间-一间-二间），隔一个白键按一个。',
  },
  {
    symbol: 'Em',
    nameZh: 'Em 小三和弦',
    pitches: buildTriadPitches(makePitch('E', 4), 'minor', 0),
    shapeHint: '三音都在“线”上（一线-二线-三线），隔一个白键按一个。',
  },
  {
    symbol: 'F',
    nameZh: 'F 大三和弦',
    pitches: buildTriadPitches(makePitch('F', 4), 'major', 0),
    shapeHint: '三音都在“间”里（一间-二间-三间），隔一个白键按一个。',
  },
  {
    symbol: 'G',
    nameZh: 'G 大三和弦',
    pitches: buildTriadPitches(makePitch('G', 4), 'major', 0),
    shapeHint: '三音都在“线”上（二线-三线-四线），隔一个白键按一个。',
  },
  {
    symbol: 'Am',
    nameZh: 'Am 小三和弦',
    pitches: buildTriadPitches(makePitch('A', 4), 'minor', 0),
    shapeHint: '三音都在“间”里（二间-三间-四间），隔一个白键按一个。',
  },
];

function generateStepwisePhrase(rng: () => number, prevMistakeKey?: string): Pitch[] {
  for (let attempt = 0; attempt < 6; attempt++) {
    const length = 4 + Math.floor(rng() * 3); // 4..6 notes
    const startChoices = [0, 2, 4, 7]; // C4, E4, G4, C5 anchors
    let idx = pickRandom(startChoices, rng);
    const pitches: Pitch[] = [WHITE_C4_TO_C5[idx]!];

    for (let i = 1; i < length; i++) {
      const candidates: number[] = [];
      for (const delta of [-1, 1]) {
        const next = idx + delta;
        if (next >= 0 && next < WHITE_C4_TO_C5.length) {
          candidates.push(next, next); // Weight stepwise movement higher
        }
      }
      for (const delta of [-2, 2]) {
        const next = idx + delta;
        if (next >= 0 && next < WHITE_C4_TO_C5.length) {
          candidates.push(next);
        }
      }
      idx = pickRandom(candidates, rng);
      pitches.push(WHITE_C4_TO_C5[idx]!);
    }

    const key = `PHR-${pitches.map((p) => p.label).join('-')}`;
    if (!prevMistakeKey || key !== prevMistakeKey) {
      return pitches;
    }
  }
  return [makePitch('C', 4), makePitch('D', 4), makePitch('E', 4), makePitch('F', 4)];
}

function buildSingleNoteQuestion(
  stage: SightStageConfig,
  pool: readonly SingleNoteSpec[],
  prevMistakeKey: string | undefined,
  rng: () => number,
): SightQuestion {
  const chosen = pickAvoidingKey(pool, (item) => item.mistakeKey, prevMistakeKey, rng);
  const staffMode =
    stage.id === 'L7' ? chosen.clef : stage.staffMode;
  return {
    id: nextQuestionId(stage.id),
    stageId: stage.id,
    kind: stage.kind,
    clef: chosen.clef,
    staffMode,
    keySignature: chosen.keySignature,
    forceAccidental: chosen.forceAccidental,
    pitches: [chosen.pitch],
    targetMidis: [chosen.pitch.midi],
    mistakeKey: chosen.mistakeKey,
    mistakeLabel: chosen.mistakeLabel,
    theoryCardId: stage.theoryCardId,
    promptHint: chosen.promptHint,
  };
}

export function generateSightQuestion(
  stageId: SightStageId,
  prevMistakeKey?: string,
  rng: () => number = Math.random,
): SightQuestion {
  const stage = getSightStage(stageId);

  switch (stageId) {
    case 'L0': {
      const target = pickAvoidingKey(
        WHITE_C4_TO_B4,
        (p) => `L0-${p.letter}`,
        prevMistakeKey,
        rng,
      );
      return {
        id: nextQuestionId(stageId),
        stageId,
        kind: 'keyboard-warmup',
        clef: 'treble',
        staffMode: 'none',
        pitches: [target],
        targetMidis: [target.midi],
        mistakeKey: `L0-${target.letter}`,
        mistakeLabel: `白键 ${target.label}（${target.solfegeLabel}）`,
        theoryCardId: stage.theoryCardId,
      };
    }

    case 'L1':
      return buildSingleNoteQuestion(stage, L1_POOL, prevMistakeKey, rng);
    case 'L2':
      return buildSingleNoteQuestion(stage, L2_POOL, prevMistakeKey, rng);
    case 'L3':
      return buildSingleNoteQuestion(stage, L3_POOL, prevMistakeKey, rng);
    case 'L4':
      return buildSingleNoteQuestion(stage, L4_POOL, prevMistakeKey, rng);
    case 'L5':
      return buildSingleNoteQuestion(stage, L5_POOL, prevMistakeKey, rng);
    case 'L6':
      return buildSingleNoteQuestion(stage, L6_POOL, prevMistakeKey, rng);
    case 'L7':
      return buildSingleNoteQuestion(stage, L7_POOL, prevMistakeKey, rng);

    case 'INT': {
      // Pick interval uniformly across M2, m3, M3, P4, P5, P8, avoiding repeating prevMistakeKey.
      const intervalCandidates = BEGINNER_INTERVALS.filter((iv) => {
        const pairs = INTERVAL_PAIRS_BY_ID[iv.id] ?? [];
        return pairs.some(
          (pair) => `INT-${iv.id}-${pair.anchor.name}-${pair.target.name}` !== prevMistakeKey,
        );
      });
      const interval = pickRandom(
        intervalCandidates.length > 0 ? intervalCandidates : BEGINNER_INTERVALS,
        rng,
      );
      const pairs = INTERVAL_PAIRS_BY_ID[interval.id]!;
      const chosen = pickAvoidingKey(
        pairs,
        (pair) => `INT-${interval.id}-${pair.anchor.name}-${pair.target.name}`,
        prevMistakeKey,
        rng,
      );
      return {
        id: nextQuestionId(stageId),
        stageId,
        kind: 'interval',
        clef: 'treble',
        staffMode: 'treble',
        pitches: [chosen.anchor, chosen.target],
        targetMidis: [chosen.target.midi],
        anchorPitch: chosen.anchor,
        interval,
        mistakeKey: `INT-${interval.id}-${chosen.anchor.name}-${chosen.target.name}`,
        mistakeLabel: `${chosen.anchor.name}→${chosen.target.name}（${interval.nameZh}）`,
        theoryCardId: stage.theoryCardId,
      };
    }

    case 'PHR': {
      const pitches = generateStepwisePhrase(rng, prevMistakeKey);
      const seqLabel = pitches.map((p) => p.label).join('-');
      return {
        id: nextQuestionId(stageId),
        stageId,
        kind: 'phrase',
        clef: 'treble',
        staffMode: 'treble',
        pitches,
        targetMidis: pitches.map((p) => p.midi),
        mistakeKey: `PHR-${seqLabel}`,
        mistakeLabel: `短乐句 ${seqLabel}`,
        theoryCardId: stage.theoryCardId,
      };
    }

    case 'CHD': {
      const triad = pickAvoidingKey(TRIAD_POOL, (t) => `CHD-${t.symbol}`, prevMistakeKey, rng);
      return {
        id: nextQuestionId(stageId),
        stageId,
        kind: 'chord',
        clef: 'treble',
        staffMode: 'treble',
        pitches: triad.pitches,
        targetMidis: triad.pitches.map((p) => p.midi),
        chordSymbol: triad.symbol,
        chordNameZh: triad.nameZh,
        chordShapeHint: triad.shapeHint,
        mistakeKey: `CHD-${triad.symbol}`,
        mistakeLabel: `${triad.symbol}（${triad.pitches.map((p) => p.label).join('-')}）`,
        theoryCardId: stage.theoryCardId,
      };
    }
  }
}

function buildSingleNoteWrongMessage(
  question: SightQuestion,
  target: Pitch,
  pressedMidi: number,
  dualRowGrandStaff: boolean,
): string {
  const parts: string[] = [];

  if (
    question.staffMode === 'grand' &&
    dualRowGrandStaff &&
    pitchClassOf(pressedMidi) === target.pitchClass &&
    pressedMidi !== target.midi
  ) {
    parts.push('音名对了，但八度不对！高音谱表请按上排右手区，低音谱表请按下排左手区。');
  }

  if (question.keySignature && question.keySignature !== 'C') {
    const keyInfo = KEY_SIGNATURES[question.keySignature];
    const keyAcc = accidentalInKey(target.letter, question.keySignature);
    if (target.accidental === 0 && keyAcc !== 0) {
      parts.push(
        `${explainFromAnchor(target, question.clef)}音符前有还原记号（♮），取消了${keyInfo.nameZh}调号的升降，弹白键 ${target.label}。`,
      );
    } else if (target.accidental !== 0 && keyAcc === target.accidental) {
      parts.push(explainFromAnchor(target, question.clef, { keySigName: keyInfo.nameZh }));
    } else {
      parts.push(explainFromAnchor(target, question.clef));
    }
  } else if (question.forceAccidental === 'natural') {
    parts.push(
      `${explainFromAnchor(target, question.clef)}音符前有还原记号（♮），直接弹白键 ${target.label}。`,
    );
  } else {
    parts.push(explainFromAnchor(target, question.clef));
  }

  return parts.join('');
}

export function evaluateSightKeyPress(
  question: SightQuestion,
  pressedMidi: number,
  options?: EvaluateKeyPressOptions,
): SightKeyEvalResult {
  const dualRow = Boolean(options?.dualRowGrandStaff);
  const progressIndex = options?.progressIndex ?? 0;
  const prevCollected = options?.collectedMidis ?? [];

  switch (question.kind) {
    case 'keyboard-warmup': {
      const target = question.pitches[0]!;
      const isMatch = pitchClassOf(pressedMidi) === target.pitchClass;
      if (isMatch) {
        return {
          status: 'complete',
          correct: true,
          nextProgressIndex: 1,
          collectedMidis: [],
        };
      }
      const highlightMidis = target.letter === 'C' ? [60, 72] : [target.midi];
      return {
        status: 'wrong',
        correct: false,
        nextProgressIndex: 0,
        collectedMidis: [],
        expectedPitch: target,
        feedback: {
          message: explainWhiteKeyLandmark(target),
          highlightMidis,
          wrongMidi: pressedMidi,
          theoryCardId: question.theoryCardId,
        },
      };
    }

    case 'single-note': {
      const target = question.pitches[0]!;
      const usePitchClass = question.staffMode === 'grand' && !dualRow;
      const isMatch = usePitchClass
        ? pitchClassOf(pressedMidi) === target.pitchClass
        : pressedMidi === target.midi;

      if (isMatch) {
        return {
          status: 'complete',
          correct: true,
          nextProgressIndex: 1,
          collectedMidis: [],
        };
      }

      const stage = getSightStage(question.stageId);
      const startMidi =
        question.stageId === 'L7'
          ? question.clef === 'bass'
            ? 48
            : 60
          : stage.keyboardStartMidi;
      const highlightMidi = usePitchClass
        ? mapMidiToVisibleKeyboard(target.midi, startMidi, stage.keyboardWhiteKeyCount, false)
        : target.midi;

      return {
        status: 'wrong',
        correct: false,
        nextProgressIndex: 0,
        collectedMidis: [],
        expectedPitch: target,
        feedback: {
          message: buildSingleNoteWrongMessage(question, target, pressedMidi, dualRow),
          highlightMidis: [highlightMidi],
          wrongMidi: pressedMidi,
          theoryCardId: question.theoryCardId,
        },
      };
    }

    case 'interval': {
      const anchor = question.pitches[0]!;
      const target = question.pitches[1]!;
      const interval = question.interval!;
      if (pressedMidi === target.midi) {
        return {
          status: 'complete',
          correct: true,
          nextProgressIndex: 1,
          collectedMidis: [],
        };
      }
      if (pressedMidi === anchor.midi) {
        return {
          status: 'reference',
          correct: false,
          nextProgressIndex: 0,
          collectedMidis: [],
        };
      }
      return {
        status: 'wrong',
        correct: false,
        nextProgressIndex: 0,
        collectedMidis: [],
        expectedPitch: target,
        feedback: {
          message: `从 ${anchor.name}（${anchor.solfegeLabel}）往上跨 ${interval.nameZh} 是 ${target.name}（${target.solfegeLabel}）。特征：${interval.visualHintZh}。`,
          highlightMidis: [target.midi],
          wrongMidi: pressedMidi,
          theoryCardId: question.theoryCardId,
        },
      };
    }

    case 'phrase': {
      const expected = question.pitches[progressIndex];
      if (!expected) {
        return {
          status: 'complete',
          correct: true,
          nextProgressIndex: question.pitches.length,
          collectedMidis: [],
        };
      }
      if (pressedMidi === expected.midi) {
        const nextIdx = progressIndex + 1;
        const done = nextIdx >= question.pitches.length;
        return {
          status: done ? 'complete' : 'progress',
          correct: true,
          nextProgressIndex: nextIdx,
          collectedMidis: [],
        };
      }
      return {
        status: 'wrong',
        correct: false,
        nextProgressIndex: progressIndex,
        collectedMidis: [],
        expectedPitch: expected,
        feedback: {
          message: `第 ${progressIndex + 1} 音提示：${explainFromAnchor(expected, question.clef)}`,
          highlightMidis: [expected.midi],
          wrongMidi: pressedMidi,
          theoryCardId: question.theoryCardId,
        },
      };
    }

    case 'chord': {
      const targetSet = new Set(question.targetMidis);
      if (targetSet.has(pressedMidi)) {
        const nextCollected = prevCollected.includes(pressedMidi)
          ? [...prevCollected]
          : [...prevCollected, pressedMidi];
        const allCollected = question.targetMidis.every((m) => nextCollected.includes(m));
        return {
          status: allCollected ? 'complete' : 'progress',
          correct: true,
          nextProgressIndex: nextCollected.length,
          collectedMidis: nextCollected,
        };
      }

      const remaining = question.targetMidis.filter((m) => !prevCollected.includes(m));
      const names = question.pitches.map((p) => p.label).join(' - ');
      const solfeges = question.pitches.map((p) => p.solfegeLabel).join(' - ');
      return {
        status: 'wrong',
        correct: false,
        nextProgressIndex: prevCollected.length,
        collectedMidis: [...prevCollected],
        expectedPitch: question.pitches[0],
        feedback: {
          message: `${question.chordNameZh ?? question.chordSymbol ?? '三和弦'} 的 3 个组成音是 ${names}（${solfeges}）。${question.chordShapeHint ?? ''}`,
          highlightMidis: remaining.length > 0 ? remaining : [...question.targetMidis],
          wrongMidi: pressedMidi,
          theoryCardId: question.theoryCardId,
        },
      };
    }
  }
}

export function evaluateSightIntervalChoice(
  question: SightQuestion,
  chosenIntervalId: string,
): SightIntervalChoiceResult {
  if (question.kind !== 'interval' || !question.interval) {
    return { correct: false };
  }
  const anchor = question.pitches[0]!;
  const target = question.pitches[1]!;
  if (question.interval.id === chosenIntervalId) {
    return { correct: true };
  }
  return {
    correct: false,
    expectedPitch: target,
    feedback: {
      message: `这两个音是 ${question.interval.nameZh}（${anchor.name} → ${target.name}）。特征：${question.interval.visualHintZh}。`,
      highlightMidis: [target.midi],
      theoryCardId: question.theoryCardId,
    },
  };
}
