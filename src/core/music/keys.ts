import { Accidental, Letter, Pitch, makePitch, pitchFromMidi } from './pitch';

export type KeySignatureId =
  | 'C'
  | 'G'
  | 'D'
  | 'A'
  | 'E'
  | 'B'
  | 'F'
  | 'Bb'
  | 'Eb'
  | 'Ab'
  | 'Db'
  | 'Gb';

export type TriadQuality = 'major' | 'minor' | 'dim';

export interface DiatonicChordInfo {
  numeral: string;
  symbol: string;
  quality: TriadQuality;
  midis: number[];
}

export interface KeySignatureInfo {
  id: KeySignatureId;
  nameZh: string;
  relativeMinor: string;
  fifths: number;
  accidentals: ReadonlyArray<{ letter: Letter; accidental: Accidental }>;
  scaleMidis: number[];
  scaleLabels: string[];
  diatonicChords: DiatonicChordInfo[];
}

const SHARP_ORDER: readonly Letter[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER: readonly Letter[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
const MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11] as const;

export const CIRCLE_OF_FIFTHS_ORDER: readonly KeySignatureId[] = [
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'Gb',
  'Db',
  'Ab',
  'Eb',
  'Bb',
  'F',
];

const KEY_SPECS: ReadonlyArray<{
  id: KeySignatureId;
  rootMidi: number;
  fifths: number;
  relativeMinor: string;
}> = [
  { id: 'C', rootMidi: 60, fifths: 0, relativeMinor: 'Am' },
  { id: 'G', rootMidi: 67, fifths: 1, relativeMinor: 'Em' },
  { id: 'D', rootMidi: 62, fifths: 2, relativeMinor: 'Bm' },
  { id: 'A', rootMidi: 69, fifths: 3, relativeMinor: 'F#m' },
  { id: 'E', rootMidi: 64, fifths: 4, relativeMinor: 'C#m' },
  { id: 'B', rootMidi: 71, fifths: 5, relativeMinor: 'G#m' },
  { id: 'Gb', rootMidi: 66, fifths: -6, relativeMinor: 'Ebm' },
  { id: 'Db', rootMidi: 61, fifths: -5, relativeMinor: 'Bbm' },
  { id: 'Ab', rootMidi: 68, fifths: -4, relativeMinor: 'Fm' },
  { id: 'Eb', rootMidi: 63, fifths: -3, relativeMinor: 'Cm' },
  { id: 'Bb', rootMidi: 70, fifths: -2, relativeMinor: 'Gm' },
  { id: 'F', rootMidi: 65, fifths: -1, relativeMinor: 'Dm' },
];

function buildKeyInfo(spec: (typeof KEY_SPECS)[number]): KeySignatureInfo {
  const preferFlat = spec.fifths < 0;
  const accidentals: Array<{ letter: Letter; accidental: Accidental }> = [];
  if (spec.fifths > 0) {
    for (let i = 0; i < spec.fifths; i++) {
      accidentals.push({ letter: SHARP_ORDER[i]!, accidental: 1 });
    }
  } else if (spec.fifths < 0) {
    for (let i = 0; i < Math.abs(spec.fifths); i++) {
      accidentals.push({ letter: FLAT_ORDER[i]!, accidental: -1 });
    }
  }

  const baseRoot = spec.rootMidi > 66 ? spec.rootMidi - 12 : spec.rootMidi;
  const scaleMidis = MAJOR_INTERVALS.map((step) => baseRoot + step);
  const scaleLabels = scaleMidis.map((m) => pitchFromMidi(m, preferFlat).label);

  const chordTemplates: Array<{ degree: number; numeral: string; quality: TriadQuality }> = [
    { degree: 0, numeral: 'I', quality: 'major' },
    { degree: 3, numeral: 'IV', quality: 'major' },
    { degree: 4, numeral: 'V', quality: 'major' },
    { degree: 5, numeral: 'vi', quality: 'minor' },
  ];

  const diatonicChords: DiatonicChordInfo[] = chordTemplates.map(({ degree, numeral, quality }) => {
    const r = scaleMidis[degree]!;
    const rootLabel = scaleLabels[degree]!;
    const third = quality === 'major' ? 4 : 3;
    const fifth = quality === 'dim' ? 6 : 7;
    const suffix = quality === 'minor' ? 'm' : quality === 'dim' ? 'dim' : '';
    return {
      numeral,
      symbol: `${rootLabel}${suffix}`,
      quality,
      midis: [r, r + third, r + fifth],
    };
  });

  return {
    id: spec.id,
    nameZh: `${spec.id} 大调`,
    relativeMinor: spec.relativeMinor,
    fifths: spec.fifths,
    accidentals,
    scaleMidis,
    scaleLabels,
    diatonicChords,
  };
}

export const KEY_SIGNATURES: Record<KeySignatureId, KeySignatureInfo> = Object.fromEntries(
  KEY_SPECS.map((s) => [s.id, buildKeyInfo(s)]),
) as Record<KeySignatureId, KeySignatureInfo>;

export function accidentalInKey(letter: Letter, keyId: KeySignatureId): Accidental {
  const info = KEY_SIGNATURES[keyId];
  const found = info.accidentals.find((a) => a.letter === letter);
  return found ? found.accidental : 0;
}

export interface IntervalSpec {
  id: string;
  semitones: number;
  diatonicDiff: number;
  nameZh: string;
  shortZh: string;
  visualHintZh: string;
}

export const BEGINNER_INTERVALS: readonly IntervalSpec[] = [
  {
    id: 'M2',
    semitones: 2,
    diatonicDiff: 1,
    nameZh: '大二度',
    shortZh: '二度',
    visualHintZh: '线到紧挨的间（相邻键）',
  },
  {
    id: 'm3',
    semitones: 3,
    diatonicDiff: 2,
    nameZh: '小三度',
    shortZh: '三度',
    visualHintZh: '线到线或间到间（隔一个白键）',
  },
  {
    id: 'M3',
    semitones: 4,
    diatonicDiff: 2,
    nameZh: '大三度',
    shortZh: '三度',
    visualHintZh: '线到线或间到间（隔一个白键）',
  },
  {
    id: 'P4',
    semitones: 5,
    diatonicDiff: 3,
    nameZh: '纯四度',
    shortZh: '四度',
    visualHintZh: '跨 3 步（线到隔一格的间）',
  },
  {
    id: 'P5',
    semitones: 7,
    diatonicDiff: 4,
    nameZh: '纯五度',
    shortZh: '五度',
    visualHintZh: '自然五指跨度（大拇指到小指）',
  },
  {
    id: 'P8',
    semitones: 12,
    diatonicDiff: 7,
    nameZh: '纯八度',
    shortZh: '八度',
    visualHintZh: '同名高低音完整跨一个八度',
  },
];

export function buildTriadPitches(
  root: Pitch,
  quality: 'major' | 'minor',
  inversion: 0 | 1 | 2 = 0,
): Pitch[] {
  const preferFlat = root.accidental === -1 || root.letter === 'F';
  const thirdInterval = quality === 'major' ? 4 : 3;
  const rawMidis = [root.midi, root.midi + thirdInterval, root.midi + 7];
  if (inversion === 1) {
    rawMidis[0] = rawMidis[0]! + 12;
  } else if (inversion === 2) {
    rawMidis[0] = rawMidis[0]! + 12;
    rawMidis[1] = rawMidis[1]! + 12;
  }
  rawMidis.sort((a, b) => a - b);
  return rawMidis.map((m) => pitchFromMidi(m, preferFlat));
}

export function diatonicScalePitches(keyId: KeySignatureId, startOctave = 4): Pitch[] {
  const lettersOrder: Letter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  const rootLetter = keyId[0] as Letter;
  const startIdx = lettersOrder.indexOf(rootLetter);
  const out: Pitch[] = [];
  for (let i = 0; i < 8; i++) {
    const idx = (startIdx + i) % 7;
    const octave = startOctave + Math.floor((startIdx + i) / 7);
    const letter = lettersOrder[idx]!;
    out.push(makePitch(letter, octave, accidentalInKey(letter, keyId)));
  }
  return out;
}
