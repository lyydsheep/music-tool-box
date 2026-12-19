import { Clef, Pitch, makePitch } from '../music/pitch';
import { NoteDuration } from '../engraving/staffLayout';

export type TheoryCardId =
  | 'keyboard-groups'
  | 'clefs-anchors'
  | 'names-solfege'
  | 'accidentals'
  | 'rhythm-values'
  | 'time-dynamics';

export interface TheoryAudioStep {
  midis: number[];
  offsetSec: number;
  durationSec: number;
  velocity?: number;
  clickAccent?: 'strong' | 'medium' | 'weak';
}

export interface TheoryDemoAction {
  id: string;
  label: string;
  hint: string;
  highlightMidis?: number[];
  steps: readonly TheoryAudioStep[];
}

export interface TheoryStaffNote {
  pitches: Pitch[];
  clef?: Clef;
  duration?: NoteDuration;
  isRest?: boolean;
  forceAccidental?: 'sharp' | 'flat' | 'natural' | 'none';
  beamGroup?: number;
  label?: string;
}

export interface TheoryStaffPreview {
  mode: 'treble' | 'bass' | 'grand' | 'rhythm';
  timeSignature?: [number, number];
  showAnchorGuides?: boolean;
  notes: readonly TheoryStaffNote[];
}

export interface SolfegeRow {
  letter: string;
  solfege: string;
  jianpu: string;
  midi: number;
  tip: string;
}

export interface TheoryCard {
  id: TheoryCardId;
  badge: string;
  title: string;
  subtitle: string;
  summary: string;
  keyPoints: readonly string[];
  showBlackGroupGuides?: boolean;
  keyboardStartMidi?: number;
  keyboardWhiteCount?: number;
  initialHighlightMidis?: readonly number[];
  staffPreview?: TheoryStaffPreview;
  solfegeRows?: readonly SolfegeRow[];
  demoActions: readonly TheoryDemoAction[];
}

