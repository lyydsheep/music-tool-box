import { describe, expect, it } from 'vitest';
import { THEORY_CARDS, THEORY_STAGE_GROUPS, getTheoryCardById } from './theoryCards';
import {
  BEGINNER_CHORDS,
  BEGINNER_SCALES,
  POP_PROGRESSIONS,
  getChordById,
  getChordPitches,
} from './chordsAndScales';
import { MUSIC_SYMBOLS, SYMBOL_CATEGORY_LABELS } from './symbols';

describe('Theory Cards catalog', () => {
  it('exports the exact 9 beginner-to-advanced theory card IDs in pedagogical order', () => {
    expect(THEORY_CARDS.map((c) => c.id)).toEqual([
      'keyboard-groups',
      'clefs-anchors',
      'names-solfege',
      'rhythm-values',
      'time-dynamics',
      'accidentals',
      'steps-intervals',
      'major-minor-mood',
      'triads-basics',
    ]);
    expect(THEORY_STAGE_GROUPS.map((g) => g.id)).toEqual(['sight', 'rhythm', 'ear']);
  });

  it('provides payoff, brief, micro-interaction prompts, bridges, and playable demos on every card', () => {
    const validStageGroups = new Set(['sight', 'rhythm', 'ear']);
    const validTiers = new Set(['starter', 'advanced']);
    const validBridgeTabs = new Set(['sight', 'rhythm', 'ear', 'theory']);

    for (const card of THEORY_CARDS) {
      expect(getTheoryCardById(card.id)).toBe(card);
      expect(card.title.length).toBeGreaterThan(2);
      expect(validStageGroups.has(card.stageGroup)).toBe(true);
      expect(validTiers.has(card.tier)).toBe(true);
      expect(card.payoff.length).toBeGreaterThan(3);
      expect(card.payoff.length).toBeLessThanOrEqual(14);
      expect(card.brief.length).toBeGreaterThanOrEqual(40);
      expect(card.brief.length).toBeLessThanOrEqual(60);
      expect(card.tryPrompt.length).toBeGreaterThan(5);
      expect(card.trySuccessText.length).toBeGreaterThan(4);
      expect(validBridgeTabs.has(card.bridge.tab)).toBe(true);
      expect(card.bridge.ctaLabel.length).toBeGreaterThan(2);
      expect(card.summary.length).toBeGreaterThan(20);
      expect(card.keyPoints.length).toBeGreaterThanOrEqual(2);
      expect(card.demoActions.length).toBeGreaterThanOrEqual(2);
      for (const action of card.demoActions) {
        expect(action.steps.length).toBeGreaterThan(0);
      }
    }
    expect(getTheoryCardById('non-existent')).toBeUndefined();
  });

  it('keeps beginner copy accurate and Lesson 9 pop progression inside C4-C5 keybed', () => {
    const l1 = getTheoryCardById('keyboard-groups')!;
    expect(l1.bridge.ctaLabel).toBe('趁热练找键 →');

    const l3 = getTheoryCardById('names-solfege')!;
    expect(l3.keyPoints.some((pt) => pt.includes('音名+唱名'))).toBe(true);
    expect(l3.keyPoints.some((pt) => pt.includes('双显'))).toBe(false);

    const l7 = getTheoryCardById('steps-intervals')!;
    expect(l7.keyPoints.some((pt) => pt.includes('小三度') && pt.includes('纯四度'))).toBe(true);

    const l9 = getTheoryCardById('triads-basics')!;
    expect(l9.tryPrompt).toContain('任一键');
    const pop4 = l9.demoActions.find((a) => a.id === 'triad-pop-4')!;
    for (const step of pop4.steps) {
      for (const midi of step.midis) {
        expect(midi).toBeGreaterThanOrEqual(60);
        expect(midi).toBeLessThanOrEqual(72);
      }
    }
  });
});

