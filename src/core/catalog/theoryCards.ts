import { Clef, Pitch, makePitch } from '../music/pitch';
import { NoteDuration } from '../engraving/staffLayout';

export type TheoryCardId =
  | 'keyboard-groups'
  | 'clefs-anchors'
  | 'names-solfege'
  | 'rhythm-values'
  | 'time-dynamics'
  | 'accidentals'
  | 'steps-intervals'
  | 'major-minor-mood'
  | 'triads-basics';

export type TheoryStageGroup = 'sight' | 'rhythm' | 'ear';

export type TheoryTier = 'starter' | 'advanced';

export interface TheoryBridgeTarget {
  tab: 'sight' | 'rhythm' | 'ear' | 'theory';
  targetId?: string;
  ctaLabel: string;
}

export interface TheoryToolLink {
  toolId: 'scales' | 'chords' | 'symbols' | 'cof' | 'piano';
  label: string;
}

export interface TheoryStageGroupMeta {
  id: TheoryStageGroup;
  label: string;
  targetLabel: string;
  targetTab: 'sight' | 'rhythm' | 'ear';
}

export const THEORY_STAGE_GROUPS: readonly TheoryStageGroupMeta[] = [
  {
    id: 'sight',
    label: '认键盘与看谱 → 识谱',
    targetLabel: '识谱',
    targetTab: 'sight',
  },
  {
    id: 'rhythm',
    label: '读拍子与时值 → 节奏',
    targetLabel: '节奏',
    targetTab: 'rhythm',
  },
  {
    id: 'ear',
    label: '听音程与和弦 → 练耳',
    targetLabel: '练耳',
    targetTab: 'ear',
  },
];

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
  stageGroup: TheoryStageGroup;
  tier: TheoryTier;
  title: string;
  subtitle: string;
  payoff: string;
  brief: string;
  summary: string;
  keyPoints: readonly string[];
  tryPrompt: string;
  tryTargetMidis?: readonly number[];
  trySuccessText: string;
  bridge: TheoryBridgeTarget;
  toolLink?: TheoryToolLink;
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
    stageGroup: 'sight',
    tier: 'starter',
    title: '2/3 黑键与 1–5 指法',
    subtitle: '3 秒钟在 88 个键里找到 C / F 并摆好五指',
    payoff: '坐上真琴 3 秒找准中央 C',
    brief:
      '黑键按「2 个、3 个」交替循环，2 黑键左是 C，3 黑键左是 F。琴键左低右高，大拇指到小指编号 1–5 指。',
    summary:
      '钢琴黑键并不是均匀排列的，而是「2 个一组、3 个一组」反复循环：2 黑键最左边紧挨的白键就是 C（Do），3 黑键最左边就是 F（Fa）。整个键盘遵循「左低右高」，弹奏时左右手都从大拇指算 1 指，依次到小指为 5 指。',
    keyPoints: [
      '2 黑键最左边 = C（Do），3 黑键最左边 = F（Fa），靠黑键分组 3 秒定位任意白键。',
      '琴键越往左音越低沉、越往右音越明亮，正中间 2 黑键左边的 C 就是基准「中央 C4」。',
      '1–5 指法通用编号：大拇指 1 指、食指 2 指、中指 3 指、无名指 4 指、小指 5 指。',
    ],
    tryPrompt: '在下方琴键按一下 C（2 黑键左）或 F（3 黑键左）',
    tryTargetMidis: [60, 65, 72],
    trySuccessText: '找准地标键了！黑键规律立刻生效',
    bridge: { tab: 'sight', targetId: 'L0', ctaLabel: '趁热练找键 →' },
    toolLink: { toolId: 'piano', label: '去小琴试弹' },
    showBlackGroupGuides: true,
    keyboardStartMidi: 60,
    keyboardWhiteCount: 8,
    initialHighlightMidis: [60, 65],
    demoActions: [
      {
        id: 'find-c',
        label: '定位 C（2 黑键左）',
        hint: '听中央 C4，它就在 2 个黑键最左边（右手 1 指位置）。',
        highlightMidis: [60],
        steps: [{ midis: [60], offsetSec: 0, durationSec: 0.9, velocity: 0.78 }],
      },
      {
        id: 'find-f',
        label: '定位 F（3 黑键左）',
        hint: '听 F4，它就在 3 个黑键最左边（右手 4 指位置）。',
        highlightMidis: [65],
        steps: [{ midis: [65], offsetSec: 0, durationSec: 0.9, velocity: 0.78 }],
      },
      {
        id: 'walk-white',
        label: '左低右高听 C 到 C',
        hint: '从左往右依次弹白键，感受音高一路抬升。',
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
    stageGroup: 'sight',
    tier: 'starter',
    title: '高低音谱号与中央 C 锚点',
    subtitle: '别死背五线谱，记住 3 个地标就够了',
    payoff: '看谱不再从头数线和间',
    brief:
      '高音谱表给右手，第二线是 G4；低音谱表给左手，第四线是 F3。中间带短横线的中央 C4 把两行谱连成一体。',
    summary:
      '钢琴谱通常上下两行合在一起：上面高音谱表给右手，下面低音谱表给左手。初学者不用死记所有线和间，只要牢记「高音第二线 G4、低音第四线 F3、中间夹着的中央 C4」三个锚点，其他音上下数一两格就能秒认。',
    keyPoints: [
      '高音谱号（G 谱号）肚子绕在第二线上，所以第二线固定是 G4（Sol）。',
      '低音谱号（F 谱号）两个圆点夹着第四线，所以第四线固定是 F3（Fa）。',
      '中央 C4 刚好住在高音下加一线和低音上加一线，是连接左右手的桥梁。',
    ],
    tryPrompt: '在下方琴键按下中央 C4、G4 或低音 F3 锚点',
    tryTargetMidis: [53, 60, 67],
    trySuccessText: '三大谱面地标已锁定，看谱更快一步',
    bridge: { tab: 'sight', targetId: 'L1', ctaLabel: '趁热练锚点 →' },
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
    stageGroup: 'sight',
    tier: 'starter',
    title: '音名 CDEFG 与唱名 DoReMi',
    subtitle: '把字母、唱名和简谱数字连成一张表',
    payoff: '看到字母就能张嘴唱出旋律',
    brief:
      '音名 C–B 是琴键固定身份证，唱名 Do–Si 是旋律唱法。在 C 大调里 C 对应 Do(1)，顺口数就能秒换算。',
    summary:
      '音名（C D E F G A B）是琴键的固定身份证，永远不变；唱名（Do Re Mi Fa Sol La Si）是我们张嘴唱出来的旋律名字。在最基础的 C 大调里，它们一一对应，先同时看字母和唱名，练熟后就能一眼反应。',
    keyPoints: [
      'C=Do(1)、D=Re(2)、E=Mi(3)、F=Fa(4)、G=Sol(5)、A=La(6)、B=Si(7)。',
      '记住「C 对应 Do、A 对应 La」，遇到别的字母只需顺口往后数。',
      '识谱中可随时切换「音名+唱名 / 仅音名 / 仅唱名」，按自己的节奏稳步脱拐。',
    ],
    tryPrompt: '按下琴键 C(Do)、E(Mi) 或 G(Sol) 听听对应音高',
    tryTargetMidis: [60, 64, 67],
    trySuccessText: '音名唱名已连线，看字母也能唱出来',
    bridge: { tab: 'sight', targetId: 'L2', ctaLabel: '趁热练右手 →' },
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
    id: 'rhythm-values',
    badge: '第 4 课',
    stageGroup: 'rhythm',
    tier: 'starter',
    title: '音符时值、休止符与附点',
    subtitle: '按住几拍、停多久、附点延一半一听就懂',
    payoff: '看懂谱子每音按住几拍不抢拍',
    brief:
      '四分音符算 1 拍：全音符 4 拍、二分 2 拍、八分半拍；休止符要松手静音。音符旁加附点，时值延长原长一半。',
    summary:
      '五线谱用符头空心/实心与符尾表示「按多久」：以四分音符为 1 拍，全音符 4 拍、二分 2 拍、八分半拍；全/二分/四分休止符则要求松手静音对应拍数。音符右侧的小圆点叫「附点」，通用规律是延长原时值的一半（如附点二分 = 3 拍、附点四分 = 1.5 拍）。竖着的小节线把乐曲切成等长小节，末尾粗细双竖线（终止线）表示曲终。',
    keyPoints: [
      '全音符 4 拍、二分 2 拍、四分 1 拍、八分半拍；全/二分/四分休止符分别安静停 4 / 2 / 1 拍。',
      '附点通用规律 = 延长原时值一半：附点二分（2+1）占 3 拍，附点四分（1+0.5）占 1.5 拍。',
      '小节线把节拍隔成规整小节，乐曲末尾的粗细双竖线「终止线」代表弹奏结束。',
    ],
    tryPrompt: '点上方任意时值示范按钮，跟着节拍听出长短',
    trySuccessText: '听出拍子长短了！下一步上节奏实战',
    bridge: { tab: 'rhythm', targetId: 'sight', ctaLabel: '趁热打节奏 →' },
    staffPreview: {
      mode: 'rhythm',
      notes: [
        { pitches: [makePitch('B', 4)], duration: 'whole', label: '全4' },
        { pitches: [makePitch('B', 4)], duration: 'dotted-half', label: '附3' },
        { pitches: [makePitch('B', 4)], duration: 'half', label: '二2' },
        { pitches: [makePitch('B', 4)], duration: 'quarter', label: '四1' },
        { pitches: [makePitch('B', 4)], duration: 'eighth', beamGroup: 1, label: '八' },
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
        id: 'val-dotted-half',
        label: '附点二分（3 拍）',
        hint: '2 拍再延一半 = 3 拍（1-2-3 长按），第 4 拍再换音。',
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 1.7, velocity: 0.8, clickAccent: 'strong' },
          { midis: [], offsetSec: 0.6, durationSec: 0.1, clickAccent: 'weak' },
          { midis: [], offsetSec: 1.2, durationSec: 0.1, clickAccent: 'medium' },
          { midis: [67], offsetSec: 1.8, durationSec: 0.5, velocity: 0.75, clickAccent: 'weak' },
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
    badge: '第 5 课',
    stageGroup: 'rhythm',
    tier: 'starter',
    title: '拍号强弱与常见记号',
    subtitle: '听出音乐的律动骨架和情绪起伏',
    payoff: '弹琴像说话一样有律动和强弱',
    brief:
      '拍号决定每小节几拍：4/4 拍「强弱次强弱」，3/4 拍「强弱弱」。p 轻声、mf 中强、f 饱满，让琴声更有呼吸。',
    summary:
      '谱子开头的分数叫「拍号」：下面数字说明谁算 1 拍（4 代表四分音符），上面数字说明每小节有几拍。谱面下的 p、mf、f 则是音量提示，让琴声像说话一样有轻重缓急。',
    keyPoints: [
      '4/4 拍每小节 4 拍，律动是「强 - 弱 - 次强 - 弱」，流行歌最常见。',
      '3/4 拍每小节 3 拍，律动是「强 - 弱 - 弱」，像圆舞曲一样摇摆。',
      'p（piano）表示轻声弱奏，mf 表示中强，f（forte）表示饱满强奏。',
    ],
    tryPrompt: '点上方示范听出 4/4、3/4 律动或 p / f 强弱反差',
    trySuccessText: '律动与强弱已听清！试试跟节拍器稳速',
    bridge: { tab: 'rhythm', targetId: 'metronome', ctaLabel: '打开节拍器 →' },
    toolLink: { toolId: 'symbols', label: '记号速查' },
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
  {
    id: 'accidentals',
    badge: '第 6 课',
    stageGroup: 'sight',
    tier: 'advanced',
    title: '全音、半音与升降号',
    subtitle: '黑键到底怎么找？向右升、向左降',
    payoff: '遇上黑键升降号不再手足无措',
    brief:
      '相邻两键是半音，隔一键是全音。升号 # 向右挪半音，降号 b 向左挪半音，还原号 ♮ 回到原本的白键。',
    summary:
      '琴键上紧挨着的两个键（不论黑白）距离叫「半音」，中间隔一个键的距离叫「全音」。看到升号 # 就从原白键往右移一个半音，看到降号 b 就往左移一个半音，还原号 ♮ 表示取消升降回到白键。',
    keyPoints: [
      '升号 # = 往右挪半音（如 C# 是 C 右边的黑键）；降号 b = 往左挪半音（如 Db 是 D 左边的黑键）。',
      '同一个黑键有两个名字：C# 和 Db 在钢琴上是同一个键，叫做「等音」。',
      '注意 E-F 和 B-C 之间没有黑键，它们天生就是半音！',
    ],
    tryPrompt: '在下方琴键按下黑键 C# / Db（C 右边第一颗黑键）',
    tryTargetMidis: [61],
    trySuccessText: '精准命中黑键！向右升向左降已掌握',
    bridge: { tab: 'sight', targetId: 'L7', ctaLabel: '挑战升降号 →' },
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
    id: 'steps-intervals',
    badge: '第 7 课',
    stageGroup: 'ear',
    tier: 'advanced',
    title: '级进跳进与音程「几度」',
    subtitle: '看相邻距离，视奏速度比逐个念音快一倍',
    payoff: '一眼读出跨度，视奏速度翻倍',
    brief:
      '线到间相邻走叫「级进」（二度），线到线或间到间跨步叫「跳进」（三度起）。连头带尾数白键数就是「几度」。',
    summary:
      '看谱高手不会逐个翻译音名，而是看音符之间的相对距离：相邻的「线↔间」是级进（紧挨着弹邻键，二度），「线↔线」或「间↔间」是跳进（隔键跨步，三度起步）。从低音到高音连头带尾数包含几个白键位，就能秒认二度、三度、五度与八度。',
    keyPoints: [
      '级进（二度）：谱面「线→间」或「间→线」，琴键紧挨着走 1 步（如 C→D）。',
      '跳进（三度/五度/八度）：三度「线→线」隔 1 键（C→E），五度刚好五指张开（C→G），八度同名跨一轮（C4→C5）。',
      '几度口诀：连头带尾数白键，C-D-E-F-G 共 5 个音，所以 C 到 G 就是五度。',
      '小三度（3 半音，如 E→G）比大三度（4 半音，如 C→E）略窄；纯四度是 5 半音（如 C→F）。',
    ],
    tryPrompt: '按下 C4 或 G4，感受五指自然张开的纯五度',
    tryTargetMidis: [60, 67],
    trySuccessText: '抓准五度跨度了！读谱开始用上距离感',
    bridge: { tab: 'sight', targetId: 'INT', ctaLabel: '练音程速读 →' },
    keyboardStartMidi: 60,
    keyboardWhiteCount: 8,
    initialHighlightMidis: [60, 67],
    staffPreview: {
      mode: 'treble',
      notes: [
        { pitches: [makePitch('C', 4), makePitch('D', 4)], duration: 'half', label: '二度·级进' },
        { pitches: [makePitch('C', 4), makePitch('E', 4)], duration: 'half', label: '三度·跳进' },
        { pitches: [makePitch('C', 4), makePitch('G', 4)], duration: 'half', label: '五度' },
        { pitches: [makePitch('C', 4), makePitch('C', 5)], duration: 'half', label: '八度' },
      ],
    },
    demoActions: [
      {
        id: 'int-2nd',
        label: '级进 · 二度 (C→D)',
        hint: '线到间紧挨着走一步，最顺滑的邻键距离。',
        highlightMidis: [60, 62],
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.45, velocity: 0.74 },
          { midis: [62], offsetSec: 0.42, durationSec: 0.55, velocity: 0.78 },
        ],
      },
      {
        id: 'int-3rd',
        label: '跳进 · 三度 (C→E)',
        hint: '线到线隔开一个白键，听起来协和悦耳。',
        highlightMidis: [60, 64],
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.42, velocity: 0.74 },
          { midis: [64], offsetSec: 0.4, durationSec: 0.45, velocity: 0.78 },
          { midis: [60, 64], offsetSec: 0.92, durationSec: 0.85, velocity: 0.78 },
        ],
      },
      {
        id: 'int-5th',
        label: '五度 (C→G)',
        hint: '右手 1 指到 5 指自然张开，空灵稳定的纯五度。',
        highlightMidis: [60, 67],
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.42, velocity: 0.74 },
          { midis: [67], offsetSec: 0.4, durationSec: 0.45, velocity: 0.78 },
          { midis: [60, 67], offsetSec: 0.92, durationSec: 0.85, velocity: 0.8 },
        ],
      },
      {
        id: 'int-8th',
        label: '八度 (C4→C5)',
        hint: '同名音跨一整轮，合奏时融成同一个音的丰满感。',
        highlightMidis: [60, 72],
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.42, velocity: 0.74 },
          { midis: [72], offsetSec: 0.4, durationSec: 0.45, velocity: 0.78 },
          { midis: [60, 72], offsetSec: 0.92, durationSec: 0.9, velocity: 0.8 },
        ],
      },
    ],
  },
  {
    id: 'major-minor-mood',
    badge: '第 8 课',
    stageGroup: 'ear',
    tier: 'advanced',
    title: '大小调的情绪密码',
    subtitle: '一听分清阳光明亮的大调与温柔内敛的小调',
    payoff: '一听就分清曲子明亮或温柔',
    brief:
      '同样从 C 出发，大调三音明亮开朗，充满阳光感；只要把第三音降半音变成小调，情绪立刻转为柔和内敛。',
    summary:
      '音乐里明快与深情的情绪差别，往往只隔着一个半音。大调（Major）色彩明亮开朗、稳重大方；小调（Minor）把关键第三音降低半音，声音立刻变得柔和内敛、略带故事感。先用耳朵抓第一直觉，很快就能听辨大小调。',
    keyPoints: [
      '大调（Major）：明亮、阳光、开阔，如 C 大调主干音 C-E-G，常见于欢快旋律。',
      '小调（Minor）：柔和、内敛、抒情，如 C 小调 C-Eb-G 或 A 小调 A-C-E，常见于慢板叙事曲。',
      '关键分水岭就在第三音：把 E 往左降半音到 Eb，明朗瞬间变温柔。',
    ],
    tryPrompt: '点下方大小调对比示范，凭直觉听出情绪切换',
    trySuccessText: '耳朵抓到情绪密码了！去练耳挑战听辨',
    bridge: { tab: 'ear', targetId: 'quality', ctaLabel: '去练耳听辨 →' },
    toolLink: { toolId: 'scales', label: '音阶表' },
    keyboardStartMidi: 60,
    keyboardWhiteCount: 8,
    initialHighlightMidis: [60, 64, 67],
    demoActions: [
      {
        id: 'mood-major',
        label: '听 C 大调（明亮开朗）',
        hint: 'C-D-E-F-G 上行加 C-E-G 和弦，阳光通透。',
        highlightMidis: [60, 64, 67],
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.28, velocity: 0.74 },
          { midis: [62], offsetSec: 0.25, durationSec: 0.28, velocity: 0.72 },
          { midis: [64], offsetSec: 0.5, durationSec: 0.28, velocity: 0.76 },
          { midis: [65], offsetSec: 0.75, durationSec: 0.28, velocity: 0.74 },
          { midis: [67], offsetSec: 1.0, durationSec: 0.35, velocity: 0.78 },
          { midis: [60, 64, 67], offsetSec: 1.42, durationSec: 1.0, velocity: 0.8 },
        ],
      },
      {
        id: 'mood-minor',
        label: '听 C 小调（柔和内敛）',
        hint: '把 E 降半音成 Eb：C-D-Eb-F-G 加 C-Eb-G，立刻温柔深情。',
        highlightMidis: [60, 63, 67],
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.28, velocity: 0.72 },
          { midis: [62], offsetSec: 0.25, durationSec: 0.28, velocity: 0.7 },
          { midis: [63], offsetSec: 0.5, durationSec: 0.32, velocity: 0.76 },
          { midis: [65], offsetSec: 0.75, durationSec: 0.28, velocity: 0.72 },
          { midis: [67], offsetSec: 1.0, durationSec: 0.35, velocity: 0.76 },
          { midis: [60, 63, 67], offsetSec: 1.42, durationSec: 1.0, velocity: 0.78 },
        ],
      },
      {
        id: 'mood-ab',
        label: 'A/B 对比（大 → 小）',
        hint: '先听明亮 C 大三，停半秒再听柔和 C 小三，感受三音一降。',
        highlightMidis: [60, 63, 64, 67],
        steps: [
          { midis: [60, 64, 67], offsetSec: 0, durationSec: 0.85, velocity: 0.8 },
          { midis: [60, 63, 67], offsetSec: 1.05, durationSec: 1.0, velocity: 0.78 },
        ],
      },
    ],
  },
  {
    id: 'triads-basics',
    badge: '第 9 课',
    stageGroup: 'ear',
    tier: 'advanced',
    title: '三和弦怎么搭起来',
    subtitle: '隔音叠三音，大三明亮、小三柔和',
    payoff: '左手搭出和弦，弹出流行歌伴奏',
    brief:
      '隔一个白键叠起根音、三音、五音就是三和弦。大三和弦 4+3 半音明亮饱满，小三和弦 3+4 半音柔和抒情。',
    summary:
      '三和弦是钢琴伴奏的核心积木：在谱上呈整齐的「线-线-线」或「间-间-间」叠罗汉，在白键上则是隔一个按一个（根-三-五音）。按半音结构分，大三和弦是 4+3 半音（明亮），小三和弦是 3+4 半音（柔和）。',
    keyPoints: [
      '白键快搭：定好根音后「隔一键叠两个」，如 C-E-G 就是最常用的 C 大三和弦。',
      '大三和弦 = 4+3 半音（如 C、F、G），明亮饱满；小三和弦 = 3+4 半音（如 Dm、Em、Am），柔和抒情。',
      '掌握 C、G、Am、F 四个三和弦，就能弹唱上百首经典流行歌曲的伴奏！',
    ],
    tryPrompt: '按下 C、E 或 G 任一键，听听大三和弦骨架音',
    tryTargetMidis: [60, 64, 67],
    trySuccessText: '三和弦积木拼好了！去识谱练柱式和弦',
    bridge: { tab: 'sight', targetId: 'CHD', ctaLabel: '练三和弦谱 →' },
    toolLink: { toolId: 'chords', label: '和弦库' },
    keyboardStartMidi: 60,
    keyboardWhiteCount: 8,
    initialHighlightMidis: [60, 64, 67],
    staffPreview: {
      mode: 'treble',
      notes: [
        { pitches: [makePitch('C', 4), makePitch('E', 4), makePitch('G', 4)], duration: 'half', label: 'C 大三' },
        { pitches: [makePitch('D', 4), makePitch('F', 4), makePitch('A', 4)], duration: 'half', label: 'Dm 小三' },
        { pitches: [makePitch('E', 4), makePitch('G', 4), makePitch('B', 4)], duration: 'half', label: 'Em 小三' },
        { pitches: [makePitch('F', 4), makePitch('A', 4), makePitch('C', 5)], duration: 'half', label: 'F 大三' },
      ],
    },
    demoActions: [
      {
        id: 'triad-c-major',
        label: '大三 C（4+3 明亮）',
        hint: '根音 C + 三音 E + 五音 G，隔一键叠三音。',
        highlightMidis: [60, 64, 67],
        steps: [
          { midis: [60], offsetSec: 0, durationSec: 0.35, velocity: 0.74 },
          { midis: [64], offsetSec: 0.28, durationSec: 0.35, velocity: 0.74 },
          { midis: [67], offsetSec: 0.56, durationSec: 0.35, velocity: 0.76 },
          { midis: [60, 64, 67], offsetSec: 0.95, durationSec: 1.0, velocity: 0.8 },
        ],
      },
      {
        id: 'triad-d-minor',
        label: '小三 Dm（3+4 柔和）',
        hint: '根音 D + 三音 F + 五音 A，同样隔一键，色彩更柔和。',
        highlightMidis: [62, 65, 69],
        steps: [
          { midis: [62], offsetSec: 0, durationSec: 0.35, velocity: 0.72 },
          { midis: [65], offsetSec: 0.28, durationSec: 0.35, velocity: 0.72 },
          { midis: [69], offsetSec: 0.56, durationSec: 0.35, velocity: 0.74 },
          { midis: [62, 65, 69], offsetSec: 0.95, durationSec: 1.0, velocity: 0.78 },
        ],
      },
      {
        id: 'triad-pop-4',
        label: '听流行四和弦 C-G-Am-F',
        hint: '经典卡农/流行伴奏骨架，感受大三与小三交替流动。',
        highlightMidis: [60, 64, 67],
        steps: [
          { midis: [60, 64, 67], offsetSec: 0, durationSec: 0.65, velocity: 0.78 },
          { midis: [62, 67, 71], offsetSec: 0.72, durationSec: 0.65, velocity: 0.76 },
          { midis: [60, 64, 69], offsetSec: 1.44, durationSec: 0.65, velocity: 0.76 },
          { midis: [60, 65, 69], offsetSec: 2.16, durationSec: 0.85, velocity: 0.78 },
        ],
      },
    ],
  },
];

export function getTheoryCardById(id: string): TheoryCard | undefined {
  return THEORY_CARDS.find((c) => c.id === id);
}