export const THEORY_CARDS: readonly TheoryCard[] = [
  {
    id: 'keyboard-groups',
    badge: '第 1 课',
    title: '琴键 2/3 黑键规律',
    subtitle: '3 秒钟在 88 个键里找到任何音',
    summary:
      '钢琴黑键并不是均匀排列的，而是「2 个一组、3 个一组」反复循环。只要先用眼睛锁定 2 个黑键，紧挨它最左边的白键就是 C（Do）；锁定 3 个黑键，最左边紧挨的白键就是 F（Fa）。',
    keyPoints: [
      '2 黑键最左边 = C（Do），中间夹着的是 D（Re），最右边是 E（Mi）。',
      '3 黑键最左边 = F（Fa），最右边是 B（Si），其余按键都能顺着推出来。',
      '键盘最正中间那组 2 黑键左边的 C，就是整台钢琴的基准坐标「中央 C4」。',
    ],
    showBlackGroupGuides: true,
    keyboardStartMidi: 60,
    keyboardWhiteCount: 8,
    initialHighlightMidis: [60, 65],
    demoActions: [
      {
        id: 'find-c',
        label: '定位 C（2 黑键左）',
        hint: '听中央 C4，它就在 2 个黑键最左边。',
        highlightMidis: [60],
        steps: [{ midis: [60], offsetSec: 0, durationSec: 0.9, velocity: 0.78 }],
      },
      {
        id: 'find-f',
        label: '定位 F（3 黑键左）',
        hint: '听 F4，它就在 3 个黑键最左边。',
        highlightMidis: [65],
        steps: [{ midis: [65], offsetSec: 0, durationSec: 0.9, velocity: 0.78 }],
      },
      {
        id: 'walk-white',
        label: '顺次听白键 C 到 C',
        hint: '从 C4 顺着白键一路弹到高八度的 C5。',
        highlightMidis: [60, 62, 64, 65, 67, 69, 71, 72],
        steps: [60, 62, 64, 65, 67, 69, 71, 72].map((midi, i) => ({
          midis: [midi],
          offsetSec: i * 0.28,
          durationSec: 0.35,
          velocity: 0.72,
        })),
      },
    ],
  },
  {
    id: 'clefs-anchors',
    badge: '第 2 课',
    title: '高低音谱号与中央 C 锚点',
    subtitle: '别死背五线谱，记住 3 个地标就够了',
    summary:
      '钢琴谱通常上下两行合在一起：上面高音谱表给右手，下面低音谱表给左手。初学者不用死记所有线和间，只要牢记「高音第二线 G4、低音第四线 F3、中间夹着的中央 C4」三个锚点，其他音上下数一两格就能秒认。',
    keyPoints: [
      '高音谱号（G 谱号）肚子绕在第二线上，所以第二线固定是 G4（Sol）。',
      '低音谱号（F 谱号）两个圆点夹着第四线，所以第四线固定是 F3（Fa）。',
      '中央 C4 刚好住在高音下加一线和低音上加一线，是连接左右手的桥梁。',
    ],
    keyboardStartMidi: 48,
    keyboardWhiteCount: 15,
    initialHighlightMidis: [53, 60, 67],
    staffPreview: {
      mode: 'grand',
      showAnchorGuides: true,
      notes: [
        { pitches: [makePitch('F', 3)], clef: 'bass', duration: 'half', label: 'F3 锚点' },
        { pitches: [makePitch('C', 4)], clef: 'bass', duration: 'half', label: '中央 C4' },
        { pitches: [makePitch('C', 4)], clef: 'treble', duration: 'half', label: '中央 C4' },
        { pitches: [makePitch('G', 4)], clef: 'treble', duration: 'half', label: 'G4 锚点' },
      ],
    },
    demoActions: [
      {
        id: 'anchor-f3',
        label: '低音锚点 F3',
        hint: '低音谱号两点夹住的第四线：左手区的 F3。',
        highlightMidis: [53],
        steps: [{ midis: [53], offsetSec: 0, durationSec: 1.0, velocity: 0.78 }],
      },
      {
        id: 'anchor-c4',
        label: '中央 C4',
        hint: '高音下加一线 / 低音上加一线，都是同一个中央 C4 键。',
        highlightMidis: [60],
        steps: [{ midis: [60], offsetSec: 0, durationSec: 1.0, velocity: 0.8 }],
      },
      {
        id: 'anchor-g4',
        label: '高音锚点 G4',
        hint: '高音谱号卷心所在的第二线：右手区的 G4。',
        highlightMidis: [67],
        steps: [{ midis: [67], offsetSec: 0, durationSec: 1.0, velocity: 0.78 }],
      },
    ],
  },
  {
    id: 'names-solfege',
    badge: '第 3 课',
    title: '音名 CDEFG 与唱名 DoReMi 对照',
    subtitle: '把字母、唱名和简谱数字连成一张表',
    summary:
      '音名（C D E F G A B）是琴键的固定身份证，永远不变；唱名（Do Re Mi Fa Sol La Si）是我们张嘴唱出来的旋律名字。在最基础的 C 大调里，它们一一对应，先同时看字母和唱名，练熟后就能一眼反应。',
    keyPoints: [
      'C=Do(1)、D=Re(2)、E=Mi(3)、F=Fa(4)、G=Sol(5)、A=La(6)、B=Si(7)。',
      '记住「C 对应 Do、A 对应 La」，遇到别的字母只需顺口往后数。',
      '顶部工具栏可随时切换「双显 / 仅音名 / 仅唱名」，按自己的节奏脱拐。',
    ],
    keyboardStartMidi: 60,
    keyboardWhiteCount: 8,
    initialHighlightMidis: [60],
    solfegeRows: [
      { letter: 'C', solfege: 'Do', jianpu: '1', midi: 60, tip: '2 黑键最左' },
      { letter: 'D', solfege: 'Re', jianpu: '2', midi: 62, tip: '2 黑键中间' },
      { letter: 'E', solfege: 'Mi', jianpu: '3', midi: 64, tip: '2 黑键最右' },
      { letter: 'F', solfege: 'Fa', jianpu: '4', midi: 65, tip: '3 黑键最左' },
      { letter: 'G', solfege: 'Sol', jianpu: '5', midi: 67, tip: '3 黑键左中' },
      { letter: 'A', solfege: 'La', jianpu: '6', midi: 69, tip: '3 黑键右中' },
      { letter: 'B', solfege: 'Si', jianpu: '7', midi: 71, tip: '3 黑键最右' },
    ],
    demoActions: [
      {
        id: 'solfege-scale',
        label: '连听 Do 到 Si',
        hint: '边听边跟着心里默唱 Do Re Mi Fa Sol La Si。',
        highlightMidis: [60, 62, 64, 65, 67, 69, 71],
        steps: [60, 62, 64, 65, 67, 69, 71].map((midi, i) => ({
          midis: [midi],
          offsetSec: i * 0.34,
          durationSec: 0.42,
          velocity: 0.74,
        })),
      },
      {
        id: 'solfege-triad',
        label: '听 Do-Mi-Sol（C-E-G）',
        hint: '最常见的 1-3-5 大三和弦骨架音。',
        highlightMidis: [60, 64, 67],
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.45, velocity: 0.74 },
          { midis: [64], offsetSec: 0.32, durationSec: 0.45, velocity: 0.74 },
          { midis: [67], offsetSec: 0.64, durationSec: 0.45, velocity: 0.74 },
          { midis: [60, 64, 67], offsetSec: 1.05, durationSec: 1.0, velocity: 0.78 },
        ],
      },
    ],
  },
  {
    id: 'accidentals',
    badge: '第 4 课',
    title: '全音、半音与升降号',
    subtitle: '黑键到底怎么找？向右升、向左降',
    summary:
      '琴键上紧挨着的两个键（不论黑白）距离叫「半音」，中间隔一个键的距离叫「全音」。看到升号 # 就从原白键往右移一个半音，看到降号 b 就往左移一个半音，还原号 ♮ 表示取消升降回到白键。',
    keyPoints: [
      '升号 # = 往右挪半音（如 C# 是 C 右边的黑键）；降号 b = 往左挪半音（如 Db 是 D 左边的黑键）。',
      '同一个黑键有两个名字：C# 和 Db 在钢琴上是同一个键，叫做「等音」。',
      '注意 E-F 和 B-C 之间没有黑键，它们天生就是半音！',
    ],
    keyboardStartMidi: 60,
    keyboardWhiteCount: 8,
    initialHighlightMidis: [60, 61, 62],
    staffPreview: {
      mode: 'treble',
      notes: [
        { pitches: [makePitch('C', 4, 0)], duration: 'quarter', label: 'C' },
        { pitches: [makePitch('C', 4, 1)], duration: 'quarter', forceAccidental: 'sharp', label: 'C#' },
        { pitches: [makePitch('D', 4, 0)], duration: 'quarter', label: 'D' },
        { pitches: [makePitch('D', 4, -1)], duration: 'quarter', forceAccidental: 'flat', label: 'Db' },
      ],
    },
    demoActions: [
      {
        id: 'half-step',
        label: '听半音（C → C#）',
        hint: '紧挨着的两个键，音高只微微抬高一点点。',
        highlightMidis: [60, 61],
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.55, velocity: 0.75 },
          { midis: [61], offsetSec: 0.52, durationSec: 0.75, velocity: 0.75 },
        ],
      },
      {
        id: 'whole-step',
        label: '听全音（C → D）',
        hint: '中间跨过一个黑键，跨度比半音更开阔。',
        highlightMidis: [60, 62],
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.55, velocity: 0.75 },
          { midis: [62], offsetSec: 0.52, durationSec: 0.75, velocity: 0.75 },
        ],
      },
      {
        id: 'enharmonic',
        label: '听等音（C# = Db）',
        hint: '先升 C 再降 D，你会发现它们落在同一个黑键上。',
        highlightMidis: [61],
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.35, velocity: 0.65 },
          { midis: [61], offsetSec: 0.38, durationSec: 0.55, velocity: 0.85 },
          { midis: [62], offsetSec: 1.05, durationSec: 0.35, velocity: 0.65 },
          { midis: [61], offsetSec: 1.43, durationSec: 0.65, velocity: 0.85 },
        ],
      },
    ],
  },
  {
    id: 'rhythm-values',
    badge: '第 5 课',
    title: '音符时值与休止符速查',
    subtitle: '每个音要按住几拍？一听就分清',
    summary:
      '五线谱不仅告诉你弹哪个键，还用符头空心/实心和符尾来告诉你「按多久」。以最常见的四分音符为 1 拍：全音符占 4 拍，二分音符占 2 拍，八分音符占半拍；休止符则是对应的「安静停顿」。',
    keyPoints: [
      '全音符（空心无杆）= 4 拍；二分音符（空心有杆）= 2 拍；附点二分 = 3 拍。',
      '四分音符（实心有杆）= 1 拍；两个八分音符（连横杠）合起来 = 1 拍。',
      '看到休止符要把手指松开保持安静，四分休止符像闪电，停 1 拍。',
    ],
    staffPreview: {
      mode: 'rhythm',
      timeSignature: [4, 4],
      notes: [
        { pitches: [makePitch('B', 4)], duration: 'whole', label: '全 4拍' },
        { pitches: [makePitch('B', 4)], duration: 'half', label: '二分 2拍' },
        { pitches: [makePitch('B', 4)], duration: 'quarter', label: '四分 1拍' },
        { pitches: [makePitch('B', 4)], duration: 'eighth', beamGroup: 1, label: '八分' },
        { pitches: [makePitch('B', 4)], duration: 'eighth', beamGroup: 1, label: '半拍' },
        { pitches: [makePitch('B', 4)], duration: 'quarter', isRest: true, label: '休止' },
      ],
    },
    demoActions: [
      {
        id: 'val-whole',
        label: '全音符（4 拍）',
        hint: '按住不放，听着节拍数满 1-2-3-4。',
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 2.3, velocity: 0.78, clickAccent: 'strong' },
          { midis: [], offsetSec: 0.6, durationSec: 0.1, clickAccent: 'weak' },
          { midis: [], offsetSec: 1.2, durationSec: 0.1, clickAccent: 'medium' },
          { midis: [], offsetSec: 1.8, durationSec: 0.1, clickAccent: 'weak' },
        ],
      },
      {
        id: 'val-half',
        label: '二分音符（2 拍×2）',
        hint: '每两拍弹一次：长——长——。',
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 1.1, velocity: 0.78, clickAccent: 'strong' },
          { midis: [], offsetSec: 0.6, durationSec: 0.1, clickAccent: 'weak' },
          { midis: [64], offsetSec: 1.2, durationSec: 1.1, velocity: 0.78, clickAccent: 'medium' },
          { midis: [], offsetSec: 1.8, durationSec: 0.1, clickAccent: 'weak' },
        ],
      },
      {
        id: 'val-quarter',
        label: '四分音符（1 拍×4）',
        hint: '像走路一样，每拍均匀弹一下。',
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.5, velocity: 0.78, clickAccent: 'strong' },
          { midis: [62], offsetSec: 0.6, durationSec: 0.5, velocity: 0.72, clickAccent: 'weak' },
          { midis: [64], offsetSec: 1.2, durationSec: 0.5, velocity: 0.75, clickAccent: 'medium' },
          { midis: [65], offsetSec: 1.8, durationSec: 0.5, velocity: 0.72, clickAccent: 'weak' },
        ],
      },
      {
        id: 'val-eighth',
        label: '八分音符（半拍×8）',
        hint: '每拍均匀分成两下：哒哒-哒哒-哒哒-哒哒。',
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.24, velocity: 0.78, clickAccent: 'strong' },
          { midis: [62], offsetSec: 0.3, durationSec: 0.24, velocity: 0.68 },
          { midis: [64], offsetSec: 0.6, durationSec: 0.24, velocity: 0.74, clickAccent: 'weak' },
          { midis: [65], offsetSec: 0.9, durationSec: 0.24, velocity: 0.68 },
          { midis: [67], offsetSec: 1.2, durationSec: 0.24, velocity: 0.76, clickAccent: 'medium' },
          { midis: [65], offsetSec: 1.5, durationSec: 0.24, velocity: 0.68 },
          { midis: [64], offsetSec: 1.8, durationSec: 0.24, velocity: 0.74, clickAccent: 'weak' },
          { midis: [62], offsetSec: 2.1, durationSec: 0.24, velocity: 0.68 },
        ],
      },
    ],
  },
  {
    id: 'time-dynamics',
    badge: '第 6 课',
    title: '拍号与常见强弱记号',
    subtitle: '听出音乐的律动骨架和情绪起伏',
    summary:
      '谱子开头的分数叫「拍号」：下面数字说明谁算 1 拍（4 代表四分音符），上面数字说明每小节有几拍。谱面下的 p、mf、f 则是音量提示，让琴声像说话一样有轻重缓急。',
    keyPoints: [
      '4/4 拍每小节 4 拍，律动是「强 - 弱 - 次强 - 弱」，流行歌最常见。',
      '3/4 拍每小节 3 拍，律动是「强 - 弱 - 弱」，像圆舞曲一样摇摆。',
      'p（piano）表示轻声弱奏，mf 表示中强，f（forte）表示饱满强奏。',
    ],
    staffPreview: {
      mode: 'rhythm',
      timeSignature: [4, 4],
      notes: [
        { pitches: [makePitch('B', 4)], duration: 'quarter', label: '强' },
        { pitches: [makePitch('B', 4)], duration: 'quarter', label: '弱' },
        { pitches: [makePitch('B', 4)], duration: 'quarter', label: '次强' },
        { pitches: [makePitch('B', 4)], duration: 'quarter', label: '弱' },
      ],
    },
    demoActions: [
      {
        id: 'meter-44',
        label: '听 4/4 拍律动',
        hint: '强 - 弱 - 次强 - 弱，沉稳有力。',
        steps: [
          { midis: [60, 64, 67], offsetSec: 0, durationSec: 0.42, velocity: 0.92, clickAccent: 'strong' },
          { midis: [64], offsetSec: 0.52, durationSec: 0.35, velocity: 0.45, clickAccent: 'weak' },
          { midis: [67], offsetSec: 1.04, durationSec: 0.38, velocity: 0.72, clickAccent: 'medium' },
          { midis: [64], offsetSec: 1.56, durationSec: 0.35, velocity: 0.45, clickAccent: 'weak' },
        ],
      },
      {
        id: 'meter-34',
        label: '听 3/4 圆舞曲',
        hint: '强 - 弱 - 弱（嘭 - 恰 - 恰），三拍摇摆感。',
        steps: [
          { midis: [48, 60], offsetSec: 0, durationSec: 0.42, velocity: 0.9, clickAccent: 'strong' },
          { midis: [64, 67], offsetSec: 0.48, durationSec: 0.3, velocity: 0.46, clickAccent: 'weak' },
          { midis: [64, 67], offsetSec: 0.96, durationSec: 0.3, velocity: 0.46, clickAccent: 'weak' },
          { midis: [55, 59], offsetSec: 1.44, durationSec: 0.42, velocity: 0.88, clickAccent: 'strong' },
          { midis: [62, 67], offsetSec: 1.92, durationSec: 0.3, velocity: 0.46, clickAccent: 'weak' },
          { midis: [62, 67], offsetSec: 2.4, durationSec: 0.3, velocity: 0.46, clickAccent: 'weak' },
        ],
      },
      {
        id: 'dyn-contrast',
        label: '听弱奏 p vs 强奏 f',
        hint: '前 3 音轻柔（p），后 3 音明亮饱满（f）。',
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.35, velocity: 0.24 },
          { midis: [64], offsetSec: 0.34, durationSec: 0.35, velocity: 0.24 },
          { midis: [67], offsetSec: 0.68, durationSec: 0.45, velocity: 0.24 },
          { midis: [60], offsetSec: 1.32, durationSec: 0.35, velocity: 0.95 },
          { midis: [64], offsetSec: 1.66, durationSec: 0.35, velocity: 0.95 },
          { midis: [67], offsetSec: 2.0, durationSec: 0.65, velocity: 0.95 },
        ],
      },
    ],
  },
];

export function getTheoryCardById(id: string): TheoryCard | undefined {
  return THEORY_CARDS.find((c) => c.id === id);
}