describe('Beginner Scales & Fingerings catalog', () => {
  it('contains all 5 beginner scales with 8 ascending pitches and valid fingerings', () => {
    expect(BEGINNER_SCALES.map((s) => s.id)).toEqual([
      'C-major',
      'G-major',
      'D-major',
      'F-major',
      'A-minor',
    ]);

    for (const scale of BEGINNER_SCALES) {
      expect(scale.pitches).toHaveLength(8);
      expect(scale.lhPitches).toHaveLength(8);
      expect(scale.rhFingerings).toHaveLength(8);
      expect(scale.lhFingerings).toHaveLength(8);
      expect(scale.rhTurnIndex).toBeGreaterThan(0);
      expect(scale.rhTurnIndex).toBeLessThan(8);
      expect(scale.lhTurnIndex).toBeGreaterThan(0);
      expect(scale.lhTurnIndex).toBeLessThan(8);
      expect(scale.rhTurnTip.length).toBeGreaterThan(6);
      expect(scale.lhTurnTip.length).toBeGreaterThan(6);

      for (let i = 1; i < 8; i++) {
        expect(scale.pitches[i]!.midi).toBeGreaterThan(scale.pitches[i - 1]!.midi);
        expect(scale.lhPitches[i]!.midi).toBeGreaterThan(scale.lhPitches[i - 1]!.midi);
      }
      // Octave check
      expect(scale.pitches[7]!.midi - scale.pitches[0]!.midi).toBe(12);
      expect(scale.lhPitches[7]!.midi - scale.lhPitches[0]!.midi).toBe(12);
    }
  });

  it('uses exact standard RH fingering for F major and C/G/D/A-minor', () => {
    const fMajor = BEGINNER_SCALES.find((s) => s.id === 'F-major')!;
    expect(fMajor.rhFingerings).toEqual(['1', '2', '3', '4', '1', '2', '3', '4']);
    expect(fMajor.rhTurnIndex).toBe(4);
    expect(fMajor.pitches[3]!.label).toBe('Bb');

    const cMajor = BEGINNER_SCALES.find((s) => s.id === 'C-major')!;
    expect(cMajor.rhFingerings).toEqual(['1', '2', '3', '1', '2', '3', '4', '5']);
    expect(cMajor.lhFingerings).toEqual(['5', '4', '3', '2', '1', '3', '2', '1']);
    expect(cMajor.rhTurnIndex).toBe(3);
    expect(cMajor.lhTurnIndex).toBe(5);
  });
});

describe('Beginner Chords & Pop Progressions catalog', () => {
  it('defines all 9 beginner triads with valid 0/1/2 inversions', () => {
    expect(BEGINNER_CHORDS.map((c) => c.id)).toEqual([
      'C',
      'Dm',
      'Em',
      'F',
      'G',
      'Am',
      'D',
      'A',
      'E',
    ]);

    for (const chord of BEGINNER_CHORDS) {
      expect(getChordById(chord.id)).toBe(chord);
      const inv0 = getChordPitches(chord, 0);
      const inv1 = getChordPitches(chord, 1);
      const inv2 = getChordPitches(chord, 2);

      expect(inv0).toHaveLength(3);
      expect(inv1).toHaveLength(3);
      expect(inv2).toHaveLength(3);

      const thirdStep = chord.quality === 'major' ? 4 : 3;
      expect(inv0[1]!.midi - inv0[0]!.midi).toBe(thirdStep);
      expect(inv0[2]!.midi - inv0[0]!.midi).toBe(7);

      // First inversion puts 3rd on bottom and root up an octave on top
      expect(inv1[0]!.midi).toBe(inv0[1]!.midi);
      expect(inv1[2]!.midi).toBe(inv0[0]!.midi + 12);

      // Second inversion puts 5th on bottom and 3rd up an octave on top
      expect(inv2[0]!.midi).toBe(inv0[2]!.midi);
      expect(inv2[2]!.midi).toBe(inv0[1]!.midi + 12);
    }
  });

  it('defines all 4 classic pop progressions referencing existing chords', () => {
    expect(POP_PROGRESSIONS).toHaveLength(4);
    expect(POP_PROGRESSIONS.map((p) => p.chordIds.join(' - '))).toEqual([
      'C - G - Am - F',
      'C - Am - F - G',
      'F - G - Em - Am',
      'Am - F - C - G',
    ]);

    for (const prog of POP_PROGRESSIONS) {
      expect(prog.chordIds).toHaveLength(4);
      for (const cid of prog.chordIds) {
        expect(getChordById(cid)).toBeDefined();
      }
    }
  });
});

describe('Music Symbols catalog', () => {
  it('groups all required dynamics, articulation, and repeat/pedal symbols with playable demos', () => {
    expect(Object.keys(SYMBOL_CATEGORY_LABELS)).toEqual(['dynamics', 'articulation', 'repeat-pedal']);

    const ids = MUSIC_SYMBOLS.map((s) => s.id);
    for (const requiredId of [
      'pp',
      'p',
      'mp',
      'mf',
      'f',
      'ff',
      'cresc',
      'legato',
      'tie',
      'staccato',
      'accent',
      'repeat',
      'pedal',
    ]) {
      expect(ids).toContain(requiredId);
    }

    for (const item of MUSIC_SYMBOLS) {
      expect(item.glyph.length).toBeGreaterThan(0);
      expect(item.plainExplanation.length).toBeGreaterThan(8);
      expect(item.demoEvents.length).toBeGreaterThan(0);
      for (const ev of item.demoEvents) {
        expect(ev.midis.length).toBeGreaterThan(0);
        expect(ev.durationSec).toBeGreaterThan(0);
        expect(ev.velocity).toBeGreaterThan(0);
        expect(ev.velocity).toBeLessThanOrEqual(1);
      }
    }

    // Verify dynamic loudness ordering from pp -> ff
    const orderedDynamics = ['pp', 'p', 'mp', 'mf', 'f', 'ff'].map(
      (id) => MUSIC_SYMBOLS.find((s) => s.id === id)!.demoEvents[0]!.velocity,
    );
    for (let i = 1; i < orderedDynamics.length; i++) {
      expect(orderedDynamics[i]!).toBeGreaterThan(orderedDynamics[i - 1]!);
    }
  });
});
