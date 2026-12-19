import { describe, expect, it } from 'vitest';
import {
  CHORD_COLOR_CHOICES,
  DIRECTION_DIFFICULTIES,
  DIRECTION_GAP_MS,
  EAR_MODES,
  FIVE_FINGER_C_MAJOR,
  INTERVAL_EAR_CHOICES,
  buildDirectionAudioEvents,
  buildMelodyAudioEvents,
  evaluateDirectionAnswer,
  evaluateMelodyStep,
  evaluateQualityAnswer,
  generateDirectionQuestion,
  generateMelodyQuestion,
  generateQualityQuestion,
} from './earTraining';

function makeSeededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('core/engine/generators/earTraining', () => {
  it('exposes metadata for all 3 ear training drills', () => {
    expect(EAR_MODES.map((m) => m.id)).toEqual(['direction', 'quality', 'melody']);
    expect(CHORD_COLOR_CHOICES.map((c) => c.title)).toEqual([
      '大三和弦 · 明亮',
      '小三和弦 · 柔和忧伤',
    ]);
    expect(INTERVAL_EAR_CHOICES.map((c) => c.id)).toEqual(['P8', 'P5', 'M3', 'M2']);
  });

  describe('direction drill (音高方向判断)', () => {
    it('respects progressive semitone ranges for easy, medium, and hard tiers', () => {
      const rng = makeSeededRng(101);
      for (const spec of DIRECTION_DIFFICULTIES) {
        const seenAnswers = new Set<string>();
        let prev = generateDirectionQuestion(spec.id, rng);
        for (let i = 0; i < 60; i++) {
          const q = generateDirectionQuestion(spec.id, rng, prev);
          prev = q;
          seenAnswers.add(q.expected);
          expect(q.gapMs).toBe(DIRECTION_GAP_MS);
          expect(q.gapMs).toBe(450);
          expect(q.first.midi).toBeGreaterThanOrEqual(60);
          expect(q.first.midi).toBeLessThanOrEqual(72);
          expect(q.second.midi).toBeGreaterThanOrEqual(60);
          expect(q.second.midi).toBeLessThanOrEqual(72);

          const diff = q.second.midi - q.first.midi;
          expect(q.semitoneDelta).toBe(diff);
          if (q.expected === 'same') {
            expect(diff).toBe(0);
          } else if (q.expected === 'higher') {
            expect(diff).toBeGreaterThanOrEqual(spec.minSemitones);
            expect(diff).toBeLessThanOrEqual(spec.maxSemitones);
          } else {
            expect(-diff).toBeGreaterThanOrEqual(spec.minSemitones);
            expect(-diff).toBeLessThanOrEqual(spec.maxSemitones);
          }
        }
        expect(seenAnswers).toEqual(new Set(['higher', 'same', 'lower']));
      }
    });

    it('evaluates higher, same, and lower answers accurately with highlightMidis', () => {
      const rng = makeSeededRng(202);
      const qHigh = (() => {
        let q = generateDirectionQuestion('easy', rng);
        while (q.expected !== 'higher') q = generateDirectionQuestion('easy', rng);
        return q;
      })();
      const resRight = evaluateDirectionAnswer(qHigh, 'higher');
      expect(resRight.correct).toBe(true);
      expect(resRight.highlightMidis).toEqual([qHigh.first.midi, qHigh.second.midi]);
      expect(resRight.explanationZh).toContain('高了');

      const resWrong = evaluateDirectionAnswer(qHigh, 'lower');
      expect(resWrong.correct).toBe(false);
      expect(resWrong.expected).toBe('higher');
      expect(resWrong.explanationZh).toContain('更高');

      const qSame = (() => {
        let q = generateDirectionQuestion('hard', rng);
        while (q.expected !== 'same') q = generateDirectionQuestion('hard', rng);
        return q;
      })();
      const resSame = evaluateDirectionAnswer(qSame, 'same');
      expect(resSame.correct).toBe(true);
      expect(resSame.highlightMidis).toEqual([qSame.first.midi]);
      expect(resSame.explanationZh).toContain('完全相同');

      const events = buildDirectionAudioEvents(qHigh);
      expect(events).toHaveLength(2);
      expect(events[0]?.offsetSec).toBe(0);
      expect(events[1]?.offsetSec).toBeCloseTo(0.45, 5);
    });
  });

  describe('quality drill (音程与和弦色彩听辨)', () => {
    it('generates valid major and minor triads in chord-color sub-track', () => {
      const rng = makeSeededRng(303);
      const seen = new Set<string>();
      let prev = generateQualityQuestion('chord-color', rng);

      for (let i = 0; i < 40; i++) {
        const q = generateQualityQuestion('chord-color', rng, prev);
        prev = q;
        seen.add(q.expected);
        expect(q.subTrack).toBe('chord-color');
        expect(q.pitches).toHaveLength(3);
        const intervals = q.pitches.map((p) => p.midi - q.root.midi);
        if (q.expected === 'major') {
          expect(intervals).toEqual([0, 4, 7]);
        } else {
          expect(intervals).toEqual([0, 3, 7]);
        }
        const evRight = evaluateQualityAnswer(q, q.expected);
        expect(evRight.correct).toBe(true);
        expect(evRight.highlightMidis).toEqual(q.pitches.map((p) => p.midi));
      }
      expect(seen).toEqual(new Set(['major', 'minor']));
    });

    it('generates valid P8, P5, M3, M2 intervals in interval-ear sub-track', () => {
      const rng = makeSeededRng(404);
      const seen = new Set<string>();
      const expectedSemitones: Record<string, number> = { P8: 12, P5: 7, M3: 4, M2: 2 };
      let prev = generateQualityQuestion('interval-ear', rng);

      for (let i = 0; i < 80; i++) {
        const q = generateQualityQuestion('interval-ear', rng, prev);
        prev = q;
        seen.add(q.expected);
        expect(q.subTrack).toBe('interval-ear');
        expect(q.pitches).toHaveLength(2);
        const diff = q.pitches[1]!.midi - q.pitches[0]!.midi;
        expect(diff).toBe(expectedSemitones[q.expected]);
        // Keyboard range covers top pitch
        expect(q.keyboardRange.startMidi).toBe(60);
        expect(q.keyboardRange.whiteKeyCount).toBeGreaterThanOrEqual(8);
      }
      expect(seen).toEqual(new Set(['P8', 'P5', 'M3', 'M2']));

      const wrongEval = evaluateQualityAnswer(prev, prev.expected === 'P8' ? 'M2' : 'P8');
      expect(wrongEval.correct).toBe(false);
      expect(wrongEval.explanationZh).toContain(prev.expected);
    });
  });

  describe('melody drill (听音模弹)', () => {
    it('generates 3-4 mostly stepwise notes within C4-G4 5-finger C major range', () => {
      const rng = makeSeededRng(505);
      const allowedMidis = new Set(FIVE_FINGER_C_MAJOR.map((p) => p.midi));
      const lengths = new Set<number>();
      let prev = generateMelodyQuestion(undefined, rng);

      for (let i = 0; i < 60; i++) {
        const q = generateMelodyQuestion(undefined, rng, prev);
        prev = q;
        lengths.add(q.notes.length);
        expect(q.notes.length).toBeGreaterThanOrEqual(3);
        expect(q.notes.length).toBeLessThanOrEqual(4);
        expect(q.startNote.midi).toBe(q.notes[0]!.midi);

        const uniqueMidis = new Set(q.notes.map((n) => n.midi));
        expect(uniqueMidis.size).toBeGreaterThanOrEqual(2);

        let skipCount = 0;
        for (let idx = 0; idx < q.notes.length; idx++) {
          expect(allowedMidis.has(q.notes[idx]!.midi)).toBe(true);
          if (idx > 0) {
            const stepDiff = Math.abs(q.notes[idx]!.diatonicStep - q.notes[idx - 1]!.diatonicStep);
            expect(stepDiff).toBeLessThanOrEqual(2);
            if (stepDiff === 2) skipCount += 1;
          }
        }
        expect(skipCount).toBeLessThanOrEqual(1);
      }

      expect(lengths).toEqual(new Set([3, 4]));
      expect(generateMelodyQuestion({ length: 3 }, rng).notes).toHaveLength(3);
      expect(generateMelodyQuestion({ length: 4 }, rng).notes).toHaveLength(4);
    });

    it('validates melody echo note-by-note with directional hints and completion', () => {
      const rng = makeSeededRng(606);
      const q = generateMelodyQuestion({ length: 3 }, rng);

      // Wrong starting note gives start-note reminder without advancing
      const wrongStartMidi = q.startNote.midi === 60 ? 64 : 60;
      const r0Wrong = evaluateMelodyStep(q, 0, wrongStartMidi);
      expect(r0Wrong.correct).toBe(false);
      expect(r0Wrong.completed).toBe(false);
      expect(r0Wrong.nextIndex).toBe(0);
      expect(r0Wrong.hintZh).toContain(q.startNote.name);

      // Correct step 0
      const r0 = evaluateMelodyStep(q, 0, q.notes[0]!.midi);
      expect(r0.correct).toBe(true);
      expect(r0.completed).toBe(false);
      expect(r0.nextIndex).toBe(1);

      // Wrong step 1 gives high/low direction hint
      const target1 = q.notes[1]!.midi;
      const lowerMidi = target1 - 2;
      const r1Low = evaluateMelodyStep(q, 1, lowerMidi);
      expect(r1Low.correct).toBe(false);
      expect(r1Low.nextIndex).toBe(1);
      expect(r1Low.hintZh).toContain('偏低');

      const higherMidi = target1 + 2;
      const r1High = evaluateMelodyStep(q, 1, higherMidi);
      expect(r1High.correct).toBe(false);
      expect(r1High.hintZh).toContain('偏高');

      // Correct step 1 & step 2 completes the melody
      const r1 = evaluateMelodyStep(q, 1, q.notes[1]!.midi);
      expect(r1.correct).toBe(true);
      expect(r1.nextIndex).toBe(2);

      const r2 = evaluateMelodyStep(q, 2, q.notes[2]!.midi);
      expect(r2.correct).toBe(true);
      expect(r2.completed).toBe(true);
      expect(r2.nextIndex).toBe(3);

      const events = buildMelodyAudioEvents(q);
      expect(events).toHaveLength(3);
      expect(events[0]?.midis).toEqual([q.notes[0]!.midi]);
      expect(events[2]?.midis).toEqual([q.notes[2]!.midi]);
    });
  });
});
