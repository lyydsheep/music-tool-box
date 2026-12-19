import { KeySignatureId, buildTriadPitches, diatonicScalePitches } from '../music/keys';
import { Pitch, makePitch } from '../music/pitch';

export interface BeginnerScaleSpec {
  id: string;
  nameZh: string;
  keySignature: KeySignatureId;
  pitches: readonly Pitch[];
  lhPitches: readonly Pitch[];
  rhFingerings: readonly string[];
  lhFingerings: readonly string[];
  rhTurnIndex: number;
  lhTurnIndex: number;
  rhTurnTip: string;
  lhTurnTip: string;
  summaryZh: string;
}

export const BEGINNER_SCALES: readonly BeginnerScaleSpec[] = [
  {
    id: 'C-major',
    nameZh: 'C 大调',
    keySignature: 'C',
    pitches: diatonicScalePitches('C', 4),
    lhPitches: diatonicScalePitches('C', 3),
    rhFingerings: ['1', '2', '3', '1', '2', '3', '4', '5'],
    lhFingerings: ['5', '4', '3', '2', '1', '3', '2', '1'],
    rhTurnIndex: 3,
    lhTurnIndex: 5,
    rhTurnTip: '穿指点（第 4 音 F）：3 指弹完 E 后，大拇指 1 指悄悄从手掌下方穿过来弹 F。',
    lhTurnTip: '跨指点（第 6 音 A）：1 指弹完 G 后，3 指从大拇指上方顺势跨过去弹 A。',
    summaryZh: '全白键、无升降号，是所有大调音阶指法的模板。',
  },
  {
    id: 'G-major',
    nameZh: 'G 大调',
    keySignature: 'G',
    pitches: diatonicScalePitches('G', 4),
    lhPitches: diatonicScalePitches('G', 2),
    rhFingerings: ['1', '2', '3', '1', '2', '3', '4', '5'],
    lhFingerings: ['5', '4', '3', '2', '1', '3', '2', '1'],
    rhTurnIndex: 3,
    lhTurnIndex: 5,
    rhTurnTip: '穿指点（第 4 音 C）：3 指弹完 B 后，1 指从掌下穿到 C；第 7 音记住用 4 指弹黑键 F#。',
    lhTurnTip: '跨指点（第 6 音 E）：1 指弹完 D 后，3 指跨到 E，接着 2 指顺势落到黑键 F#。',
    summaryZh: '1 个升号（F#），指法顺序与 C 大调完全一致。',
  },
  {
    id: 'D-major',
    nameZh: 'D 大调',
    keySignature: 'D',
    pitches: diatonicScalePitches('D', 4),
    lhPitches: diatonicScalePitches('D', 3),
    rhFingerings: ['1', '2', '3', '1', '2', '3', '4', '5'],
    lhFingerings: ['5', '4', '3', '2', '1', '3', '2', '1'],
    rhTurnIndex: 3,
    lhTurnIndex: 5,
    rhTurnTip: '穿指点（第 4 音 G）：3 指在黑键 F# 上有天然空间，1 指从下面穿到白键 G 特别顺手。',
    lhTurnTip: '跨指点（第 6 音 B）：1 指弹完 A 后，3 指跨到 B，再用 2 指弹黑键 C#。',
    summaryZh: '2 个升号（F#、C#），黑键天然避开大拇指，手感非常舒适。',
  },
  {
    id: 'F-major',
    nameZh: 'F 大调',
    keySignature: 'F',
    pitches: diatonicScalePitches('F', 4),
    lhPitches: diatonicScalePitches('F', 2),
    rhFingerings: ['1', '2', '3', '4', '1', '2', '3', '4'],
    lhFingerings: ['5', '4', '3', '2', '1', '3', '2', '1'],
    rhTurnIndex: 4,
    lhTurnIndex: 5,
    rhTurnTip: '特别穿指点（第 5 音 C）：为了避免大拇指弹黑键 Bb，右手先用 4 指弹 Bb，再让 1 指穿到 C，最后 4 指收尾！',
    lhTurnTip: '跨指点（第 6 音 D）：左手 2 指自然落在黑键 Bb，1 指弹 C 后由 3 指跨到 D。',
    summaryZh: '1 个降号（Bb），右手唯一需要「1-2-3-4-1-2-3-4」的常用大调。',
  },
  {
    id: 'A-minor',
    nameZh: 'A 自然小调',
    keySignature: 'C',
    pitches: [
      makePitch('A', 4),
      makePitch('B', 4),
      makePitch('C', 5),
      makePitch('D', 5),
      makePitch('E', 5),
      makePitch('F', 5),
      makePitch('G', 5),
      makePitch('A', 5),
    ],
    lhPitches: [
      makePitch('A', 2),
      makePitch('B', 2),
      makePitch('C', 3),
      makePitch('D', 3),
      makePitch('E', 3),
      makePitch('F', 3),
      makePitch('G', 3),
      makePitch('A', 3),
    ],
    rhFingerings: ['1', '2', '3', '1', '2', '3', '4', '5'],
    lhFingerings: ['5', '4', '3', '2', '1', '3', '2', '1'],
    rhTurnIndex: 3,
    lhTurnIndex: 5,
    rhTurnTip: '穿指点（第 4 音 D）：3 指弹完 C 后，1 指穿指到 D，全白键手感与 C 大调相同。',
    lhTurnTip: '跨指点（第 6 音 F）：1 指弹完 E 后，3 指从拇指上方跨过去弹 F。',
    summaryZh: 'C 大调的关系小调，同样全白键，听起来更柔和抒情。',
  },
];

