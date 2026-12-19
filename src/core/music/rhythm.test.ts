import { describe, expect, it } from 'vitest';
import {
  ACCEPT_WINDOW_MS,
  CURATED_RHYTHM_PATTERNS,
  METERS,
  METER_IDS,
  PERFECT_WINDOW_MS,
  TWO_HAND_DRILLS,
  computeTapTempoBpm,
  evaluateRhythmTap,
  extractExpectedBeats,
  formatTapFeedback,
  generateRhythmPattern,
  sumTokenBeats,
  summarizeRhythmRound,
} from './rhythm';

describe('METERS config', () => {
  it('defines 2/4, 3/4, 4/4, and 6/8 with matching accent lengths', () => {
    expect(METER_IDS).toEqual(['2/4', '3/4', '4/4', '6/8']);
    for (const id of METER_IDS) {
      const m = METERS[id];
      expect(m.id).toBe(id);
      expect(m.accentPattern.length).toBe(m.beatsPerBar);
      expect(m.accentPattern[0]).toBe('strong');
      expect(m.label.length).toBeGreaterThan(0);
    }
    expect(METERS['4/4'].accentPattern).toEqual(['strong', 'weak', 'medium', 'weak']);
    expect(METERS['6/8'].beatsPerBar).toBe(6);
    expect(METERS['6/8'].denominator).toBe(8);
  });
});

describe('computeTapTempoBpm', () => {
  it('returns null for fewer than 2 taps', () => {
    expect(computeTapTempoBpm([])).toBeNull();
    expect(computeTapTempoBpm([1000])).toBeNull();
  });

  it('computes accurate BPM from 2 to 6 taps', () => {
    // 500ms interval = 120 BPM
    expect(computeTapTempoBpm([1000, 1500])).toBe(120);
    // 750ms interval = 80 BPM
    expect(computeTapTempoBpm([0, 750, 1500, 2250])).toBe(80);
    // Uses only the last 6 taps (ignoring earlier slow taps)
    expect(computeTapTempoBpm([0, 1000, 2000, 2500, 3000, 3500, 4000, 4500])).toBe(120);
  });

  it('resets sequence when gap exceeds 2200ms', () => {
    // Gap of 2500ms before last tap leaves only 1 tap -> null
    expect(computeTapTempoBpm([1000, 1500, 4000])).toBeNull();
    // After reset, uses only the taps after the >2200ms gap
    // Before gap: 500ms (120 BPM); after gap: 600ms (100 BPM)
    expect(computeTapTempoBpm([1000, 1500, 4000, 4600, 5200])).toBe(100);
  });

  it('clamps BPM to [40, 200]', () => {
    // 100ms gap -> 600 BPM -> clamped to 200
    expect(computeTapTempoBpm([1000, 1100])).toBe(200);
    // 2000ms gap (<= 2200ms) -> 30 BPM -> clamped to 40
    expect(computeTapTempoBpm([1000, 3000])).toBe(40);
  });
});

describe('CURATED_RHYTHM_PATTERNS', () => {
  it('provides at least 8 curated beginner patterns covering all required durations', () => {
    expect(CURATED_RHYTHM_PATTERNS.length).toBeGreaterThanOrEqual(8);

    const allTokens = CURATED_RHYTHM_PATTERNS.flatMap((p) => p.tokens);
    expect(allTokens.some((t) => t.duration === 'whole' && !t.isRest)).toBe(true);
    expect(allTokens.some((t) => t.duration === 'half' && !t.isRest)).toBe(true);
    expect(allTokens.some((t) => t.duration === 'quarter' && !t.isRest)).toBe(true);
    expect(allTokens.some((t) => t.duration === 'eighth' && t.beamGroup !== undefined)).toBe(true);
    expect(allTokens.some((t) => t.duration === 'dotted-half' && !t.isRest)).toBe(true);
    expect(allTokens.some((t) => t.duration === 'dotted-quarter' && !t.isRest)).toBe(true);
    expect(allTokens.some((t) => t.duration === 'quarter' && t.isRest === true)).toBe(true);
  });

  it('has exact beat sums and consistent expectedBeats for every curated pattern', () => {
    for (const p of CURATED_RHYTHM_PATTERNS) {
      expect(sumTokenBeats(p.tokens)).toBe(p.totalBeats);
      expect(p.totalBeats).toBe(p.meter[0]);
      expect(p.expectedBeats).toEqual(extractExpectedBeats(p.tokens));
      expect(p.expectedBeats.length).toBeGreaterThan(0);
    }
  });
});

describe('generateRhythmPattern', () => {
  it('produces exact beat sums and valid expectedBeats across all meters', () => {
    // Deterministic LCG for reproducible coverage across many branches
    let seed = 42;
    const rng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (const meterId of METER_IDS) {
      const expectedTotal = METERS[meterId].beatsPerBar;
      for (let i = 0; i < 30; i++) {
        const pattern = generateRhythmPattern(meterId, rng);
        expect(pattern.meter).toEqual([METERS[meterId].beatsPerBar, METERS[meterId].denominator]);
        expect(pattern.totalBeats).toBe(expectedTotal);
        expect(sumTokenBeats(pattern.tokens)).toBe(expectedTotal);
        expect(pattern.expectedBeats).toEqual(extractExpectedBeats(pattern.tokens));
        expect(pattern.expectedBeats.length).toBeGreaterThan(0);
        // First beat is always a note (not a rest)
        expect(pattern.tokens[0]?.isRest).not.toBe(true);
        // Strictly ascending expectedBeats within [0, totalBeats)
        for (let k = 0; k < pattern.expectedBeats.length; k++) {
          const b = pattern.expectedBeats[k]!;
          expect(b).toBeGreaterThanOrEqual(0);
          expect(b).toBeLessThan(expectedTotal);
          if (k > 0) {
            expect(b).toBeGreaterThan(pattern.expectedBeats[k - 1]!);
          }
        }
      }
    }
  });
});

