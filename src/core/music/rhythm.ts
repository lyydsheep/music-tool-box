import { NoteDuration } from '../engraving/staffLayout';

export type MeterId = '2/4' | '3/4' | '4/4' | '6/8';
export type BeatAccent = 'strong' | 'medium' | 'weak';

export interface MeterConfig {
  id: MeterId;
  beatsPerBar: number;
  denominator: number;
  accentPattern: readonly BeatAccent[];
  label: string;
}

export const METER_IDS: readonly MeterId[] = ['2/4', '3/4', '4/4', '6/8'];

export const METERS: Record<MeterId, MeterConfig> = {
  '2/4': {
    id: '2/4',
    beatsPerBar: 2,
    denominator: 4,
    accentPattern: ['strong', 'weak'],
    label: '2/4 拍（强-弱）',
  },
  '3/4': {
    id: '3/4',
    beatsPerBar: 3,
    denominator: 4,
    accentPattern: ['strong', 'weak', 'weak'],
    label: '3/4 拍（强-弱-弱）',
  },
  '4/4': {
    id: '4/4',
    beatsPerBar: 4,
    denominator: 4,
    accentPattern: ['strong', 'weak', 'medium', 'weak'],
    label: '4/4 拍（强-弱-次强-弱）',
  },
  '6/8': {
    id: '6/8',
    beatsPerBar: 6,
    denominator: 8,
    accentPattern: ['strong', 'weak', 'weak', 'medium', 'weak', 'weak'],
    label: '6/8 拍（强-弱-弱-次强-弱-弱）',
  },
};

export const MIN_BPM = 40;
export const MAX_BPM = 200;
export const TAP_TEMPO_RESET_GAP_MS = 2200;
export const TAP_TEMPO_MAX_TAPS = 6;

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return 80;
  return Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(bpm)));
}

/**
 * Computes BPM from the last 2 to 6 tap timestamps (in milliseconds).
 * Resets the tap sequence whenever a gap between consecutive taps exceeds 2200ms.
 * Result is clamped to [40, 200] BPM.
 */
export function computeTapTempoBpm(timestampsMs: readonly number[]): number | null {
  if (timestampsMs.length < 2) return null;

  const recent: number[] = [];
  const lastIdx = timestampsMs.length - 1;
  const lastVal = timestampsMs[lastIdx];
  if (lastVal === undefined || !Number.isFinite(lastVal)) return null;
  recent.push(lastVal);

  const minIdx = Math.max(0, lastIdx - (TAP_TEMPO_MAX_TAPS - 1));
  for (let i = lastIdx - 1; i >= minIdx; i--) {
    const prev = timestampsMs[i];
    const curr = recent[0];
    if (prev === undefined || curr === undefined || !Number.isFinite(prev)) break;
    const gap = curr - prev;
    if (gap <= 0 || gap > TAP_TEMPO_RESET_GAP_MS) {
      break;
    }
    recent.unshift(prev);
  }

  if (recent.length < 2) return null;
  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  const avgIntervalMs = (last - first) / (recent.length - 1);
  if (avgIntervalMs <= 0) return null;

  return clampBpm(60000 / avgIntervalMs);
}

export interface RhythmToken {
  duration: NoteDuration;
  beats: number;
  isRest?: boolean;
  beamGroup?: number;
}

export interface RhythmPattern {
  id: string;
  nameZh: string;
  meter: [number, number];
  totalBeats: number;
  tokens: RhythmToken[];
  expectedBeats: number[];
}

