import { describe, expect, it } from 'vitest';
import {
  explainFromAnchor,
  explainWhiteKeyLandmark,
  formatPitchLabel,
  makePitch,
  midiToFreq,
  parsePitch,
  staffOffsetFromMiddleLine,
} from './music/pitch';
import { BEGINNER_INTERVALS, KEY_SIGNATURES, accidentalInKey, buildTriadPitches } from './music/keys';
import { layoutStaff } from './engraving/staffLayout';
import { buildKeyboardLayout, hitTestKey } from './engraving/keyboardLayout';
import { createSession, reduceSession } from './engine/session';

describe('core/music/pitch', () => {
  it('distinguishes enharmonic spellings with identical MIDI', () => {
    const fSharp = parsePitch('F#4');
    const gFlat = parsePitch('Gb4');
    expect(fSharp.midi).toBe(66);
    expect(gFlat.midi).toBe(66);
    expect(fSharp.diatonicStep).not.toBe(gFlat.diatonicStep);
    expect(staffOffsetFromMiddleLine(fSharp, 'treble')).toBe(-3);
    expect(staffOffsetFromMiddleLine(gFlat, 'treble')).toBe(-2);
  });

  it('computes A4 frequency, accurate A landmark, and anchor explanations', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 5);
    expect(formatPitchLabel(makePitch('C', 4), 'both')).toEqual({ primary: 'C', secondary: 'Do' });
    expect(explainWhiteKeyLandmark(makePitch('A', 4))).toContain('左数第二、三个黑键中间');
    expect(explainFromAnchor(makePitch('A', 4), 'treble')).toContain('G4');
    expect(explainFromAnchor(makePitch('F', 4, 1), 'treble', { keySigName: 'G 大调' })).toContain('半音');
  });
});

describe('core/music/keys', () => {
  it('models 12 key signatures with accurate diatonic spelling (Gb major has Cb)', () => {
    expect(Object.keys(KEY_SIGNATURES)).toHaveLength(12);
    expect(accidentalInKey('F', 'G')).toBe(1);
    expect(accidentalInKey('B', 'F')).toBe(-1);
    expect(KEY_SIGNATURES.Gb.scaleLabels).toContain('Cb');
    expect(KEY_SIGNATURES.Gb.diatonicChords.find((c) => c.numeral === 'IV')?.symbol).toBe('Cb');
  });

  it('spells minor triads diatonically (C minor = C, Eb, G; G minor = G, Bb, D)', () => {
    const cMinor = buildTriadPitches(makePitch('C', 4), 'minor', 0);
    expect(cMinor.map((p) => p.label)).toEqual(['C', 'Eb', 'G']);
    const gMinor = buildTriadPitches(makePitch('G', 4), 'minor', 0);
    expect(gMinor.map((p) => p.label)).toEqual(['G', 'Bb', 'D']);
    const cMajorFirstInv = buildTriadPitches(makePitch('C', 4), 'major', 1);
    expect(cMajorFirstInv.map((p) => p.midi)).toEqual([64, 67, 72]);
  });

  it('gives distinct visual hints for m3 and M3', () => {
    const m3 = BEGINNER_INTERVALS.find((i) => i.id === 'm3')!;
    const M3 = BEGINNER_INTERVALS.find((i) => i.id === 'M3')!;
    expect(m3.visualHintZh).not.toBe(M3.visualHintZh);
  });
});

describe('core/engraving/staffLayout & keyboardLayout', () => {
  it('generates beat-proportional rhythm noteXs matching playhead beat coordinates', () => {
    const lh = layoutStaff({
      mode: 'rhythm',
      totalBeats: 4,
      notes: [
        { pitches: [], duration: 'quarter', beatOffset: 0 },
        { pitches: [], duration: 'quarter', beatOffset: 1 },
        { pitches: [], duration: 'quarter', beatOffset: 2 },
        { pitches: [], duration: 'quarter', beatOffset: 3 },
      ],
    });
    const rh = layoutStaff({
      mode: 'rhythm',
      totalBeats: 4,
      notes: [
        { pitches: [], duration: 'half', beatOffset: 0 },
        { pitches: [], duration: 'half', beatOffset: 2 },
      ],
    });
    expect(rh.noteXs[1]).toBeCloseTo(lh.noteXs[2]!, 5);
  });

  it('hits black keys above white keys and respects preferFlat labels', () => {
    const single = buildKeyboardLayout({ startMidi: 60, whiteKeyCount: 8, preferFlat: true });
    const bb = single.keys.find((k) => k.midi === 70)!;
    expect(bb.pitch.label).toBe('Bb');
    const hit = hitTestKey(single.keys, bb.x + bb.width / 2, bb.y + bb.height / 2);
    expect(hit?.midi).toBe(70);
  });
});

describe('core/engine/session', () => {
  it('enforces wrong-retry lock and clears old mistakes when mistake review passes cleanly', () => {
    const q1 = { id: 'q1', mistakeKey: 'G4', mistakeLabel: 'G4' };
    const q2 = { id: 'q2', mistakeKey: 'A4', mistakeLabel: 'A4' };
    let state = createSession({
      exerciseId: 'L2',
      mode: '10-quiz',
      firstQuestion: q1,
      showIntro: true,
      nowMs: 1000,
      totalQuestions: 2,
    });
    state = reduceSession(state, { type: 'DISMISS_INTRO', nowMs: 1200 });
    state = reduceSession(state, {
      type: 'ANSWER_WRONG',
      feedback: { message: 'hint', highlightMidis: [67] },
    });
    expect(state.phase).toBe('wrong-retry');
    state = reduceSession(state, { type: 'RETRY_RESOLVED', nowMs: 2500, nextQuestion: q2 });
    state = reduceSession(state, { type: 'ANSWER_CORRECT', nowMs: 3200, nextQuestion: q2 });
    expect(state.phase).toBe('round-summary');
    expect(state.retryQueue).toHaveLength(1);

    state = reduceSession(state, { type: 'START_MISTAKE_REVIEW', nowMs: 4000 });
    expect(state.reviewQuestions).toHaveLength(1);
    expect(state.mistakes).toHaveLength(0);
    expect(state.retryQueue).toHaveLength(0);

    state = reduceSession(state, { type: 'ANSWER_CORRECT', nowMs: 4800, nextQuestion: q1 });
    expect(state.phase).toBe('round-summary');
    expect(state.mistakes).toHaveLength(0);
    expect(state.retryQueue).toHaveLength(0);
  });
});
