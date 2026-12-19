import { describe, expect, it } from 'vitest';
import {
  SIGHT_STAGES,
  SightQuestion,
  SightStageId,
  evaluateSightIntervalChoice,
  evaluateSightKeyPress,
  generateSightQuestion,
  getSightStage,
  mapMidiToVisibleKeyboard,
} from './sightReading';
import { makePitch } from '../../music/pitch';
import { BEGINNER_INTERVALS, accidentalInKey } from '../../music/keys';
import { layoutStaff } from '../../engraving/staffLayout';

function createSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('core/engine/generators/sightReading', () => {
  it('exposes the complete declarative stage catalog for L0-L7, INT, PHR, CHD', () => {
    const ids = SIGHT_STAGES.map((s) => s.id);
    expect(ids).toEqual(['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'INT', 'PHR', 'CHD']);

    const basicIds = SIGHT_STAGES.filter((s) => s.group === 'basic').map((s) => s.id);
    const advIds = SIGHT_STAGES.filter((s) => s.group === 'advanced').map((s) => s.id);
    expect(basicIds).toEqual(['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7']);
    expect(advIds).toEqual(['INT', 'PHR', 'CHD']);

    expect(getSightStage('L0').showBlackGroupGuides).toBe(true);
    expect(getSightStage('L0').staffMode).toBe('none');
    expect(getSightStage('L0').theoryCardId).toBe('keyboard-groups');
    expect(getSightStage('L1').theoryCardId).toBe('clefs-anchors');
    expect(getSightStage('L3').theoryCardId).toBe('names-solfege');
    expect(getSightStage('L6').supportsDualRowToggle).toBe(true);
    expect(getSightStage('L7').theoryCardId).toBe('accidentals');
  });

  it('generates and evaluates L0 keyboard warmup using white key landmarks', () => {
    const rng = createSeededRng(42);
    const seenLetters = new Set<string>();
    let prevKey: string | undefined;

    for (let i = 0; i < 40; i++) {
      const q = generateSightQuestion('L0', prevKey, rng);
      expect(q.staffMode).toBe('none');
      expect(q.pitches).toHaveLength(1);
      const target = q.pitches[0]!;
      expect(target.accidental).toBe(0);
      expect(target.midi).toBeGreaterThanOrEqual(60);
      expect(target.midi).toBeLessThanOrEqual(72);
      if (prevKey) expect(q.mistakeKey).not.toBe(prevKey);
      prevKey = q.mistakeKey;
      seenLetters.add(target.letter);
    }
    expect(seenLetters.size).toBe(7);

    // Pitch-class match: C5 (72) also satisfies C4 target
    const cQuestion: SightQuestion = {
      id: 'L0-test',
      stageId: 'L0',
      kind: 'keyboard-warmup',
      clef: 'treble',
      staffMode: 'none',
      pitches: [makePitch('C', 4)],
      targetMidis: [60],
      mistakeKey: 'L0-C',
      mistakeLabel: '白键 C（Do）',
      theoryCardId: 'keyboard-groups',
    };
    expect(evaluateSightKeyPress(cQuestion, 60).status).toBe('complete');
    expect(evaluateSightKeyPress(cQuestion, 72).status).toBe('complete');

    const wrong = evaluateSightKeyPress(cQuestion, 65);
    expect(wrong.status).toBe('wrong');
    expect(wrong.feedback?.message).toContain('2 个黑键');
    expect(wrong.feedback?.highlightMidis).toEqual([60, 72]);
    expect(wrong.feedback?.wrongMidi).toBe(65);
  });

  it('generates and evaluates L1 anchors and L2-L5 treble/bass ranges accurately', () => {
    const rng = createSeededRng(101);

    // L1: C4 on both treble & bass clefs, G4 treble, F3 bass
    const l1Set = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const q = generateSightQuestion('L1', undefined, rng);
      expect(q.staffMode).toBe('grand');
      const p = q.pitches[0]!;
      l1Set.add(`${q.clef}:${p.name}`);
    }
    expect(Array.from(l1Set).sort()).toEqual(['bass:C4', 'bass:F3', 'treble:C4', 'treble:G4']);

    // Bass-clef C4 evaluates accurately in both single-row and dual-row modes
    const bassC4: SightQuestion = {
      id: 'L1-test-bass-c4',
      stageId: 'L1',
      kind: 'single-note',
      clef: 'bass',
      staffMode: 'grand',
      pitches: [makePitch('C', 4)],
      targetMidis: [60],
      mistakeKey: 'L1-bass-C4',
      mistakeLabel: '低音中央 C4（Do）',
      theoryCardId: 'clefs-anchors',
    };
    expect(evaluateSightKeyPress(bassC4, 60, { dualRowGrandStaff: false }).status).toBe('complete');
    expect(evaluateSightKeyPress(bassC4, 60, { dualRowGrandStaff: true }).status).toBe('complete');
    const wrongBassC4 = evaluateSightKeyPress(bassC4, 53, { dualRowGrandStaff: true });
    expect(wrongBassC4.status).toBe('wrong');
    expect(wrongBassC4.feedback?.message).toContain('低音上加一线中央 C4');

    // L2: treble C4-G4
    const l2Midis = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const q = generateSightQuestion('L2', undefined, rng);
      expect(q.clef).toBe('treble');
      const midi = q.pitches[0]!.midi;
      expect([60, 62, 64, 65, 67]).toContain(midi);
      l2Midis.add(midi);
      expect(evaluateSightKeyPress(q, midi).status).toBe('complete');
      expect(evaluateSightKeyPress(q, midi + 1).status).toBe('wrong');
    }
    expect(l2Midis.size).toBe(5);

    // L3: treble C4-C5
    for (let i = 0; i < 40; i++) {
      const q = generateSightQuestion('L3', undefined, rng);
      expect(q.clef).toBe('treble');
      expect(q.pitches[0]!.midi).toBeGreaterThanOrEqual(60);
      expect(q.pitches[0]!.midi).toBeLessThanOrEqual(72);
    }

    // L4: bass F3-C4
    const l4Midis = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const q = generateSightQuestion('L4', undefined, rng);
      expect(q.clef).toBe('bass');
      const midi = q.pitches[0]!.midi;
      expect([53, 55, 57, 59, 60]).toContain(midi);
      l4Midis.add(midi);
      expect(evaluateSightKeyPress(q, midi).status).toBe('complete');
      expect(evaluateSightKeyPress(q, 48).status).toBe('wrong');
    }
    expect(l4Midis.size).toBe(5);

    // L5: bass C3-C4
    for (let i = 0; i < 40; i++) {
      const q = generateSightQuestion('L5', undefined, rng);
      expect(q.clef).toBe('bass');
      expect(q.pitches[0]!.midi).toBeGreaterThanOrEqual(48);
      expect(q.pitches[0]!.midi).toBeLessThanOrEqual(60);
    }
  });

  it('supports pitchClass matching (single-row) vs exact-octave matching (dual-row) in L6', () => {
    const rng = createSeededRng(77);
    const seenClefs = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const q = generateSightQuestion('L6', undefined, rng);
      expect(q.staffMode).toBe('grand');
      seenClefs.add(q.clef);
    }
    expect(seenClefs.has('treble')).toBe(true);
    expect(seenClefs.has('bass')).toBe(true);

    const bassF3: SightQuestion = {
      id: 'L6-test-f3',
      stageId: 'L6',
      kind: 'single-note',
      clef: 'bass',
      staffMode: 'grand',
      pitches: [makePitch('F', 3)],
      targetMidis: [53],
      mistakeKey: 'L6-bass-F3',
      mistakeLabel: '低音 F3（Fa）',
      theoryCardId: 'clefs-anchors',
    };

    // Default single-row (dualRowGrandStaff = false): pressing F4 (65) matches bass F3 (53) by pitchClass
    expect(evaluateSightKeyPress(bassF3, 65, { dualRowGrandStaff: false }).status).toBe('complete');
    // Wrong key on single-row maps highlight into visible C4-C5 octave (F4 = 65)
    const wrongSingle = evaluateSightKeyPress(bassF3, 60, { dualRowGrandStaff: false });
    expect(wrongSingle.status).toBe('wrong');
    expect(wrongSingle.feedback?.highlightMidis).toEqual([65]);

    // Dual-row (dualRowGrandStaff = true): pressing F4 (65) fails with octave hint; F3 (53) passes
    const wrongOctave = evaluateSightKeyPress(bassF3, 65, { dualRowGrandStaff: true });
    expect(wrongOctave.status).toBe('wrong');
    expect(wrongOctave.feedback?.message).toContain('八度不对');
    expect(wrongOctave.feedback?.highlightMidis).toEqual([53]);

    expect(evaluateSightKeyPress(bassF3, 53, { dualRowGrandStaff: true }).status).toBe('complete');
    expect(mapMidiToVisibleKeyboard(53, 60, 8, false)).toBe(65);
    expect(mapMidiToVisibleKeyboard(53, 60, 8, true)).toBe(53);
  });

  it('enforces key-signature accidentals and natural cancellations in L7', () => {
    const rng = createSeededRng(2025);
    const seenKeys = new Set<string>();
    const seenClefs = new Set<string>();
    const seenNaturalCancelKeys = new Set<string>();

    for (let i = 0; i < 200; i++) {
      const q = generateSightQuestion('L7', undefined, rng);
      seenClefs.add(q.clef);
      if (q.keySignature) seenKeys.add(q.keySignature);
      const target = q.pitches[0]!;
      // No contextless standalone natural in C major
      expect(q.forceAccidental).not.toBe('natural');
      if (target.accidental === 0) {
        expect(q.keySignature).toBeDefined();
        expect(q.keySignature).not.toBe('C');
        expect(accidentalInKey(target.letter, q.keySignature!)).not.toBe(0);
        seenNaturalCancelKeys.add(q.mistakeKey);
      }
      // Ensure every L7 note lies inside its clef's 1-octave keyboard
      if (q.clef === 'treble') {
        expect(target.midi).toBeGreaterThanOrEqual(60);
        expect(target.midi).toBeLessThanOrEqual(72);
      } else {
        expect(target.midi).toBeGreaterThanOrEqual(48);
        expect(target.midi).toBeLessThanOrEqual(60);
      }
    }
    expect(seenClefs.has('treble')).toBe(true);
    expect(seenClefs.has('bass')).toBe(true);
    for (const ks of ['C', 'G', 'F', 'D', 'Bb']) {
      expect(seenKeys.has(ks)).toBe(true);
    }
    expect(seenNaturalCancelKeys.has('L7-G-treble-F4nat')).toBe(true);
    expect(seenNaturalCancelKeys.has('L7-G-bass-F3nat')).toBe(true);
    expect(seenNaturalCancelKeys.has('L7-F-treble-B4nat')).toBe(true);
    expect(seenNaturalCancelKeys.has('L7-F-bass-B3nat')).toBe(true);

    // Key signature G major: F#4 has NO inline sharp, yet pressing white key F4 (65) MUST fail
    const gMajorFSharp: SightQuestion = {
      id: 'L7-G-F#4',
      stageId: 'L7',
      kind: 'single-note',
      clef: 'treble',
      staffMode: 'treble',
      keySignature: 'G',
      pitches: [makePitch('F', 4, 1)],
      targetMidis: [66],
      mistakeKey: 'L7-G-treble-F#4',
      mistakeLabel: 'G大调 F#4',
      theoryCardId: 'accidentals',
    };
    const sceneG = layoutStaff({
      mode: 'treble',
      keySignature: 'G',
      notes: [{ pitches: gMajorFSharp.pitches, clef: 'treble' }],
    });
    const sharpGlyphs = sceneG.ops.filter((op) => op.kind === 'glyph' && op.glyph === 'sharp');
    expect(sharpGlyphs).toHaveLength(1); // Only the key signature sharp, no redundant inline sharp

    const failWhiteF = evaluateSightKeyPress(gMajorFSharp, 65);
    expect(failWhiteF.status).toBe('wrong');
    expect(failWhiteF.feedback?.message).toContain('G 大调');
    expect(failWhiteF.feedback?.highlightMidis).toEqual([66]);
    expect(evaluateSightKeyPress(gMajorFSharp, 66).status).toBe('complete');

    // Key signature F major: Bb4 enforced (midi 70 required, B4 71 rejected)
    const fMajorBFlat: SightQuestion = {
      id: 'L7-F-Bb4',
      stageId: 'L7',
      kind: 'single-note',
      clef: 'treble',
      staffMode: 'treble',
      keySignature: 'F',
      pitches: [makePitch('B', 4, -1)],
      targetMidis: [70],
      mistakeKey: 'L7-F-treble-Bb4',
      mistakeLabel: 'F大调 Bb4',
      theoryCardId: 'accidentals',
    };
    expect(evaluateSightKeyPress(fMajorBFlat, 71).status).toBe('wrong');
    expect(evaluateSightKeyPress(fMajorBFlat, 70).status).toBe('complete');

    // Natural cancellation in G major: F4 natural requires 65 and rejects F#4 (66)
    const gMajorFNat: SightQuestion = {
      id: 'L7-G-F4nat',
      stageId: 'L7',
      kind: 'single-note',
      clef: 'treble',
      staffMode: 'treble',
      keySignature: 'G',
      pitches: [makePitch('F', 4, 0)],
      targetMidis: [65],
      mistakeKey: 'L7-G-treble-F4nat',
      mistakeLabel: 'G大调还原 F4（♮）',
      theoryCardId: 'accidentals',
    };
    const sceneNat = layoutStaff({
      mode: 'treble',
      keySignature: 'G',
      notes: [{ pitches: gMajorFNat.pitches, clef: 'treble' }],
    });
    expect(sceneNat.ops.some((op) => op.kind === 'glyph' && op.glyph === 'natural')).toBe(true);
    const wrongSharpOnNat = evaluateSightKeyPress(gMajorFNat, 66);
    expect(wrongSharpOnNat.status).toBe('wrong');
    expect(wrongSharpOnNat.feedback?.message).toContain('还原记号');
    expect(evaluateSightKeyPress(gMajorFNat, 65).status).toBe('complete');

    // Natural cancellation in F major bass clef: B3 natural requires 59 and rejects Bb3 (58)
    const fMajorBassBNat: SightQuestion = {
      id: 'L7-F-B3nat',
      stageId: 'L7',
      kind: 'single-note',
      clef: 'bass',
      staffMode: 'bass',
      keySignature: 'F',
      pitches: [makePitch('B', 3, 0)],
      targetMidis: [59],
      mistakeKey: 'L7-F-bass-B3nat',
      mistakeLabel: 'F大调低音还原 B3（♮）',
      theoryCardId: 'accidentals',
    };
    const sceneBassNat = layoutStaff({
      mode: 'bass',
      keySignature: 'F',
      notes: [{ pitches: fMajorBassBNat.pitches, clef: 'bass' }],
    });
    expect(sceneBassNat.ops.some((op) => op.kind === 'glyph' && op.glyph === 'natural')).toBe(true);
    const wrongFlatOnNat = evaluateSightKeyPress(fMajorBassBNat, 58);
    expect(wrongFlatOnNat.status).toBe('wrong');
    expect(wrongFlatOnNat.feedback?.message).toContain('还原记号');
    expect(evaluateSightKeyPress(fMajorBassBNat, 59).status).toBe('complete');
  });

  it('generates all 6 intervals in INT and evaluates both keyboard tap and interval choice', () => {
    const rng = createSeededRng(303);
    const seenIds = new Set<string>();

    for (let i = 0; i < 80; i++) {
      const q = generateSightQuestion('INT', undefined, rng);
      expect(q.pitches).toHaveLength(2);
      expect(q.interval).toBeDefined();
      const [anchor, target] = q.pitches;
      expect(target!.midi - anchor!.midi).toBe(q.interval!.semitones);
      expect(anchor!.midi).toBeGreaterThanOrEqual(60);
      expect(target!.midi).toBeLessThanOrEqual(72);
      seenIds.add(q.interval!.id);

      // Keyboard evaluation: tapping anchor plays reference without penalty
      expect(evaluateSightKeyPress(q, target!.midi).status).toBe('complete');
      const anchorTap = evaluateSightKeyPress(q, anchor!.midi);
      expect(anchorTap.status).toBe('reference');
      expect(anchorTap.correct).toBe(false);
      expect(anchorTap.feedback).toBeUndefined();

      // Any other non-target, non-anchor key triggers wrong feedback
      const wrongMidi = anchor!.midi + 1;
      const wrongKey = evaluateSightKeyPress(q, wrongMidi);
      expect(wrongKey.status).toBe('wrong');
      expect(wrongKey.feedback?.highlightMidis).toEqual([target!.midi]);

      // Interval-name choice evaluation
      expect(evaluateSightIntervalChoice(q, q.interval!.id).correct).toBe(true);
      const otherId = q.interval!.id === 'P5' ? 'M3' : 'P5';
      const wrongChoice = evaluateSightIntervalChoice(q, otherId);
      expect(wrongChoice.correct).toBe(false);
      expect(wrongChoice.feedback?.message).toContain(q.interval!.nameZh);
    }

    for (const spec of BEGINNER_INTERVALS) {
      expect(seenIds.has(spec.id)).toBe(true);
    }
  });

  it('generates 4-6 note stepwise phrases in PHR and advances cursor in wait mode', () => {
    const rng = createSeededRng(505);
    const lengths = new Set<number>();

    for (let i = 0; i < 30; i++) {
      const q = generateSightQuestion('PHR', undefined, rng);
      expect(q.pitches.length).toBeGreaterThanOrEqual(4);
      expect(q.pitches.length).toBeLessThanOrEqual(6);
      lengths.add(q.pitches.length);
      for (let j = 1; j < q.pitches.length; j++) {
        const diff = Math.abs(q.pitches[j]!.diatonicStep - q.pitches[j - 1]!.diatonicStep);
        expect(diff).toBeGreaterThanOrEqual(1);
        expect(diff).toBeLessThanOrEqual(2);
      }
    }
    expect(lengths.has(4)).toBe(true);
    expect(lengths.has(6)).toBe(true);

    // Step-by-step evaluation
    const phrase = generateSightQuestion('PHR', undefined, createSeededRng(9));
    let cursor = 0;
    for (let idx = 0; idx < phrase.pitches.length; idx++) {
      const expectedMidi = phrase.pitches[idx]!.midi;
      // Wrong key does not advance cursor
      const wrong = evaluateSightKeyPress(phrase, expectedMidi === 60 ? 62 : 60, {
        progressIndex: cursor,
      });
      expect(wrong.status).toBe('wrong');
      expect(wrong.nextProgressIndex).toBe(cursor);
      expect(wrong.feedback?.highlightMidis).toEqual([expectedMidi]);

      // Correct key advances cursor
      const res = evaluateSightKeyPress(phrase, expectedMidi, { progressIndex: cursor });
      const isLast = idx === phrase.pitches.length - 1;
      expect(res.status).toBe(isLast ? 'complete' : 'progress');
      expect(res.nextProgressIndex).toBe(cursor + 1);
      cursor = res.nextProgressIndex;
    }
  });

  it('generates C/F/G/Am/Dm/Em triads in CHD and supports multi-touch or sequential 3-key collection', () => {
    const rng = createSeededRng(808);
    const seenSymbols = new Set<string>();

    for (let i = 0; i < 60; i++) {
      const q = generateSightQuestion('CHD', undefined, rng);
      expect(q.pitches).toHaveLength(3);
      expect(q.targetMidis).toHaveLength(3);
      expect(q.chordSymbol).toBeDefined();
      seenSymbols.add(q.chordSymbol!);
      // All triad notes fit on the 10-white-key C4-E5 keyboard (60..76)
      for (const m of q.targetMidis) {
        expect(m).toBeGreaterThanOrEqual(60);
        expect(m).toBeLessThanOrEqual(76);
      }
    }
    expect(Array.from(seenSymbols).sort()).toEqual(['Am', 'C', 'Dm', 'Em', 'F', 'G']);

    const q = generateSightQuestion('CHD', undefined, createSeededRng(12));
    const [m0, m1, m2] = q.targetMidis as [number, number, number];

    // Tap out of order: m2 -> m0 -> repeat m0 (harmless) -> wrong key -> m1 (complete!)
    const step1 = evaluateSightKeyPress(q, m2, { collectedMidis: [] });
    expect(step1.status).toBe('progress');
    expect(step1.collectedMidis).toEqual([m2]);

    const step2 = evaluateSightKeyPress(q, m0, { collectedMidis: step1.collectedMidis });
    expect(step2.status).toBe('progress');
    expect(step2.collectedMidis).toEqual([m2, m0]);

    const repeat = evaluateSightKeyPress(q, m0, { collectedMidis: step2.collectedMidis });
    expect(repeat.status).toBe('progress');
    expect(repeat.collectedMidis).toEqual([m2, m0]);

    const wrongMidi = 61; // C#4 is not in any white-key beginner triad
    const wrong = evaluateSightKeyPress(q, wrongMidi, { collectedMidis: step2.collectedMidis });
    expect(wrong.status).toBe('wrong');
    expect(wrong.collectedMidis).toEqual([m2, m0]);
    expect(wrong.feedback?.highlightMidis).toEqual([m1]); // Highlights only remaining key!
    expect(wrong.feedback?.message).toContain(q.chordSymbol!);

    const step3 = evaluateSightKeyPress(q, m1, { collectedMidis: step2.collectedMidis });
    expect(step3.status).toBe('complete');
    expect(step3.collectedMidis).toEqual([m2, m0, m1]);
  });

  it('avoids immediate repeats when prevMistakeKey is provided across all stages', () => {
    const stages: SightStageId[] = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'INT', 'PHR', 'CHD'];
    const rng = createSeededRng(999);
    for (const id of stages) {
      const q1 = generateSightQuestion(id, undefined, rng);
      const q2 = generateSightQuestion(id, q1.mistakeKey, rng);
      expect(q2.mistakeKey).not.toBe(q1.mistakeKey);
    }
  });
});