export type InversionIndex = 0 | 1 | 2;

export const INVERSION_LABELS: readonly string[] = ['原位', '第一转位', '第二转位'];

export interface BeginnerChordSpec {
  id: string;
  symbol: string;
  nameZh: string;
  root: Pitch;
  quality: 'major' | 'minor';
  feelingZh: string;
  inversions: readonly [Pitch[], Pitch[], Pitch[]];
}

function makeChordSpec(
  id: string,
  nameZh: string,
  root: Pitch,
  quality: 'major' | 'minor',
  feelingZh: string,
): BeginnerChordSpec {
  return {
    id,
    symbol: id,
    nameZh,
    root,
    quality,
    feelingZh,
    inversions: [
      buildTriadPitches(root, quality, 0),
      buildTriadPitches(root, quality, 1),
      buildTriadPitches(root, quality, 2),
    ],
  };
}

export const BEGINNER_CHORDS: readonly BeginnerChordSpec[] = [
  makeChordSpec('C', 'C 大三和弦', makePitch('C', 4), 'major', '明亮稳定，像回到家一样安心（Do-Mi-Sol）。'),
  makeChordSpec('Dm', 'D 小三和弦', makePitch('D', 4), 'minor', '温润略带忧伤，常用来引出属和弦 G。'),
  makeChordSpec('Em', 'E 小三和弦', makePitch('E', 4), 'minor', '轻盈抒情，在华语流行歌里出现频率极高。'),
  makeChordSpec('F', 'F 大三和弦', makePitch('F', 4), 'major', '开阔温暖，一弹出来就有副歌展开的感觉。'),
  makeChordSpec('G', 'G 大三和弦', makePitch('G', 4), 'major', '明亮有推动力，总想顺理成章地回到 C 和弦。'),
  makeChordSpec('Am', 'A 小三和弦', makePitch('A', 4), 'minor', '温柔叙事感，是最容易上手的小三和弦。'),
  makeChordSpec('D', 'D 大三和弦', makePitch('D', 4), 'major', '中间带一个黑键 F#，音色清亮有阳光感。'),
  makeChordSpec('A', 'A 大三和弦', makePitch('A', 4), 'major', '中间带一个黑键 C#，清脆有力、富有推进感。'),
  makeChordSpec('E', 'E 大三和弦', makePitch('E', 4), 'major', '中间带一个黑键 G#，常用于小调歌曲的情绪转折。'),
];

export function getChordById(id: string): BeginnerChordSpec | undefined {
  return BEGINNER_CHORDS.find((c) => c.id === id);
}

export function getChordPitches(chord: BeginnerChordSpec, inversion: InversionIndex): Pitch[] {
  return buildTriadPitches(chord.root, chord.quality, inversion);
}

export interface PopProgressionSpec {
  id: string;
  nameZh: string;
  numerals: string;
  chordIds: readonly string[];
  vibeZh: string;
}

export const POP_PROGRESSIONS: readonly PopProgressionSpec[] = [
  {
    id: 'pop-1564',
    nameZh: '万能流行 1-5-6-4',
    numerals: 'I - V - vi - IV',
    chordIds: ['C', 'G', 'Am', 'F'],
    vibeZh: '最经典的流行伴奏骨架，上百首热门歌曲都在用。',
  },
  {
    id: 'pop-1645',
    nameZh: '经典抒情 1-6-4-5',
    numerals: 'I - vi - IV - V',
    chordIds: ['C', 'Am', 'F', 'G'],
    vibeZh: '温暖怀旧、循序渐进，适合慢歌弹唱入门。',
  },
  {
    id: 'pop-4536',
    nameZh: '黄金抒情 4-5-3-6',
    numerals: 'IV - V - iii - vi',
    chordIds: ['F', 'G', 'Em', 'Am'],
    vibeZh: '华语与日系动漫抒情副歌最爱用的动人进行。',
  },
  {
    id: 'pop-6415',
    nameZh: '励志小调 6-4-1-5',
    numerals: 'vi - IV - I - V',
    chordIds: ['Am', 'F', 'C', 'G'],
    vibeZh: '先沉思再昂扬，极具电影感与情绪张力。',
  },
];