function roundBeat(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function extractExpectedBeats(tokens: readonly RhythmToken[]): number[] {
  const expected: number[] = [];
  let cursor = 0;
  for (const token of tokens) {
    if (!token.isRest) {
      expected.push(roundBeat(cursor));
    }
    cursor = roundBeat(cursor + token.beats);
  }
  return expected;
}

export function sumTokenBeats(tokens: readonly RhythmToken[]): number {
  let total = 0;
  for (const token of tokens) {
    total += token.beats;
  }
  return roundBeat(total);
}

function buildPattern(
  id: string,
  nameZh: string,
  meter: [number, number],
  tokens: RhythmToken[],
): RhythmPattern {
  return {
    id,
    nameZh,
    meter,
    totalBeats: sumTokenBeats(tokens),
    tokens,
    expectedBeats: extractExpectedBeats(tokens),
  };
}

export const CURATED_RHYTHM_PATTERNS: readonly RhythmPattern[] = [
  buildPattern('curated-quarters-44', '稳步四分音符', [4, 4], [
    { duration: 'quarter', beats: 1 },
    { duration: 'quarter', beats: 1 },
    { duration: 'quarter', beats: 1 },
    { duration: 'quarter', beats: 1 },
  ]),
  buildPattern('curated-halves-44', '二分长音呼吸', [4, 4], [
    { duration: 'half', beats: 2 },
    { duration: 'half', beats: 2 },
  ]),
  buildPattern('curated-whole-44', '全音符四拍保持', [4, 4], [
    { duration: 'whole', beats: 4 },
  ]),
  buildPattern('curated-eighths-44', '八分音符小跑', [4, 4], [
    { duration: 'quarter', beats: 1 },
    { duration: 'eighth', beats: 0.5, beamGroup: 1 },
    { duration: 'eighth', beats: 0.5, beamGroup: 1 },
    { duration: 'quarter', beats: 1 },
    { duration: 'eighth', beats: 0.5, beamGroup: 2 },
    { duration: 'eighth', beats: 0.5, beamGroup: 2 },
  ]),
  buildPattern('curated-rest-44', '第三拍空出休止', [4, 4], [
    { duration: 'quarter', beats: 1 },
    { duration: 'quarter', beats: 1 },
    { duration: 'quarter', beats: 1, isRest: true },
    { duration: 'quarter', beats: 1 },
  ]),
  buildPattern('curated-dotted-half-44', '附点二分三拍', [4, 4], [
    { duration: 'dotted-half', beats: 3 },
    { duration: 'quarter', beats: 1 },
  ]),
  buildPattern('curated-dotted-quarter-44', '附点四分与八分', [4, 4], [
    { duration: 'dotted-quarter', beats: 1.5 },
    { duration: 'eighth', beats: 0.5 },
    { duration: 'half', beats: 2 },
  ]),
  buildPattern('curated-rest-eighths-44', '休止与八分组合', [4, 4], [
    { duration: 'eighth', beats: 0.5, beamGroup: 1 },
    { duration: 'eighth', beats: 0.5, beamGroup: 1 },
    { duration: 'quarter', beats: 1, isRest: true },
    { duration: 'eighth', beats: 0.5, beamGroup: 2 },
    { duration: 'eighth', beats: 0.5, beamGroup: 2 },
    { duration: 'quarter', beats: 1 },
  ]),
  buildPattern('curated-waltz-34', '3/4 圆舞曲基础', [3, 4], [
    { duration: 'quarter', beats: 1 },
    { duration: 'eighth', beats: 0.5, beamGroup: 1 },
    { duration: 'eighth', beats: 0.5, beamGroup: 1 },
    { duration: 'quarter', beats: 1 },
  ]),
  buildPattern('curated-march-24', '2/4 进行曲步伐', [2, 4], [
    { duration: 'eighth', beats: 0.5, beamGroup: 1 },
    { duration: 'eighth', beats: 0.5, beamGroup: 1 },
    { duration: 'quarter', beats: 1 },
  ]),
];

let generatedCounter = 0;

/**
 * Procedurally builds a musically valid beginner rhythm pattern for the given meter.
 * For /4 meters, quarter note = 1 beat (totalBeats = beatsPerBar).
 * For 6/8 meter, eighth note = 1 beat (totalBeats = 6, grouped in two 3-eighth cells).
 */
export function generateRhythmPattern(
  meterId: MeterId = '4/4',
  rng: () => number = Math.random,
): RhythmPattern {
  const cfg = METERS[meterId];
  const tokens: RhythmToken[] = [];
  let beamId = 1;

  if (meterId === '6/8') {
    // Two compound groups of 3 eighth-note beats each
    for (let g = 0; g < 2; g++) {
      const r = rng();
      if (r < 0.35) {
        const bg = beamId++;
        tokens.push(
          { duration: 'eighth', beats: 1, beamGroup: bg },
          { duration: 'eighth', beats: 1, beamGroup: bg },
          { duration: 'eighth', beats: 1, beamGroup: bg },
        );
      } else if (r < 0.7) {
        tokens.push(
          { duration: 'quarter', beats: 2 },
          { duration: 'eighth', beats: 1 },
        );
      } else if (r < 0.9 || g === 0) {
        tokens.push({ duration: 'dotted-quarter', beats: 3 });
      } else {
        tokens.push(
          { duration: 'quarter', beats: 2 },
          { duration: 'eighth', beats: 1, isRest: true },
        );
      }
    }
  } else {
    let remaining = cfg.beatsPerBar;
    let cursor = 0;
    let lastWasRest = false;

    while (remaining > 0.001) {
      type Candidate = { weight: number; make: () => RhythmToken[] };
      const candidates: Candidate[] = [];

      // Single quarter note (1 beat)
      candidates.push({
        weight: 3,
        make: () => [{ duration: 'quarter', beats: 1 }],
      });

      // Beamed eighth pair (1 beat)
      candidates.push({
        weight: 3,
        make: () => {
          const bg = beamId++;
          return [
            { duration: 'eighth', beats: 0.5, beamGroup: bg },
            { duration: 'eighth', beats: 0.5, beamGroup: bg },
          ];
        },
      });

      // Quarter rest (1 beat) - never on beat 0 and never consecutive
      if (cursor > 0 && !lastWasRest) {
        candidates.push({
          weight: 1.5,
          make: () => [{ duration: 'quarter', beats: 1, isRest: true }],
        });
      }

      // Half note (2 beats) - allowed on beat 0 or beat 2
      if (remaining >= 2 && (cursor === 0 || cursor === 2)) {
        candidates.push({
          weight: 2,
          make: () => [{ duration: 'half', beats: 2 }],
        });
      }

      // Dotted quarter + eighth (2 beats) - allowed on beat 0 or beat 2
      if (remaining >= 2 && (cursor === 0 || cursor === 2)) {
        candidates.push({
          weight: 1.6,
          make: () => [
            { duration: 'dotted-quarter', beats: 1.5 },
            { duration: 'eighth', beats: 0.5 },
          ],
        });
      }

      // Dotted half (3 beats) - allowed on beat 0 in 3/4 or 4/4
      if (remaining >= 3 && cursor === 0 && cfg.beatsPerBar >= 3) {
        candidates.push({
          weight: 0.9,
          make: () => [{ duration: 'dotted-half', beats: 3 }],
        });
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

      const cell = chosen.make();
      for (const tok of cell) {
        tokens.push(tok);
        cursor = roundBeat(cursor + tok.beats);
        remaining = roundBeat(remaining - tok.beats);
        lastWasRest = Boolean(tok.isRest);
      }
    }
  }

  generatedCounter += 1;
  return buildPattern(
    `gen-${meterId.replace('/', '')}-${generatedCounter}`,
    `随机节奏（${meterId} 拍）`,
    [cfg.beatsPerBar, cfg.denominator],
    tokens,
  );
}

export type TapGrade = 'perfect' | 'early' | 'late' | 'miss';

export const PERFECT_WINDOW_MS = 65;
export const ACCEPT_WINDOW_MS = 140;

export interface TapEvaluation {
  matchedIndex: number | null;
  deltaMs: number;
  grade: TapGrade;
}

/**
 * Evaluates a user tap timestamp against expected beat timestamps.
 * `audioOffsetMs` compensates for Bluetooth/device audio latency:
 * positive audioOffsetMs means the user hears audio later and taps later,
 * so effective deltaMs = (tapTimeSec - expectedTimeSec) * 1000 - audioOffsetMs.
 *
 * Windows:
 * - |deltaMs| <= 65ms  -> 'perfect'
 * - |deltaMs| <= 140ms -> 'early' (deltaMs < 0) or 'late' (deltaMs > 0)
 * - |deltaMs| > 140ms  -> 'miss' (matchedIndex = null)
 */
export function evaluateRhythmTap(
  tapTimeSec: number,
  expectedTimesSec: readonly number[],
  matchedIndices: ReadonlySet<number>,
  audioOffsetMs = 0,
): TapEvaluation {
  let bestIndex: number | null = null;
  let bestDeltaMs = Infinity;

  for (let i = 0; i < expectedTimesSec.length; i++) {
    if (matchedIndices.has(i)) continue;
    const expectedSec = expectedTimesSec[i];
    if (expectedSec === undefined) continue;
    const deltaMs = (tapTimeSec - expectedSec) * 1000 - audioOffsetMs;
    if (Math.abs(deltaMs) < Math.abs(bestDeltaMs)) {
      bestDeltaMs = deltaMs;
      bestIndex = i;
    }
  }

  if (bestIndex === null || !Number.isFinite(bestDeltaMs)) {
    return { matchedIndex: null, deltaMs: 0, grade: 'miss' };
  }

  const roundedDelta = Math.round(bestDeltaMs);
  const absDelta = Math.abs(roundedDelta);

  if (absDelta <= PERFECT_WINDOW_MS) {
    return { matchedIndex: bestIndex, deltaMs: roundedDelta, grade: 'perfect' };
  }
  if (absDelta <= ACCEPT_WINDOW_MS) {
    return {
      matchedIndex: bestIndex,
      deltaMs: roundedDelta,
      grade: roundedDelta < 0 ? 'early' : 'late',
    };
  }
  return { matchedIndex: null, deltaMs: roundedDelta, grade: 'miss' };
}

export interface RhythmRoundSummary {
  totalExpected: number;
  perfectCount: number;
  earlyCount: number;
  lateCount: number;
  missCount: number;
  extraTaps: number;
  accuracyPercent: number;
}

export function summarizeRhythmRound(
  matchedGrades: ReadonlyMap<number, TapGrade>,
  totalExpected: number,
  extraTaps = 0,
): RhythmRoundSummary {
  let perfectCount = 0;
  let earlyCount = 0;
  let lateCount = 0;
  let missCount = 0;

  for (let i = 0; i < totalExpected; i++) {
    const g = matchedGrades.get(i);
    if (g === 'perfect') perfectCount++;
    else if (g === 'early') earlyCount++;
    else if (g === 'late') lateCount++;
    else missCount++;
  }

  // Perfect = 100% credit, Early/Late = 65% credit, Miss = 0%; mild penalty for stray taps
  const rawScore =
    totalExpected > 0
      ? ((perfectCount + (earlyCount + lateCount) * 0.65) / totalExpected) * 100
      : 0;
  const penalty = Math.min(30, extraTaps * 5);
  const accuracyPercent = Math.max(0, Math.min(100, Math.round(rawScore - penalty)));

  return {
    totalExpected,
    perfectCount,
    earlyCount,
    lateCount,
    missCount,
    extraTaps,
    accuracyPercent,
  };
}

export function formatTapFeedback(evalResult: TapEvaluation): string {
  if (evalResult.grade === 'miss') {
    return '空敲 / 偏离拍点';
  }
  const sign = evalResult.deltaMs > 0 ? '+' : '';
  if (evalResult.grade === 'perfect') {
    return `准 ${sign}${evalResult.deltaMs}ms`;
  }
  if (evalResult.grade === 'early') {
    return `偏早 ${evalResult.deltaMs}ms`;
  }
  return `偏晚 +${evalResult.deltaMs}ms`;
}

export function formatBeatLabel(beatOffset: number, isRest?: boolean): string {
  if (isRest) return '休';
  const whole = Math.floor(beatOffset) + 1;
  const frac = roundBeat(beatOffset - Math.floor(beatOffset));
  if (frac === 0) return String(whole);
  if (Math.abs(frac - 0.5) < 0.05) return `${whole}&`;
  return `${whole}+`;
}

export interface TwoHandDrill {
  id: string;
  level: number;
  nameZh: string;
  tipZh: string;
  meter: [number, number];
  totalBeats: number;
  defaultBpm: number;
  leftTokens: RhythmToken[];
  rightTokens: RhythmToken[];
  leftBeats: number[];
  rightBeats: number[];
}

function buildTwoHandDrill(
  id: string,
  level: number,
  nameZh: string,
  tipZh: string,
  meter: [number, number],
  defaultBpm: number,
  leftTokens: RhythmToken[],
  rightTokens: RhythmToken[],
): TwoHandDrill {
  return {
    id,
    level,
    nameZh,
    tipZh,
    meter,
    totalBeats: sumTokenBeats(leftTokens),
    defaultBpm,
    leftTokens,
    rightTokens,
    leftBeats: extractExpectedBeats(leftTokens),
    rightBeats: extractExpectedBeats(rightTokens),
  };
}

export const TWO_HAND_DRILLS: readonly TwoHandDrill[] = [
  buildTwoHandDrill(
    'th-1-lh-quarter-rh-half',
    1,
    '左稳右长（四分对二分）',
    '左手稳稳走 1-2-3-4，右手只在第 1、3 拍落下并保持两拍。',
    [4, 4],
    60,
    [
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
    ],
    [
      { duration: 'half', beats: 2 },
      { duration: 'half', beats: 2 },
    ],
  ),
  buildTwoHandDrill(
    'th-2-lh-quarter-rh-quarter',
    2,
    '双手齐奏（四分同步）',
    '左右手同时落在每一拍上，体会双手整齐起落的稳定感。',
    [4, 4],
    65,
    [
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
    ],
    [
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
    ],
  ),
  buildTwoHandDrill(
    'th-3-lh-quarter-rh-eighths',
    3,
    '右手加花（四分对八分）',
    '左手依然匀速 1-2-3-4，右手在第 2、4 拍敲出均匀的八分音符。',
    [4, 4],
    60,
    [
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
    ],
    [
      { duration: 'quarter', beats: 1 },
      { duration: 'eighth', beats: 0.5, beamGroup: 1 },
      { duration: 'eighth', beats: 0.5, beamGroup: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'eighth', beats: 0.5, beamGroup: 2 },
      { duration: 'eighth', beats: 0.5, beamGroup: 2 },
    ],
  ),
  buildTwoHandDrill(
    'th-4-lh-quarter-rh-rest3',
    4,
    '右手留白（第三拍休止）',
    '第 3 拍右手停住不敲，但左手不要跟着停下来！',
    [4, 4],
    65,
    [
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
    ],
    [
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1, isRest: true },
      { duration: 'quarter', beats: 1 },
    ],
  ),
  buildTwoHandDrill(
    'th-5-lh-quarter-rh-dotted',
    5,
    '附点错位（右手附点节奏）',
    '右手第 1 拍附点延长到第 2 拍后半拍再敲，左手稳守第 2 拍正拍。',
    [4, 4],
    60,
    [
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
    ],
    [
      { duration: 'dotted-quarter', beats: 1.5 },
      { duration: 'eighth', beats: 0.5 },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
    ],
  ),
  buildTwoHandDrill(
    'th-6-waltz-34',
    6,
    '圆舞曲伴奏（3/4 拍交错）',
    '典型的“咚-嚓-嚓”：第 1 拍左手弹低音，第 2、3 拍右手接力和弦。',
    [3, 4],
    75,
    [{ duration: 'dotted-half', beats: 3 }],
    [
      { duration: 'quarter', beats: 1, isRest: true },
      { duration: 'quarter', beats: 1 },
      { duration: 'quarter', beats: 1 },
    ],
  ),
];

export function describeTempoZh(bpm: number): string {
  if (bpm < 60) return '广板 · 极慢';
  if (bpm < 76) return '慢板 · 舒缓';
  if (bpm < 96) return '行板 · 步行';
  if (bpm < 116) return '中板 · 稳健';
  if (bpm < 144) return '快板 · 轻快';
  return '急板 · 疾驰';
}
