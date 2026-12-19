export type Letter = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
export type Accidental = -1 | 0 | 1;
export type Clef = 'treble' | 'bass';
export type DisplayMode = 'both' | 'letter' | 'solfege';
export type HintLevel = 'beginner' | 'guided' | 'bare';

export interface Pitch {
  letter: Letter;
  accidental: Accidental;
  octave: number;
  midi: number;
  pitchClass: number;
  diatonicStep: number;
  solfege: string;
  name: string;
  label: string;
  solfegeLabel: string;
}

export const LETTERS: readonly Letter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

const LETTER_TO_SEMITONE: Record<Letter, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const LETTER_TO_INDEX: Record<Letter, number> = {
  C: 0,
  D: 1,
  E: 2,
  F: 3,
  G: 4,
  A: 5,
  B: 6,
};

export const LETTER_TO_SOLFEGE: Record<Letter, string> = {
  C: 'Do',
  D: 'Re',
  E: 'Mi',
  F: 'Fa',
  G: 'Sol',
  A: 'La',
  B: 'Si',
};

const BLACK_KEY_PCS = new Set([1, 3, 6, 8, 10]);

export function accidentalSymbol(acc: Accidental): string {
  if (acc === 1) return '#';
  if (acc === -1) return 'b';
  return '';
}

export function makePitch(letter: Letter, octave: number, accidental: Accidental = 0): Pitch {
  const baseSemitone = LETTER_TO_SEMITONE[letter];
  const midi = (octave + 1) * 12 + baseSemitone + accidental;
  const pitchClass = ((midi % 12) + 12) % 12;
  const diatonicStep = octave * 7 + LETTER_TO_INDEX[letter];
  const solfege = LETTER_TO_SOLFEGE[letter];
  const accStr = accidentalSymbol(accidental);
  const label = `${letter}${accStr}`;
  const name = `${label}${octave}`;
  const solfegeLabel = `${accStr}${solfege}`;
  return {
    letter,
    accidental,
    octave,
    midi,
    pitchClass,
    diatonicStep,
    solfege,
    name,
    label,
    solfegeLabel,
  };
}

const PITCH_RE = /^([A-G])([#b]?)(-?\d)$/;

export function parsePitch(spec: string): Pitch {
  const m = PITCH_RE.exec(spec.trim());
  if (!m) {
    throw new Error(`Invalid pitch spec: "${spec}"`);
  }
  const letter = m[1] as Letter;
  const accChar = m[2];
  const octave = Number(m[3]);
  const accidental: Accidental = accChar === '#' ? 1 : accChar === 'b' ? -1 : 0;
  return makePitch(letter, octave, accidental);
}

const SHARP_SPELLINGS: readonly [Letter, Accidental][] = [
  ['C', 0],
  ['C', 1],
  ['D', 0],
  ['D', 1],
  ['E', 0],
  ['F', 0],
  ['F', 1],
  ['G', 0],
  ['G', 1],
  ['A', 0],
  ['A', 1],
  ['B', 0],
];

const FLAT_SPELLINGS: readonly [Letter, Accidental][] = [
  ['C', 0],
  ['D', -1],
  ['D', 0],
  ['E', -1],
  ['E', 0],
  ['F', 0],
  ['G', -1],
  ['G', 0],
  ['A', -1],
  ['A', 0],
  ['B', -1],
  ['B', 0],
];

export function pitchFromMidi(midi: number, preferFlat = false): Pitch {
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const table = preferFlat ? FLAT_SPELLINGS : SHARP_SPELLINGS;
  const pair = table[pc] ?? ['C', 0];
  return makePitch(pair[0], octave, pair[1]);
}

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function isBlackKeyMidi(midi: number): boolean {
  return BLACK_KEY_PCS.has(((midi % 12) + 12) % 12);
}

export function formatPitchLabel(
  pitch: Pitch,
  mode: DisplayMode,
): { primary: string; secondary?: string } {
  if (mode === 'letter') return { primary: pitch.label };
  if (mode === 'solfege') return { primary: pitch.solfegeLabel };
  return { primary: pitch.label, secondary: pitch.solfegeLabel };
}

export function diatonicShift(pitch: Pitch, stepDelta: number): Pitch {
  const nextStep = pitch.diatonicStep + stepDelta;
  const octave = Math.floor(nextStep / 7);
  const idx = ((nextStep % 7) + 7) % 7;
  const letter = LETTERS[idx] ?? 'C';
  return makePitch(letter, octave, 0);
}

export function staffOffsetFromMiddleLine(pitch: Pitch, clef: Clef): number {
  const middleLineStep = clef === 'treble' ? makePitch('B', 4).diatonicStep : makePitch('D', 3).diatonicStep;
  return pitch.diatonicStep - middleLineStep;
}

const TREBLE_ANCHORS: readonly { pitch: Pitch; desc: string }[] = [
  { pitch: makePitch('C', 4), desc: '高音下加一线中央 C4' },
  { pitch: makePitch('G', 4), desc: '高音第二线锚点 G4' },
  { pitch: makePitch('C', 5), desc: '高音第三间高音 C5' },
];

const BASS_ANCHORS: readonly { pitch: Pitch; desc: string }[] = [
  { pitch: makePitch('C', 3), desc: '低音第二间 C3' },
  { pitch: makePitch('F', 3), desc: '低音第四线锚点 F3' },
  { pitch: makePitch('C', 4), desc: '低音上加一线中央 C4' },
];

export function explainFromAnchor(
  pitch: Pitch,
  clef: Clef,
  options?: { keySigName?: string },
): string {
  const natural = makePitch(pitch.letter, pitch.octave, 0);
  const anchors = clef === 'treble' ? TREBLE_ANCHORS : BASS_ANCHORS;
  let closest = anchors[0]!;
  let bestDist = Math.abs(natural.diatonicStep - closest.pitch.diatonicStep);
  for (const a of anchors) {
    const d = Math.abs(natural.diatonicStep - a.pitch.diatonicStep);
    if (d < bestDist) {
      bestDist = d;
      closest = a;
    }
  }
  const diff = natural.diatonicStep - closest.pitch.diatonicStep;
  let baseText: string;
  if (diff === 0) {
    baseText = `这是${closest.desc}（${natural.label} / ${natural.solfegeLabel}）。`;
  } else {
    const dir = diff > 0 ? '往上' : '往下';
    const steps = Math.abs(diff);
    baseText = `${closest.desc}${dir}数 ${steps} 步就是 ${natural.name}（${natural.solfegeLabel}）。`;
  }

  if (pitch.accidental !== 0) {
    const dir = pitch.accidental === 1 ? '往右移半音' : '往左移半音';
    const reason = options?.keySigName ? `受${options.keySigName}调号影响，` : '带有升降记号，';
    return `${baseText}${reason}从白键 ${natural.letter} ${dir}到 ${pitch.label}。`;
  }
  return baseText;
}

export function explainWhiteKeyLandmark(pitch: Pitch): string {
  const map: Record<Letter, string> = {
    C: '2 个黑键最左边紧挨的白键就是 C（Do）。',
    D: '夹在 2 个黑键正中间的白键是 D（Re）。',
    E: '2 个黑键最右边紧挨的白键是 E（Mi）。',
    F: '3 个黑键最左边紧挨的白键就是 F（Fa）。',
    G: '3 个黑键左数第一、二个黑键中间是 G（Sol）。',
    A: '3 个黑键左数第二、三个黑键中间是 A（La）。',
    B: '3 个黑键最右边紧挨的白键是 B（Si）。',
  };
  return map[pitch.letter];
}