describe('evaluateRhythmTap', () => {
  const expected = [1.0, 2.0, 3.0, 4.0];

  it('grades taps within ±65ms as perfect', () => {
    expect(PERFECT_WINDOW_MS).toBe(65);
    const exact = evaluateRhythmTap(1.0, expected, new Set(), 0);
    expect(exact).toEqual({ matchedIndex: 0, deltaMs: 0, grade: 'perfect' });

    const slightlyEarly = evaluateRhythmTap(1.935, expected, new Set(), 0);
    expect(slightlyEarly).toEqual({ matchedIndex: 1, deltaMs: -65, grade: 'perfect' });

    const slightlyLate = evaluateRhythmTap(3.064, expected, new Set(), 0);
    expect(slightlyLate).toEqual({ matchedIndex: 2, deltaMs: 64, grade: 'perfect' });
  });

  it('grades taps between 66ms and 140ms as early or late', () => {
    expect(ACCEPT_WINDOW_MS).toBe(140);
    const early = evaluateRhythmTap(1.91, expected, new Set(), 0);
    expect(early).toEqual({ matchedIndex: 1, deltaMs: -90, grade: 'early' });
    expect(formatTapFeedback(early)).toBe('偏早 -90ms');

    const late = evaluateRhythmTap(2.14, expected, new Set(), 0);
    expect(late).toEqual({ matchedIndex: 1, deltaMs: 140, grade: 'late' });
    expect(formatTapFeedback(late)).toBe('偏晚 +140ms');
  });

  it('grades taps outside ±140ms as miss without consuming a beat', () => {
    const tooFar = evaluateRhythmTap(1.5, expected, new Set(), 0);
    expect(tooFar.grade).toBe('miss');
    expect(tooFar.matchedIndex).toBeNull();
  });

  it('skips already matched indices', () => {
    const matched = new Set<number>([0]);
    // Tap near beat 0 again should NOT match index 0
    const res = evaluateRhythmTap(1.01, expected, matched, 0);
    expect(res.matchedIndex).toBeNull();
    expect(res.grade).toBe('miss');

    // Tap near beat 1 matches index 1
    const res2 = evaluateRhythmTap(2.01, expected, matched, 0);
    expect(res2).toEqual({ matchedIndex: 1, deltaMs: 10, grade: 'perfect' });
  });

  it('applies audioOffsetMs compensation correctly for Bluetooth latency', () => {
    // User hears audio 80ms late on Bluetooth, so taps at 2.080s for beat at 2.000s.
    // With audioOffsetMs = +80, compensated delta is 0ms -> perfect!
    const compensated = evaluateRhythmTap(2.08, expected, new Set(), 80);
    expect(compensated).toEqual({ matchedIndex: 1, deltaMs: 0, grade: 'perfect' });

    // Without compensation, +80ms would be graded as 'late'
    const raw = evaluateRhythmTap(2.08, expected, new Set(), 0);
    expect(raw).toEqual({ matchedIndex: 1, deltaMs: 80, grade: 'late' });
  });

  it('summarizes a rhythm round accurately', () => {
    const grades = new Map([
      [0, 'perfect' as const],
      [1, 'perfect' as const],
      [2, 'early' as const],
    ]);
    const summary = summarizeRhythmRound(grades, 4, 1);
    expect(summary.totalExpected).toBe(4);
    expect(summary.perfectCount).toBe(2);
    expect(summary.earlyCount).toBe(1);
    expect(summary.lateCount).toBe(0);
    expect(summary.missCount).toBe(1);
    expect(summary.extraTaps).toBe(1);
    // (2 + 0.65) / 4 * 100 = 66.25 - 5 = 61.25 -> 61
    expect(summary.accuracyPercent).toBe(61);
  });
});

describe('TWO_HAND_DRILLS integrity', () => {
  it('contains 6 progressive drills with valid LH/RH tokens and beat arrays', () => {
    expect(TWO_HAND_DRILLS.length).toBe(6);

    const ids = new Set<string>();
    TWO_HAND_DRILLS.forEach((drill, idx) => {
      expect(drill.level).toBe(idx + 1);
      expect(ids.has(drill.id)).toBe(false);
      ids.add(drill.id);

      expect(sumTokenBeats(drill.leftTokens)).toBe(drill.totalBeats);
      expect(sumTokenBeats(drill.rightTokens)).toBe(drill.totalBeats);
      expect(drill.totalBeats).toBe(drill.meter[0]);
      expect(drill.leftBeats).toEqual(extractExpectedBeats(drill.leftTokens));
      expect(drill.rightBeats).toEqual(extractExpectedBeats(drill.rightTokens));
      expect(drill.leftBeats.length).toBeGreaterThan(0);
      expect(drill.rightBeats.length).toBeGreaterThan(0);
    });

    // Specifically check the 3/4 waltz drill (level 6)
    const waltz = TWO_HAND_DRILLS[5]!;
    expect(waltz.meter).toEqual([3, 4]);
    expect(waltz.leftBeats).toEqual([0]);
    expect(waltz.rightBeats).toEqual([1, 2]);
  });
});
