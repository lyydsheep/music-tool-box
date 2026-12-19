export type SymbolCategory = 'dynamics' | 'articulation' | 'repeat-pedal';

export interface SymbolDemoEvent {
  midis: number[];
  offsetSec: number;
  durationSec: number;
  velocity: number;
}

export interface MusicSymbolItem {
  id: string;
  category: SymbolCategory;
  glyph: string;
  nameZh: string;
  englishName: string;
  plainExplanation: string;
  demoHint: string;
  demoEvents: readonly SymbolDemoEvent[];
}

export const SYMBOL_CATEGORY_LABELS: Readonly<Record<SymbolCategory, string>> = {
  dynamics: '力度记号',
  articulation: '奏法记号',
  'repeat-pedal': '反复与踏板',
};

function dynamicPhrase(velocity: number): SymbolDemoEvent[] {
  return [
    { midis: [60], offsetSec: 0, durationSec: 0.36, velocity },
    { midis: [64], offsetSec: 0.32, durationSec: 0.36, velocity },
    { midis: [67], offsetSec: 0.64, durationSec: 0.36, velocity },
    { midis: [60, 64, 67], offsetSec: 0.98, durationSec: 0.85, velocity },
  ];
}

export const MUSIC_SYMBOLS: readonly MusicSymbolItem[] = [
  // 力度记号
  {
    id: 'pp',
    category: 'dynamics',
    glyph: 'pp',
    nameZh: '很弱',
    englishName: 'Pianissimo',
    plainExplanation: '像耳边轻声细语，手指贴键轻缓下键，让声音飘出来。',
    demoHint: '轻柔如悄悄话的极弱音量',
    demoEvents: dynamicPhrase(0.16),
  },
  {
    id: 'p',
    category: 'dynamics',
    glyph: 'p',
    nameZh: '弱',
    englishName: 'Piano',
    plainExplanation: '安静柔和地弹奏，常用在抒情主歌或伴奏声部。',
    demoHint: '柔和克制的弱奏音量',
    demoEvents: dynamicPhrase(0.28),
  },
  {
    id: 'mp',
    category: 'dynamics',
    glyph: 'mp',
    nameZh: '中弱',
    englishName: 'Mezzo Piano',
    plainExplanation: '比弱奏稍微清晰一点，像平时轻松聊天的音量。',
    demoHint: '比 p 稍明亮的中弱音量',
    demoEvents: dynamicPhrase(0.45),
  },
  {
    id: 'mf',
    category: 'dynamics',
    glyph: 'mf',
    nameZh: '中强',
    englishName: 'Mezzo Forte',
    plainExplanation: '自然清晰、不费力的标准演奏力度，初学者最常使用的基准音量。',
    demoHint: '自然饱满的中强基准音量',
    demoEvents: dynamicPhrase(0.64),
  },
  {
    id: 'f',
    category: 'dynamics',
    glyph: 'f',
    nameZh: '强',
    englishName: 'Forte',
    plainExplanation: '手臂自然落重量下去，声音洪亮有精神，常用于副歌高潮。',
    demoHint: '饱满有力的强奏音量',
    demoEvents: dynamicPhrase(0.84),
  },
  {
    id: 'ff',
    category: 'dynamics',
    glyph: 'ff',
    nameZh: '很强',
    englishName: 'Fortissimo',
    plainExplanation: '整曲最辉煌澎湃的力度，注意用手臂重量而非僵硬砸键。',
    demoHint: '极具张力的极强音量',
    demoEvents: dynamicPhrase(1.0),
  },
  {
    id: 'cresc',
    category: 'dynamics',
    glyph: 'cresc. <',
    nameZh: '渐强',
    englishName: 'Crescendo',
    plainExplanation: '音量像爬楼梯一样一点点变大，推动情绪一步步走向高潮。',
    demoHint: '5 个音从极轻逐渐推到强奏',
    demoEvents: [
      { midis: [60], offsetSec: 0, durationSec: 0.36, velocity: 0.2 },
      { midis: [62], offsetSec: 0.34, durationSec: 0.36, velocity: 0.36 },
      { midis: [64], offsetSec: 0.68, durationSec: 0.36, velocity: 0.56 },
      { midis: [65], offsetSec: 1.02, durationSec: 0.36, velocity: 0.78 },
      { midis: [67, 72], offsetSec: 1.36, durationSec: 0.9, velocity: 0.98 },
    ],
  },

  // 奏法记号
  {
    id: 'legato',
    category: 'articulation',
    glyph: '⌒',
    nameZh: '连音线 Legato',
    englishName: 'Legato / Slur',
    plainExplanation: '弧线罩住不同音高时表示「连奏」：下一个音按下瞬间再松开前一个音，像唱歌一样顺滑不断。',
    demoHint: '前后音无缝衔接，听起来圆润流畅',
    demoEvents: [
      { midis: [60], offsetSec: 0, durationSec: 0.52, velocity: 0.68 },
      { midis: [62], offsetSec: 0.36, durationSec: 0.52, velocity: 0.68 },
      { midis: [64], offsetSec: 0.72, durationSec: 0.52, velocity: 0.68 },
      { midis: [65], offsetSec: 1.08, durationSec: 0.52, velocity: 0.68 },
      { midis: [67], offsetSec: 1.44, durationSec: 0.85, velocity: 0.7 },
    ],
  },
  {
    id: 'tie',
    category: 'articulation',
    glyph: '⁀',
    nameZh: '延音线 Tie',
    englishName: 'Tie',
    plainExplanation: '弧线连接「两个完全相同」的音时，第二个音不重新弹，只把两个时值合并延长按住。',
    demoHint: '中间的 E 音被延音线合并成一整个长音，没有重新敲击',
    demoEvents: [
      { midis: [60], offsetSec: 0, durationSec: 0.42, velocity: 0.74 },
      { midis: [64], offsetSec: 0.45, durationSec: 1.15, velocity: 0.76 },
      { midis: [67], offsetSec: 1.65, durationSec: 0.55, velocity: 0.74 },
    ],
  },
  {
    id: 'staccato',
    category: 'articulation',
    glyph: '·',
    nameZh: '跳音 Staccato',
    englishName: 'Staccato',
    plainExplanation: '音符上方或下方的小黑点表示「断奏 / 跳音」：手指像碰到滚烫锅盖一样立刻轻巧弹起，颗粒感十足。',
    demoHint: '先听短促轻快的跳音，对比连音线感受颗粒感',
    demoEvents: [
      { midis: [60], offsetSec: 0, durationSec: 0.12, velocity: 0.78 },
      { midis: [62], offsetSec: 0.34, durationSec: 0.12, velocity: 0.78 },
      { midis: [64], offsetSec: 0.68, durationSec: 0.12, velocity: 0.78 },
      { midis: [65], offsetSec: 1.02, durationSec: 0.12, velocity: 0.78 },
      { midis: [67], offsetSec: 1.36, durationSec: 0.14, velocity: 0.82 },
    ],
  },
  {
    id: 'accent',
    category: 'articulation',
    glyph: '>',
    nameZh: '重音 Accent',
    englishName: 'Accent',
    plainExplanation: '大于号 > 标在某个音上，说明这个音要特别突出、果断加重，其余音保持正常力度。',
    demoHint: '第 1 和第 4 个音带有明显重音，对比其余轻音',
    demoEvents: [
      { midis: [64], offsetSec: 0, durationSec: 0.36, velocity: 0.98 },
      { midis: [64], offsetSec: 0.36, durationSec: 0.32, velocity: 0.38 },
      { midis: [64], offsetSec: 0.72, durationSec: 0.32, velocity: 0.38 },
      { midis: [67], offsetSec: 1.08, durationSec: 0.5, velocity: 0.98 },
      { midis: [64], offsetSec: 1.56, durationSec: 0.35, velocity: 0.4 },
    ],
  },

  // 反复与踏板
  {
    id: 'repeat',
    category: 'repeat-pedal',
    glyph: '‖: :‖',
    nameZh: '反复记号',
    englishName: 'Repeat Sign',
    plainExplanation: '遇到带两个圆点的双纵线 :‖ 时，立刻跳回前面的 ‖:（若前面没有就回到乐曲开头）把这一段再弹一遍。',
    demoHint: '同一段 3 音小乐句连贯反复演奏两遍',
    demoEvents: [
      { midis: [60], offsetSec: 0, durationSec: 0.28, velocity: 0.74 },
      { midis: [64], offsetSec: 0.28, durationSec: 0.28, velocity: 0.74 },
      { midis: [67], offsetSec: 0.56, durationSec: 0.42, velocity: 0.78 },
      { midis: [60], offsetSec: 1.12, durationSec: 0.28, velocity: 0.74 },
      { midis: [64], offsetSec: 1.4, durationSec: 0.28, velocity: 0.74 },
      { midis: [67], offsetSec: 1.68, durationSec: 0.65, velocity: 0.8 },
    ],
  },
  {
    id: 'pedal',
    category: 'repeat-pedal',
    glyph: 'Ped. *',
    nameZh: '延音踏板 Ped.',
    englishName: 'Sustain Pedal',
    plainExplanation: '看到 Ped. 右脚踩下最右边的延音踏板，松手后琴声依然回响融合；看到 * 号时及时抬脚换踏板，防止声音糊成一团。',
    demoHint: '逐个弹响分解和弦，所有音交织延续成一片共鸣',
    demoEvents: [
      { midis: [48], offsetSec: 0, durationSec: 2.1, velocity: 0.76 },
      { midis: [55], offsetSec: 0.28, durationSec: 1.85, velocity: 0.7 },
      { midis: [60], offsetSec: 0.56, durationSec: 1.6, velocity: 0.72 },
      { midis: [64], offsetSec: 0.84, durationSec: 1.4, velocity: 0.74 },
      { midis: [67], offsetSec: 1.12, durationSec: 1.2, velocity: 0.76 },
    ],
  },
];
