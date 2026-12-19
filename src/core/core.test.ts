import { describe, expect, it } from 'vitest';
import {
  explainFromAnchor,
  formatPitchLabel,
  makePitch,
  midiToFreq,
  parsePitch,
  staffOffsetFromMiddleLine,
} from './music/pitch';
import { KEY_SIGNATURES, accidentalInKey, buildTriadPitches } from './music/keys';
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

  it('computes A4 frequency and anchor explanations accurately', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 5);
    expect(formatPitchLabel(makePitch('C', 4), 'both')).toEqual({ primary: 'C', secondary: 'Do' });
    expect(explainFromAnchor(makePitch('A', 4), 'treble')).toContain('G4');
    expect(explainFromAnchor(makePitch('F', 4, 1), 'treble', { keySigName: 'G 大调' })).toContain('半音');
  });
});

describe('core/music/keys', () => {
  it('models 12 key signatures and triad inversions', () => {
    expect(Object.keys(KEY_SIGNATURES)).toHaveLength(12);
    expect(accidentalInKey('F', 'G')).toBe(1);
    expect(accidentalInKey('B', 'F')).toBe(-1);
    const cMajorFirstInv = buildTriadPitches(makePitch('C', 4), 'major', 1);
    expect(cMajorFirstInv.map((p) => p.midi)).toEqual([64, 67, 72]);
  });
});

describe('core/engraving/staffLayout & keyboardLayout', () => {
  it('generates ledger lines for middle C4 in treble and bass clefs', () => {
    const scene = layoutStaff({
      mode: 'grand',
      notes: [{ pitches: [makePitch('C', 4)], clef: 'treble' }],
      showAnchorGuides: true,
    });
    expect(scene.ops.length).toBeGreaterThan(15);
    expect(scene.noteXs).toHaveLength(1);
  });

  it('hits black keys above white keys in single and dual-row layouts', () => {
    const single = buildKeyboardLayout({ startMidi: 60, whiteKeyCount: 8, mode: 'single-octave' });
    const cSharp = single.keys.find((k) => k.midi === 61)!;
    const hit = hitTestKey(single.keys, cSharp.x + cSharp.width / 2, cSharp.y + cSharp.height / 2);
    expect(hit?.midi).toBe(61);

    const dual = buildKeyboardLayout({ mode: 'dual-row' });
    expect(dual.rows).toBe(2);
    expect(dual.keys.some((k) => k.midi === 48 && k.row === 1)).toBe(true);
    expect(dual.keys.some((k) => k.midi === 72 && k.row === 0)).toBe(true);
  });
});

describe('core/engine/session', () => {
  it('enforces wrong-retry lock before advancing and collects mistake review queue', () => {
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
    expect(state.phase).toBe('intro-card');

    state = reduceSession(state, { type: 'DISMISS_INTRO', nowMs: 1200 });
    expect(state.phase).toBe('active');

    state = reduceSession(state, {
      type: 'ANSWER_WRONG',
      feedback: { message: 'hint', highlightMidis: [67] },
    });
    expect(state.phase).toBe('wrong-retry');
    expect(state.mistakes).toHaveLength(1);
    expect(state.retryQueue).toHaveLength(1);

    state = reduceSession(state, { type: 'RETRY_RESOLVED', nowMs: 2500, nextQuestion: q2 });
    expect(state.phase).toBe('active');
    expect(state.currentQuestion.id).toBe('q2');

    state = reduceSession(state, { type: 'ANSWER_CORRECT', nowMs: 3200, nextQuestion: q2 });
    expect(state.phase).toBe('round-summary');
    expect(state.correctCount).toBe(1);

    state = reduceSession(state, { type: 'START_MISTAKE_REVIEW', nowMs: 4000 });
    expect(state.phase).toBe('active');
    expect(state.isMistakePractice).toBe(true);
    expect(state.totalQuestions).toBe(1);
    expect(state.currentQuestion.id).toBe('q1');
  });
});
