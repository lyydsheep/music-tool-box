import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import {
  THEORY_CARDS,
  TheoryCardId,
  TheoryDemoAction,
} from '../../core/catalog/theoryCards';
import {
  BEGINNER_CHORDS,
  BEGINNER_SCALES,
  InversionIndex,
  POP_PROGRESSIONS,
  getChordById,
  getChordPitches,
} from '../../core/catalog/chordsAndScales';
import {
  MUSIC_SYMBOLS,
  MusicSymbolItem,
  SymbolCategory,
} from '../../core/catalog/symbols';
import { KeyRect } from '../../core/engraving/keyboardLayout';
import { CIRCLE_OF_FIFTHS_ORDER, KEY_SIGNATURES, KeySignatureId } from '../../core/music/keys';
import { Letter, isBlackKeyMidi, pitchFromMidi } from '../../core/music/pitch';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { UserPreferences } from '../../adapters/preferences';
import { CircleOfFifthsView } from '../components/CircleOfFifthsView';
import {
  ActionBar,
  ActionButton,
  LowerHardwareDeck,
  ScreenWell,
} from '../components/HandheldShell';
import { IconPlay, IconRecord, IconStop, IconVolumeOn } from '../components/Icons';
import {
  BlackGroupDiagram,
  PixelProgressBar,
  RegisterMiniMap,
} from '../components/LcdWidgets';
import { PianoKeyboard } from '../components/PianoKeyboard';
import { StaffView } from '../components/StaffView';

export interface TheoryToolboxPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onOpenTheoryCard?: (cardId: string) => void;
  onNavigate?: (target: { tab: 'sight' | 'rhythm' | 'ear' | 'theory'; targetId?: string }) => void;
  onActiveGuideChange?: (cardId: TheoryCardId) => void;
  initialStageId?: string;
  initialSubTab?: string;
  navNonce?: number;
  shutterTick?: number;
}

type ActiveMode = 'lessons' | 'toolbox';
type ToolId = 'piano' | 'symbols' | 'scales' | 'chords' | 'cof';
type PianoViewMode = 'c3' | 'c4' | 'dual';

interface RecordedNote {
  midi: number;
  deltaMs: number;
  durationMs: number;
}

interface LiveStaffEntry {
  midis: number[];
  clef: 'treble' | 'bass';
  timestampMs: number;
}

const TOOL_META: Readonly<
  Record<
    ToolId,
    {
      title: string;
      subtitle: string;
      advanced: boolean;
      guideCardId: TheoryCardId;
    }
  >
> = {
  piano: {
    title: '随身小琴',
    subtitle: '自由试弹 · 同步记谱',
    advanced: false,
    guideCardId: 'keyboard-groups',
  },
  symbols: {
    title: '记号速查',
    subtitle: '13 项符号 · 整行试听',
    advanced: false,
    guideCardId: 'time-dynamics',
  },
  scales: {
    title: '音阶指法',
    subtitle: '5 组指法 · 转指提示',
    advanced: true,
    guideCardId: 'major-minor-mood',
  },
  chords: {
    title: '和弦库',
    subtitle: '9 三和弦 · 流行进行',
    advanced: true,
    guideCardId: 'triads-basics',
  },
  cof: {
    title: '五度圈',
    subtitle: '12 调性 · 顺阶和弦',
    advanced: true,
    guideCardId: 'accidentals',
  },
};

const DEMO_CHIP_LABELS: Readonly<Record<string, string>> = {
  'val-whole': '全音符 4拍',
  'val-dotted-half': '附点 3拍',
  'val-half': '二分 2拍',
  'val-quarter': '四分 1拍',
  'val-eighth': '八分 半拍',
  'meter-44': '4/4 律动',
  'meter-34': '3/4 圆舞曲',
  'dyn-contrast': '弱 p vs 强 f',
  'mood-major': 'C 大调 · 明亮',
  'mood-minor': 'C 小调 · 柔和',
  'mood-ab': 'A/B 对比（大 → 小）',
};

const SCALE_SHORT_LABELS: Readonly<Record<string, string>> = {
  'C-major': 'C',
  'G-major': 'G',
  'D-major': 'D',
  'F-major': 'F',
  'A-minor': 'Am',
};

const INVERSION_SHORT_LABELS: readonly string[] = ['原位', '一转', '二转'];

const SYMBOL_SHORT_CATS: ReadonlyArray<{ id: 'all' | SymbolCategory; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'dynamics', label: '力度' },
  { id: 'articulation', label: '奏法' },
  { id: 'repeat-pedal', label: '反复' },
];

const PROG_SHORT_LABELS: Readonly<Record<string, string>> = {
  'pop-1564': '万能 1-5-6-4',
  'pop-1645': '抒情 1-6-4-5',
  'pop-4536': '黄金 4-5-3-6',
  'pop-6415': '燃曲 6-4-1-5',
};

function isToolId(value: string | undefined): value is ToolId {
  return (
    value === 'piano' ||
    value === 'symbols' ||
    value === 'scales' ||
    value === 'chords' ||
    value === 'cof'
  );
}

function resolveMiniPianoClef(mode: PianoViewMode, midi: number): 'treble' | 'bass' {
  if (mode === 'c3') return 'bass';
  if (mode === 'dual') return midi < 60 ? 'bass' : 'treble';
  return 'treble';
}

function isMidiSafeForStaffMode(mode: 'treble' | 'bass' | 'grand', midi: number): boolean {
  if (mode === 'bass') return midi <= 64;
  if (mode === 'treble') return midi >= 55;
  return true;
}

function getChordIntervalRecipe(quality: 'major' | 'minor' | 'diminished'): {
  qualityZh: string;
  formulaZh: string;
} {
  if (quality === 'minor') {
    return {
      qualityZh: '小三和弦',
      formulaZh: '根音+小三(3半音)+纯五(7半音)',
    };
  }
  if (quality === 'diminished') {
    return {
      qualityZh: '减三和弦',
      formulaZh: '根音+小三(3半音)+减五(6半音)',
    };
  }
  return {
    qualityZh: '大三和弦',
    formulaZh: '根音+大三(4半音)+纯五(7半音)',
  };
}

function computeChordKeyboardStartMidi(midis: readonly number[]): number {
  if (midis.length === 0) return 60;
  const minMidi = Math.min(...midis);
  const maxMidi = Math.max(...midis);
  if (minMidi >= 60 && maxMidi <= 72) return 60;
  return isBlackKeyMidi(minMidi) ? minMidi - 1 : minMidi;
}

export function TheoryToolboxPage(props: TheoryToolboxPageProps) {
  // --- Top-level 2-segment navigation (Day-0 default: Lesson 1 inline) ---
  const [activeMode, setActiveMode] = useState<ActiveMode>('lessons');
  const [activeTool, setActiveTool] = useState<ToolId | null>(null);
  const [selectedCardIdx, setSelectedCardIdx] = useState<number>(0);
  const [lessonDirectoryOpen, setLessonDirectoryOpen] = useState<boolean>(false);
  const [dirAdvExpanded, setDirAdvExpanded] = useState<boolean>(false);
  const [advExpanded, setAdvExpanded] = useState<boolean>(false);
  const [winFlashTick, setWinFlashTick] = useState<number>(0);

  // --- Inline Lesson interactive state ---
  const [lastHitLetter, setLastHitLetter] = useState<Letter | null>(null);
  const [lessonHighlightMidis, setLessonHighlightMidis] = useState<number[]>([]);
  const [activeDemoId, setActiveDemoId] = useState<string | null>(null);
  const [lessonDemoHint, setLessonDemoHint] = useState<string>('');
  const [demoCycleIdx, setDemoCycleIdx] = useState<number>(0);
  const lessonTimersRef = useRef<number[]>([]);

  // --- Scales state ---
  const [scaleIdx, setScaleIdx] = useState<number>(0);
  const [hand, setHand] = useState<'right' | 'left'>('right');
  const [speed, setSpeed] = useState<'slow' | 'medium'>('slow');
  const [scalePlayingIdx, setScalePlayingIdx] = useState<number | null>(null);
  const [isScalePlaying, setIsScalePlaying] = useState<boolean>(false);
  const scaleTimersRef = useRef<number[]>([]);

  // --- Chords & Progressions state ---
  const [chordIdx, setChordIdx] = useState<number>(0);
  const [inversion, setInversion] = useState<InversionIndex>(0);
  const [soundingChordMidis, setSoundingChordMidis] = useState<number[]>([]);
  const [playingProgIdx, setPlayingProgIdx] = useState<number | null>(null);
  const [progStepIdx, setProgStepIdx] = useState<number | null>(null);
  const [progHighlightMidis, setProgHighlightMidis] = useState<number[]>([]);
  const chordTimersRef = useRef<number[]>([]);

  // --- Symbols state ---
  const [symbolCat, setSymbolCat] = useState<'all' | SymbolCategory>('all');
  const [selectedSymbolIdx, setSelectedSymbolIdx] = useState<number>(0);
  const [playingSymbolId, setPlayingSymbolId] = useState<string | null>(null);
  const [symbolActiveMidis, setSymbolActiveMidis] = useState<number[]>([]);
  const symbolCancelRef = useRef<(() => void) | null>(null);
  const symbolTimersRef = useRef<number[]>([]);

  // --- Circle of Fifths state ---
  const [cofKey, setCofKey] = useState<KeySignatureId>('C');
  const [cofActiveMidis, setCofActiveMidis] = useState<number[]>(
    () => KEY_SIGNATURES.C.diatonicChords[0]?.midis ?? [60, 64, 67],
  );
  const [cofPreferFlat, setCofPreferFlat] = useState<boolean>(false);

  // --- Mini Piano & Recorder state ---
  const [pianoViewMode, setPianoViewMode] = useState<PianoViewMode>('c4');
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isReplaying, setIsReplaying] = useState<boolean>(false);
  const [recorded, setRecorded] = useState<RecordedNote[]>([]);
  const [recentPianoEntries, setRecentPianoEntries] = useState<LiveStaffEntry[]>([]);
  const [replayMidis, setReplayMidis] = useState<number[]>([]);
  const [lastPianoLabel, setLastPianoLabel] = useState<string>('待机 · 轻触琴键');

  const isRecordingRef = useRef(false);
  const recordOriginMsRef = useRef<number | null>(null);
  const nextNoteIndexRef = useRef<number>(0);
  const activePressRef = useRef<Map<number, { startMs: number; noteIndex: number }>>(new Map());
  const replayTimersRef = useRef<number[]>([]);

  // --- Cleanup helpers ---
  const stopLessonDemo = useCallback(() => {
    for (const id of lessonTimersRef.current) window.clearTimeout(id);
    lessonTimersRef.current = [];
    setActiveDemoId(null);
    setLessonHighlightMidis([]);
  }, []);

  const stopScalePlayback = useCallback(() => {
    for (const id of scaleTimersRef.current) window.clearTimeout(id);
    scaleTimersRef.current = [];
    setIsScalePlaying(false);
    setScalePlayingIdx(null);
  }, []);

  const stopChordPlayback = useCallback(() => {
    for (const id of chordTimersRef.current) window.clearTimeout(id);
    chordTimersRef.current = [];
    setPlayingProgIdx(null);
    setProgStepIdx(null);
    setProgHighlightMidis([]);
    setSoundingChordMidis([]);
  }, []);

  const stopSymbolPlayback = useCallback(() => {
    symbolCancelRef.current?.();
    symbolCancelRef.current = null;
    for (const id of symbolTimersRef.current) window.clearTimeout(id);
    symbolTimersRef.current = [];
    setPlayingSymbolId(null);
    setSymbolActiveMidis([]);
  }, []);

  const stopPianoReplay = useCallback(() => {
    for (const id of replayTimersRef.current) window.clearTimeout(id);
    replayTimersRef.current = [];
    setIsReplaying(false);
    setReplayMidis([]);
  }, []);

  const stopAllPlayback = useCallback(() => {
    stopLessonDemo();
    stopScalePlayback();
    stopChordPlayback();
    stopSymbolPlayback();
    stopPianoReplay();
    if (isRecordingRef.current) {
      setLastPianoLabel('录音已停止');
    }
    isRecordingRef.current = false;
    setIsRecording(false);
    activePressRef.current.clear();
    recordOriginMsRef.current = null;
  }, [
    stopLessonDemo,
    stopScalePlayback,
    stopChordPlayback,
    stopSymbolPlayback,
    stopPianoReplay,
  ]);

  useEffect(() => {
    return () => stopAllPlayback();
  }, [stopAllPlayback]);

  useEffect(() => {
    stopScalePlayback();
  }, [scaleIdx, hand, speed, stopScalePlayback]);

  // --- Respond to cross-tab deep navigation (initialSubTab / navNonce) ---
  useEffect(() => {
    if (!props.initialSubTab) return;
    stopAllPlayback();
    if (isToolId(props.initialSubTab)) {
      setActiveMode('toolbox');
      setActiveTool(props.initialSubTab);
      setLessonDirectoryOpen(false);
      return;
    }
    if (props.initialSubTab === 'toolbox') {
      setActiveMode('toolbox');
      setActiveTool(null);
      setLessonDirectoryOpen(false);
      return;
    }
    const cardIdx = THEORY_CARDS.findIndex((c) => c.id === props.initialSubTab);
    if (cardIdx !== -1) {
      setActiveMode('lessons');
      setActiveTool(null);
      setSelectedCardIdx(cardIdx);
      setLessonDirectoryOpen(false);
    }
  }, [props.initialSubTab, props.navNonce, stopAllPlayback]);

  // --- Derived values ---
  const activeCard = THEORY_CARDS[selectedCardIdx] ?? THEORY_CARDS[0]!;
  const completedCount = THEORY_CARDS.filter((card) =>
    props.prefs.completedLessonIds.includes(card.id),
  ).length;
  const isActiveLessonCompleted = props.prefs.completedLessonIds.includes(activeCard.id);
  const isLastLesson = selectedCardIdx >= THEORY_CARDS.length - 1;

  // --- Sync active contextual guide card to App header "原理" button ---
  const onActiveGuideChangeRef = useRef(props.onActiveGuideChange);
  onActiveGuideChangeRef.current = props.onActiveGuideChange;
  useEffect(() => {
    const nextGuide: TheoryCardId =
      activeMode === 'toolbox' && activeTool !== null
        ? TOOL_META[activeTool].guideCardId
        : activeCard.id;
    onActiveGuideChangeRef.current?.(nextGuide);
  }, [activeMode, activeTool, activeCard.id]);

  // Reset per-lesson transient demo UI on lesson switch
  useEffect(() => {
    stopLessonDemo();
    setLastHitLetter(null);
    setLessonDemoHint('');
    setDemoCycleIdx(0);
  }, [selectedCardIdx, stopLessonDemo]);

  // --- Derived: Scales ---
  const scale = BEGINNER_SCALES[scaleIdx] ?? BEGINNER_SCALES[0]!;
  const scalePitches = hand === 'right' ? scale.pitches : scale.lhPitches;
  const scaleFingerings = hand === 'right' ? scale.rhFingerings : scale.lhFingerings;
  const scaleTurnIndex = hand === 'right' ? scale.rhTurnIndex : scale.lhTurnIndex;
  const scaleTurnTip = hand === 'right' ? scale.rhTurnTip : scale.lhTurnTip;
  const scalePreferFlat =
    scalePitches.some((p) => p.accidental < 0) || KEY_SIGNATURES[scale.keySignature].fifths < 0;
  const scaleFingerLabels: Record<number, string> = {};
  scalePitches.forEach((p, idx) => {
    scaleFingerLabels[p.midi] = scaleFingerings[idx] ?? '';
  });
  const activeScaleMidi = scalePlayingIdx !== null ? scalePitches[scalePlayingIdx]?.midi : undefined;
  const turnScaleMidi = scalePitches[scaleTurnIndex]?.midi;
  const isAtTurnPoint = scalePlayingIdx === scaleTurnIndex;

  // --- Derived: Chords ---
  const chord = BEGINNER_CHORDS[chordIdx] ?? BEGINNER_CHORDS[0]!;
  const chordPitches = getChordPitches(chord, inversion);
  const chordMidis = chordPitches.map((p) => p.midi);
  const chordPreferFlat = chordPitches.some((p) => p.accidental < 0) || chord.id === 'F';
  const activeProgChord =
    playingProgIdx !== null && progStepIdx !== null
      ? getChordById(POP_PROGRESSIONS[playingProgIdx]?.chordIds[progStepIdx] ?? '')
      : undefined;
  const activeChordDisplay = activeProgChord ?? chord;
  const activeChordPitchesDisplay = activeProgChord
    ? getChordPitches(activeProgChord, 0)
    : chordPitches;
  const activeChordInvDisplay: InversionIndex = activeProgChord ? 0 : inversion;
  const activeChordDotMidis =
    playingProgIdx !== null && progHighlightMidis.length > 0 ? progHighlightMidis : chordMidis;
  const chordKeybedPreferFlat = activeProgChord
    ? getChordPitches(activeProgChord, 0).some((p) => p.accidental < 0) ||
      activeProgChord.id === 'F'
    : chordPreferFlat;
  const chordRecipe = getChordIntervalRecipe(activeChordDisplay.quality);
  const activeChordRootNotesLabel = activeChordDisplay.inversions[0]
    .map((p) => p.label)
    .join(' · ');

  // --- Derived: Mini Piano ---
  const pianoStaffMode =
    pianoViewMode === 'c3' ? 'bass' : pianoViewMode === 'dual' ? 'grand' : 'treble';
  const staffEchoEntries = recentPianoEntries
    .map((entry) => ({
      ...entry,
      midis: entry.midis.filter((m) => isMidiSafeForStaffMode(pianoStaffMode, m)),
    }))
    .filter((entry) => entry.midis.length > 0)
    .slice(-5);
  const staffEchoMidis = staffEchoEntries.flatMap((entry) => entry.midis);
  const latestStaffEntryMidis =
    staffEchoEntries.length > 0 ? staffEchoEntries[staffEchoEntries.length - 1]!.midis : [];
  const pianoStaffNotes = staffEchoEntries.map((entry, idx) => {
    const pitches = entry.midis.map((midi) => pitchFromMidi(midi));
    const isLatest = idx === staffEchoEntries.length - 1;
    const noteClef: 'treble' | 'bass' =
      pianoStaffMode === 'bass'
        ? 'bass'
        : pianoStaffMode === 'grand'
          ? entry.clef
          : 'treble';
    const noteLabel =
      pitches.length === 1
        ? pitches[0]!.name
        : pitches.length <= 3
          ? pitches.map((p) => p.label).join('·')
          : `${pitches[0]!.label}+${pitches.length - 1}`;
    return {
      pitches,
      clef: noteClef,
      duration: 'quarter' as const,
      highlight: (isLatest ? 'active' : 'default') as 'active' | 'default',
      label: noteLabel,
    };
  });

  // --- Derived: Symbols ---
  const visibleSymbols =
    symbolCat === 'all'
      ? MUSIC_SYMBOLS
      : MUSIC_SYMBOLS.filter((s) => s.category === symbolCat);
  const clampedSymbolIdx = Math.min(selectedSymbolIdx, Math.max(0, visibleSymbols.length - 1));

  // --- Handlers: Lesson micro-win & demos ---
  const markLessonCompleted = useCallback(
    (cardId: TheoryCardId) => {
      const alreadyCompleted = props.prefs.completedLessonIds.includes(cardId);
      const alreadySeen = props.prefs.seenIntroIds.includes(cardId);
      if (!alreadyCompleted) {
        setWinFlashTick((t) => t + 1);
        audioEngine.playClearChime();
        triggerHaptic('success');
      }
      if (!alreadyCompleted || !alreadySeen) {
        props.onUpdatePrefs({
          completedLessonIds: alreadyCompleted
            ? props.prefs.completedLessonIds
            : [...props.prefs.completedLessonIds, cardId],
          seenIntroIds: alreadySeen
            ? props.prefs.seenIntroIds
            : [...props.prefs.seenIntroIds, cardId],
        });
      }
    },
    [props.prefs.completedLessonIds, props.prefs.seenIntroIds, props.onUpdatePrefs],
  );

  const runLessonDemoAction = useCallback(
    (action: TheoryDemoAction, completeOnRun: boolean) => {
      stopLessonDemo();
      audioEngine.unlock();
      triggerHaptic('tap');
      setActiveDemoId(action.id);
      setLessonDemoHint(action.hint);
      if (action.highlightMidis) {
        setLessonHighlightMidis([...action.highlightMidis]);
      }

      if (completeOnRun) {
        markLessonCompleted(activeCard.id);
      }

      let maxEndMs = 450;
      for (const step of action.steps) {
        const delayMs = Math.max(0, Math.round(step.offsetSec * 1000));
        const endMs = delayMs + Math.round(step.durationSec * 1000) + 120;
        if (endMs > maxEndMs) maxEndMs = endMs;

        const id = window.setTimeout(() => {
          if (step.clickAccent) {
            audioEngine.playClick(step.clickAccent);
          }
          if (step.midis.length > 0) {
            if (step.midis.length === 1) {
              const m = step.midis[0]!;
              audioEngine.playNote(m, {
                durationSec: step.durationSec,
                velocity: step.velocity ?? 0.76,
              });
              if (!isBlackKeyMidi(m)) {
                setLastHitLetter(pitchFromMidi(m).letter);
              }
            } else {
              audioEngine.playChord(step.midis, {
                durationSec: step.durationSec,
                velocity: step.velocity ?? 0.76,
              });
            }
            setLessonHighlightMidis([...step.midis]);
          }
        }, delayMs);
        lessonTimersRef.current.push(id);
      }

      const doneId = window.setTimeout(() => {
        setActiveDemoId(null);
        setLessonHighlightMidis([]);
      }, maxEndMs);
      lessonTimersRef.current.push(doneId);
    },
    [activeCard.id, markLessonCompleted, stopLessonDemo],
  );

  const handlePlayPrimaryLessonDemo = () => {
    const actions = activeCard.demoActions;
    if (actions.length === 0) return;
    const action = actions[demoCycleIdx % actions.length] ?? actions[0]!;
    setDemoCycleIdx((i) => (i + 1) % actions.length);
    const hasKeyboardTargets =
      activeCard.tryTargetMidis !== undefined && activeCard.tryTargetMidis.length > 0;
    runLessonDemoAction(action, !hasKeyboardTargets);
  };

  const handleSelectLesson = (idx: number) => {
    stopAllPlayback();
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    setSelectedCardIdx(idx);
    setLessonDirectoryOpen(false);
    setActiveMode('lessons');
    setActiveTool(null);
  };

  const handleNextLesson = () => {
    stopLessonDemo();
    setLessonDirectoryOpen(false);
    setSelectedCardIdx((i) => Math.min(THEORY_CARDS.length - 1, i + 1));
  };

  const handleSwitchMode = (nextMode: ActiveMode) => {
    if (nextMode === activeMode && activeTool === null && !lessonDirectoryOpen) return;
    stopAllPlayback();
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    setActiveMode(nextMode);
    setActiveTool(null);
    setLessonDirectoryOpen(false);
  };

  const handleOpenTool = (toolId: ToolId) => {
    stopAllPlayback();
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    setActiveMode('toolbox');
    setActiveTool(toolId);
    setLessonDirectoryOpen(false);
  };

  const handleBackToToolbox = () => {
    stopAllPlayback();
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    setActiveMode('toolbox');
    setActiveTool(null);
  };

  // --- Handlers: Scales ---
  const handlePlayScale = () => {
    if (isScalePlaying) {
      stopScalePlayback();
      return;
    }
    audioEngine.unlock();
    triggerHaptic('tap');
    setIsScalePlaying(true);
    const stepMs = speed === 'slow' ? 580 : 350;

    scalePitches.forEach((p, idx) => {
      const id = window.setTimeout(() => {
        setScalePlayingIdx(idx);
        audioEngine.playNote(p.midi, {
          durationSec: (stepMs / 1000) * 1.05,
          velocity: idx === scaleTurnIndex ? 0.88 : 0.74,
        });
      }, idx * stepMs);
      scaleTimersRef.current.push(id);
    });

    const endId = window.setTimeout(() => {
      setIsScalePlaying(false);
      setScalePlayingIdx(null);
    }, scalePitches.length * stepMs + 220);
    scaleTimersRef.current.push(endId);
  };

  // --- Handlers: Chords ---
  const playCurrentChord = (arpeggiateMs = 0, targetChord = chord, targetInv = inversion) => {
    stopChordPlayback();
    const pitches = getChordPitches(targetChord, targetInv);
    const midis = pitches.map((p) => p.midi);
    audioEngine.unlock();
    triggerHaptic('tap');
    setSoundingChordMidis(midis);
    audioEngine.playChord(midis, { arpeggiateMs, durationSec: 1.05, velocity: 0.76 });
    const clearId = window.setTimeout(() => setSoundingChordMidis([]), 720 + arpeggiateMs * 2);
    chordTimersRef.current.push(clearId);
  };

  const handleSelectChord = (idx: number) => {
    const next = BEGINNER_CHORDS[idx];
    if (!next) return;
    setChordIdx(idx);
    playCurrentChord(0, next, inversion);
  };

  const handleSelectInversion = (inv: InversionIndex) => {
    setInversion(inv);
    playCurrentChord(0, chord, inv);
  };

  const handlePlayProgression = (progIdx: number) => {
    if (playingProgIdx === progIdx) {
      stopChordPlayback();
      return;
    }
    stopChordPlayback();
    const prog = POP_PROGRESSIONS[progIdx];
    if (!prog) return;
    audioEngine.unlock();
    triggerHaptic('tap');
    setPlayingProgIdx(progIdx);

    const stepMs = 780;
    prog.chordIds.forEach((cid, step) => {
      const id = window.setTimeout(() => {
        const spec = getChordById(cid);
        if (!spec) return;
        const midis = getChordPitches(spec, 0).map((p) => p.midi);
        setProgStepIdx(step);
        setProgHighlightMidis(midis);
        setSoundingChordMidis(midis);
        audioEngine.playChord(midis, { durationSec: 0.74, velocity: 0.74 });
      }, step * stepMs);
      chordTimersRef.current.push(id);
    });

    const endId = window.setTimeout(() => {
      setPlayingProgIdx(null);
      setProgStepIdx(null);
      setProgHighlightMidis([]);
      setSoundingChordMidis([]);
    }, prog.chordIds.length * stepMs + 200);
    chordTimersRef.current.push(endId);
  };

  // --- Handlers: Symbols ---
  const handlePlaySymbol = (item: MusicSymbolItem, idxInList?: number) => {
    stopSymbolPlayback();
    if (idxInList !== undefined) setSelectedSymbolIdx(idxInList);
    audioEngine.unlock();
    triggerHaptic('tap');
    setPlayingSymbolId(item.id);
    symbolCancelRef.current = audioEngine.playSequence(item.demoEvents);

    item.demoEvents.forEach((ev) => {
      const onId = window.setTimeout(() => {
        setSymbolActiveMidis(ev.midis);
      }, Math.round(ev.offsetSec * 1000));
      symbolTimersRef.current.push(onId);
    });

    const totalMs =
      Math.max(...item.demoEvents.map((e) => (e.offsetSec + e.durationSec) * 1000), 550) + 120;
    const endId = window.setTimeout(() => {
      setPlayingSymbolId(null);
      setSymbolActiveMidis([]);
    }, totalMs);
    symbolTimersRef.current.push(endId);
  };

  const handlePlaySymbolContrast = () => {
    const pair: [string, string] =
      symbolCat === 'articulation'
        ? ['legato', 'staccato']
        : symbolCat === 'repeat-pedal'
          ? ['repeat', 'pedal']
          : ['p', 'f'];
    const first = MUSIC_SYMBOLS.find((s) => s.id === pair[0]);
    const second = MUSIC_SYMBOLS.find((s) => s.id === pair[1]);
    if (!first || !second) {
      const fallback = visibleSymbols[clampedSymbolIdx];
      if (fallback) handlePlaySymbol(fallback);
      return;
    }
    stopSymbolPlayback();
    audioEngine.unlock();
    triggerHaptic('tap');
    setPlayingSymbolId(first.id);
    const firstEndSec =
      Math.max(...first.demoEvents.map((e) => e.offsetSec + e.durationSec), 0.9) + 0.3;
    const merged = [
      ...first.demoEvents,
      ...second.demoEvents.map((e) => ({ ...e, offsetSec: e.offsetSec + firstEndSec })),
    ];
    symbolCancelRef.current = audioEngine.playSequence(merged);

    first.demoEvents.forEach((ev) => {
      symbolTimersRef.current.push(
        window.setTimeout(() => setSymbolActiveMidis(ev.midis), Math.round(ev.offsetSec * 1000)),
      );
    });
    symbolTimersRef.current.push(
      window.setTimeout(() => setPlayingSymbolId(second.id), Math.round(firstEndSec * 1000)),
    );
    second.demoEvents.forEach((ev) => {
      symbolTimersRef.current.push(
        window.setTimeout(
          () => setSymbolActiveMidis(ev.midis),
          Math.round((firstEndSec + ev.offsetSec) * 1000),
        ),
      );
    });
    const totalMs =
      Math.max(...merged.map((e) => (e.offsetSec + e.durationSec) * 1000), 1000) + 140;
    symbolTimersRef.current.push(
      window.setTimeout(() => {
        setPlayingSymbolId(null);
        setSymbolActiveMidis([]);
      }, totalMs),
    );
  };

  const handleNextSymbol = () => {
    if (visibleSymbols.length === 0) return;
    const nextIdx = (clampedSymbolIdx + 1) % visibleSymbols.length;
    setSelectedSymbolIdx(nextIdx);
    const item = visibleSymbols[nextIdx];
    if (item) handlePlaySymbol(item, nextIdx);
  };

  // --- Handlers: Circle of Fifths ---
  const handleCofActiveMidisChange = useCallback((midis: number[], preferFlat: boolean) => {
    setCofActiveMidis(midis);
    setCofPreferFlat(preferFlat);
  }, []);

  const stepCofKey = (delta: number) => {
    const idx = CIRCLE_OF_FIFTHS_ORDER.indexOf(cofKey);
    const nextIdx =
      (idx + delta + CIRCLE_OF_FIFTHS_ORDER.length) % CIRCLE_OF_FIFTHS_ORDER.length;
    const nextKey = CIRCLE_OF_FIFTHS_ORDER[nextIdx]!;
    setCofKey(nextKey);
    const tonic = KEY_SIGNATURES[nextKey].diatonicChords[0];
    if (tonic) {
      audioEngine.playChord(tonic.midis, { durationSec: 0.85, velocity: 0.72 });
    }
  };

  // --- Handlers: Mini Piano & Recorder ---
  const appendLiveStaffNote = (midi: number, viewMode: PianoViewMode = pianoViewMode) => {
    const now = performance.now();
    const targetClef = resolveMiniPianoClef(viewMode, midi);
    setRecentPianoEntries((prev) => {
      const last = prev[prev.length - 1];
      if (
        last &&
        last.clef === targetClef &&
        now - last.timestampMs <= 85 &&
        !last.midis.includes(midi) &&
        last.midis.length < 4
      ) {
        const mergedMidis = [...last.midis, midi].sort((a, b) => a - b);
        return [...prev.slice(0, -1), { ...last, midis: mergedMidis }];
      }
      return [...prev.slice(-4), { midis: [midi], clef: targetClef, timestampMs: now }];
    });
  };

  const handleChangePianoViewMode = (nextMode: PianoViewMode) => {
    setPianoViewMode(nextMode);
    setRecentPianoEntries([]);
  };

  const handleToggleRecord = () => {
    stopPianoReplay();
    audioEngine.unlock();
    triggerHaptic('tap');
    if (isRecording) {
      isRecordingRef.current = false;
      setIsRecording(false);
      activePressRef.current.clear();
      setLastPianoLabel(`录音完成 · ${recorded.length} 音`);
    } else {
      setRecorded([]);
      setRecentPianoEntries([]);
      recordOriginMsRef.current = null;
      nextNoteIndexRef.current = 0;
      activePressRef.current.clear();
      isRecordingRef.current = true;
      setIsRecording(true);
      setLastPianoLabel('● 正在录音...');
    }
  };

  const handlePianoPress = (midi: number, key: KeyRect) => {
    audioEngine.unlock();
    triggerHaptic('tap');
    audioEngine.playNote(midi, { durationSec: 0.85, velocity: 0.8, mechanicalClick: true });
    setLastPianoLabel(`${key.pitch.name} (${key.pitch.solfegeLabel})`);
    appendLiveStaffNote(midi);

    if (isRecordingRef.current) {
      const now = performance.now();
      if (recordOriginMsRef.current === null) {
        recordOriginMsRef.current = now;
      }
      const deltaMs = Math.max(0, Math.round(now - recordOriginMsRef.current));
      const noteIndex = nextNoteIndexRef.current++;
      activePressRef.current.set(midi, { startMs: now, noteIndex });
      setRecorded((prev) => [...prev, { midi, deltaMs, durationMs: 360 }]);
    }
  };

  const handlePianoRelease = (midi: number) => {
    if (!isRecordingRef.current) return;
    const active = activePressRef.current.get(midi);
    if (!active) return;
    activePressRef.current.delete(midi);
    const heldMs = Math.max(120, Math.min(2400, Math.round(performance.now() - active.startMs)));
    setRecorded((prev) =>
      prev.map((item, idx) => (idx === active.noteIndex ? { ...item, durationMs: heldMs } : item)),
    );
  };

  const handlePianoReplay = () => {
    if (isReplaying) {
      stopPianoReplay();
      return;
    }
    if (recorded.length === 0) return;
    if (isRecording) {
      isRecordingRef.current = false;
      setIsRecording(false);
    }
    audioEngine.unlock();
    triggerHaptic('tap');
    setRecentPianoEntries([]);
    setIsReplaying(true);

    let maxEndMs = 300;
    recorded.forEach((note) => {
      const endMs = note.deltaMs + note.durationMs + 140;
      if (endMs > maxEndMs) maxEndMs = endMs;

      const onId = window.setTimeout(() => {
        const p = pitchFromMidi(note.midi);
        setLastPianoLabel(`▶ 回放 ${p.name} (${p.solfegeLabel})`);
        appendLiveStaffNote(note.midi);
        setReplayMidis((prev) => (prev.includes(note.midi) ? prev : [...prev, note.midi]));
        audioEngine.playNote(note.midi, {
          durationSec: Math.max(0.25, note.durationMs / 1000),
          velocity: 0.78,
        });
      }, note.deltaMs);

      const offId = window.setTimeout(() => {
        setReplayMidis((prev) => prev.filter((m) => m !== note.midi));
      }, note.deltaMs + Math.max(160, note.durationMs));

      replayTimersRef.current.push(onId, offId);
    });

    const doneId = window.setTimeout(() => {
      setIsReplaying(false);
      setReplayMidis([]);
      setLastPianoLabel('回放结束');
    }, maxEndMs);
    replayTimersRef.current.push(doneId);
  };

  const handlePianoClear = () => {
    stopPianoReplay();
    isRecordingRef.current = false;
    setIsRecording(false);
    recordOriginMsRef.current = null;
    nextNoteIndexRef.current = 0;
    activePressRef.current.clear();
    setRecorded([]);
    setRecentPianoEntries([]);
    setLastPianoLabel('磁带已清空');
  };

  // --- Zone 4: Always-Live Mechanical Keybed configuration ---
  let kbMode: 'single-octave' | 'dual-row' = 'single-octave';
  let kbStartMidi = 60;
  let kbWhiteKeyCount = 8;
  let kbPreferFlat = false;
  let kbHintLevel = props.prefs.hintLevel;
  let kbDotMidis: readonly number[] = [];
  let kbHighlightMidis: readonly number[] = [];
  let kbCorrectMidis: readonly number[] = [];
  let kbFingerLabels: Readonly<Record<number, string>> | undefined;
  const deckLeftLabel = 'MOD-A · KEYBED';
  let deckRightLabel = 'C4–C5 中央区';
  let kbOnPress = (midi: number, _key: KeyRect) => {
    audioEngine.unlock();
    triggerHaptic('tap');
    audioEngine.playNote(midi, { durationSec: 0.75, velocity: 0.78, mechanicalClick: true });
  };
  let kbOnRelease: ((midi: number) => void) | undefined;

  if (activeMode === 'lessons') {
    const isGrandAnchorLesson = activeCard.id === 'clefs-anchors';
    kbMode = isGrandAnchorLesson ? 'dual-row' : 'single-octave';
    kbStartMidi = 60;
    kbWhiteKeyCount = 8;
    kbPreferFlat = activeCard.id === 'accidentals';
    kbHintLevel = 'beginner';
    kbDotMidis = activeCard.tryTargetMidis ?? activeCard.initialHighlightMidis ?? [];
    kbHighlightMidis = lessonHighlightMidis;
    if (isActiveLessonCompleted && activeCard.tryTargetMidis) {
      kbCorrectMidis = activeCard.tryTargetMidis;
    }
    deckRightLabel = isGrandAnchorLesson ? 'C3–C5 双排' : 'C4–C5 中央区';
    kbOnPress = (midi, key) => {
      audioEngine.unlock();
      triggerHaptic('tap');
      audioEngine.playNote(midi, { durationSec: 0.75, velocity: 0.78, mechanicalClick: true });
      if (!key.isBlack) {
        setLastHitLetter(key.pitch.letter);
      }
      if (activeCard.tryTargetMidis?.includes(midi)) {
        markLessonCompleted(activeCard.id);
      }
    };
  } else if (activeTool === 'scales') {
    kbStartMidi = scalePitches[0]!.midi;
    kbWhiteKeyCount = 8;
    kbPreferFlat = scalePreferFlat;
    kbHintLevel = 'beginner';
    kbFingerLabels = scaleFingerLabels;
    kbHighlightMidis = activeScaleMidi !== undefined ? [activeScaleMidi] : [];
    kbCorrectMidis =
      turnScaleMidi !== undefined && activeScaleMidi !== turnScaleMidi ? [turnScaleMidi] : [];
    deckRightLabel = `${pitchFromMidi(kbStartMidi).name} · ${scale.nameZh} ${hand === 'right' ? '右手' : '左手'}`;
    kbOnPress = (midi) => {
      audioEngine.unlock();
      triggerHaptic('tap');
      audioEngine.playNote(midi, { durationSec: 0.7, velocity: 0.78, mechanicalClick: true });
      const foundIdx = scalePitches.findIndex((p) => p.midi === midi);
      if (foundIdx !== -1) setScalePlayingIdx(foundIdx);
    };
  } else if (activeTool === 'chords') {
    const isProgActive = playingProgIdx !== null && progHighlightMidis.length > 0;
    kbStartMidi = isProgActive ? 60 : computeChordKeyboardStartMidi(chordMidis);
    kbWhiteKeyCount = isProgActive ? 10 : 8;
    kbPreferFlat = chordKeybedPreferFlat;
    kbHintLevel = 'beginner';
    kbDotMidis = activeChordDotMidis;
    kbHighlightMidis = soundingChordMidis;
    deckRightLabel = isProgActive
      ? 'C4–E5 流行进行'
      : kbStartMidi === 60
        ? 'C4–C5 中央区'
        : `${pitchFromMidi(kbStartMidi).name} 和弦区`;
  } else if (activeTool === 'symbols') {
    kbStartMidi =
      symbolActiveMidis.length > 0 ? computeChordKeyboardStartMidi(symbolActiveMidis) : 60;
    kbDotMidis = symbolActiveMidis;
    kbHighlightMidis = symbolActiveMidis;
    kbHintLevel = 'beginner';
    deckRightLabel = 'C4–C5 中央区';
  } else if (activeTool === 'cof') {
    kbStartMidi = computeChordKeyboardStartMidi(cofActiveMidis);
    kbWhiteKeyCount = 8;
    kbPreferFlat = cofPreferFlat;
    kbHintLevel = 'beginner';
    kbDotMidis = cofActiveMidis;
    deckRightLabel = `${cofKey} 大调 · 中央区`;
  } else if (activeTool === 'piano') {
    kbMode = pianoViewMode === 'dual' ? 'dual-row' : 'single-octave';
    kbStartMidi = pianoViewMode === 'c3' ? 48 : 60;
    kbWhiteKeyCount = 8;
    kbHintLevel = props.prefs.hintLevel;
    kbDotMidis = replayMidis;
    kbHighlightMidis = replayMidis;
    deckRightLabel =
      pianoViewMode === 'dual'
        ? 'C3–C5 双排'
        : pianoViewMode === 'c3'
          ? 'C3–C4 低音区'
          : 'C4–C5 中央区';
    kbOnPress = handlePianoPress;
    kbOnRelease = handlePianoRelease;
  } else {
    // Toolbox hub
    kbHintLevel = 'beginner';
    deckRightLabel = 'C4–C5 中央区';
  }

  // --- Shared 2-segment switcher component ---
  const renderSeg2 = () => (
    <div class="lcd-seg-2" role="tablist" aria-label="乐理模块切换" style={{ flex: 1 }}>
      <button
        type="button"
        role="tab"
        aria-selected={activeMode === 'lessons'}
        data-testid="theory-seg-lessons"
        class={activeMode === 'lessons' ? 'active' : undefined}
        onClick={() => handleSwitchMode('lessons')}
      >
        入门课 ({completedCount}/{THEORY_CARDS.length})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeMode === 'toolbox'}
        data-testid="theory-seg-toolbox"
        class={activeMode === 'toolbox' ? 'active' : undefined}
        onClick={() => handleSwitchMode('toolbox')}
      >
        工具箱
      </button>
    </div>
  );

  // --- Lesson visual renderer (Row 4) ---
  const renderLessonVisual = () => {
    if (activeCard.id === 'keyboard-groups') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <BlackGroupDiagram highlightLetter={lastHitLetter} />
          <div
            class="mono"
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              color: 'var(--lcd-mid)',
              textAlign: 'center',
              lineHeight: 1.25,
            }}
          >
            左低 → 右高 · 指法：1拇 2食 3中 4无 5小
          </div>
        </div>
      );
    }

    if (activeCard.solfegeRows) {
      return (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
            gap: '4px',
          }}
        >
          {activeCard.solfegeRows.map((row) => {
            const isActive =
              lastHitLetter === row.letter || lessonHighlightMidis.includes(row.midi);
            return (
              <button
                key={row.letter}
                type="button"
                data-testid={`solfege-key-${row.letter}`}
                class={`lcd-btn${isActive ? ' active' : ''}`}
                style={{
                  flexDirection: 'column',
                  minHeight: '42px',
                  padding: '3px 2px',
                  gap: '1px',
                  lineHeight: 1.1,
                }}
                onClick={() => {
                  audioEngine.unlock();
                  triggerHaptic('tap');
                  audioEngine.playNote(row.midi, { durationSec: 0.65, velocity: 0.78 });
                  setLastHitLetter(row.letter as Letter);
                  setLessonHighlightMidis([row.midi]);
                  if (
                    !activeCard.tryTargetMidis ||
                    activeCard.tryTargetMidis.includes(row.midi)
                  ) {
                    markLessonCompleted(activeCard.id);
                  }
                }}
              >
                <span class="mono" style={{ fontSize: '12px', fontWeight: 800 }}>
                  {row.letter}
                </span>
                <span style={{ fontSize: '9.5px', fontWeight: 700 }}>{row.solfege}</span>
                <span class="mono" style={{ fontSize: '8.5px', opacity: 0.78 }}>
                  {row.jianpu}
                </span>
              </button>
            );
          })}
        </div>
      );
    }

    if (activeCard.staffPreview) {
      const preview = activeCard.staffPreview;
      const hasKeyboardTargets =
        activeCard.tryTargetMidis !== undefined && activeCard.tryTargetMidis.length > 0;
      const showInlineDemos = !hasKeyboardTargets && activeCard.demoActions.length > 0;
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <div
            style={{
              border: '1.5px solid var(--lcd-ink)',
              borderRadius: '3px',
              padding: '2px 4px',
              background: 'var(--lcd-bg)',
            }}
          >
            <StaffView
              mode={preview.mode}
              timeSignature={preview.timeSignature}
              showAnchorGuides={preview.showAnchorGuides}
              maxHeight={preview.mode === 'grand' ? 88 : showInlineDemos ? 58 : 76}
              notes={preview.notes.map((n) => ({
                pitches: n.pitches,
                clef: n.clef,
                duration: n.duration,
                isRest: n.isRest,
                forceAccidental: n.forceAccidental,
                beamGroup: n.beamGroup,
                label: n.label,
                highlight: n.pitches.some((p) => lessonHighlightMidis.includes(p.midi))
                  ? 'active'
                  : 'default',
              }))}
              ariaLabel={`${activeCard.title}示范五线谱`}
            />
          </div>
          {showInlineDemos && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {activeCard.demoActions.map((action) => {
                const isPlaying = activeDemoId === action.id;
                return (
                  <button
                    key={action.id}
                    type="button"
                    data-testid={`lesson-demo-${action.id}`}
                    class={`lcd-btn${isPlaying ? ' active' : ''}`}
                    style={{
                      minHeight: '36px',
                      padding: '4px 8px',
                      fontSize: '11px',
                      gap: '4px',
                      flex: '1 1 auto',
                    }}
                    onClick={() => runLessonDemoAction(action, true)}
                  >
                    <IconVolumeOn size={12} />
                    <span>{DEMO_CHIP_LABELS[action.id] ?? action.label}</span>
                  </button>
                );
              })}
            </div>
          )}
          {showInlineDemos && lessonDemoHint && (
            <div
              class="lcd-payoff"
              data-testid="lesson-demo-hint"
              style={{
                textAlign: 'center',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {lessonDemoHint}
            </div>
          )}
        </div>
      );
    }

    // Contrast demo visual (e.g., Lesson 8 major-minor-mood)
    const contrastTestIds: Readonly<Record<string, string>> = {
      'mood-major': 'lesson-contrast-major',
      'mood-minor': 'lesson-contrast-minor',
      'mood-ab': 'lesson-contrast-ab',
    };
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '6px',
          }}
        >
          {activeCard.demoActions.map((action, idx) => {
            const isPlaying = activeDemoId === action.id;
            const isContrastPair = action.id === 'mood-ab' || idx === 2;
            return (
              <button
                key={action.id}
                type="button"
                data-testid={contrastTestIds[action.id] ?? `lesson-demo-${action.id}`}
                class={`lcd-btn${isPlaying ? ' active' : ''}`}
                style={{
                  minHeight: '36px',
                  padding: '4px 8px',
                  fontSize: '11.5px',
                  gap: '4px',
                  flex: isContrastPair ? '1 0 100%' : '1 1 130px',
                }}
                onClick={() => runLessonDemoAction(action, true)}
              >
                <IconVolumeOn size={13} />
                <span>{DEMO_CHIP_LABELS[action.id] ?? action.label}</span>
              </button>
            );
          })}
        </div>
        {lessonDemoHint && (
          <div
            class="lcd-payoff"
            data-testid="lesson-demo-hint"
            style={{
              textAlign: 'center',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {lessonDemoHint}
          </div>
        )}
      </div>
    );
  };

  // --- Zone 3 ActionBar renderer ---
  const renderActionBar = () => {
    if (activeMode === 'lessons') {
      if (lessonDirectoryOpen) {
        return (
          <ActionBar>
            <ActionButton
              variant="secondary"
              label="关闭目录"
              testId="theory-dir-action-close"
              onClick={() => setLessonDirectoryOpen(false)}
            />
            <ActionButton
              variant="primary"
              label={`继续第 ${selectedCardIdx + 1} 课`}
              testId="theory-dir-action-resume"
              onClick={() => setLessonDirectoryOpen(false)}
            />
          </ActionBar>
        );
      }

      if (isActiveLessonCompleted) {
        return (
          <ActionBar>
            <ActionButton
              variant="secondary"
              icon={isLastLesson ? <IconVolumeOn /> : undefined}
              label={isLastLesson ? '重听示范' : '下一课 ▸'}
              testId={isLastLesson ? 'theory-demo-btn' : 'theory-next-lesson'}
              onClick={isLastLesson ? handlePlayPrimaryLessonDemo : handleNextLesson}
            />
            <ActionButton
              variant="primary"
              label={activeCard.bridge.ctaLabel}
              testId="theory-bridge-cta"
              onClick={() =>
                props.onNavigate?.({
                  tab: activeCard.bridge.tab,
                  targetId: activeCard.bridge.targetId,
                })
              }
            />
          </ActionBar>
        );
      }

      return (
        <ActionBar>
          <ActionButton
            variant="secondary"
            label={isLastLesson ? activeCard.bridge.ctaLabel : '下一课 ▸'}
            testId={isLastLesson ? 'theory-bridge-cta' : 'theory-next-lesson'}
            onClick={
              isLastLesson
                ? () =>
                    props.onNavigate?.({
                      tab: activeCard.bridge.tab,
                      targetId: activeCard.bridge.targetId,
                    })
                : handleNextLesson
            }
          />
          <ActionButton
            variant="primary"
            icon={<IconVolumeOn />}
            label="听示范"
            testId="theory-demo-btn"
            onClick={handlePlayPrimaryLessonDemo}
          />
        </ActionBar>
      );
    }

    // Toolbox Hub
    if (activeTool === null) {
      return (
        <ActionBar>
          <ActionButton
            variant="secondary"
            label="← 回入门课"
            testId="theory-hub-back-lessons"
            onClick={() => handleSwitchMode('lessons')}
          />
          <ActionButton
            variant="primary"
            label="打开随身小琴"
            testId="theory-hub-open-piano"
            onClick={() => handleOpenTool('piano')}
          />
        </ActionBar>
      );
    }

    // Inside specific tools
    if (activeTool === 'piano') {
      return (
        <ActionBar>
          <ActionButton
            variant="primary"
            icon={isRecording ? <IconStop /> : <IconRecord />}
            label={isRecording ? '停止' : '录音'}
            testId="mini-rec-btn"
            onClick={handleToggleRecord}
          />
          <ActionButton
            variant="secondary"
            icon={isReplaying ? <IconStop /> : <IconPlay />}
            label={isReplaying ? '停放' : '回放'}
            testId="mini-replay-btn"
            disabled={recorded.length === 0}
            onClick={handlePianoReplay}
          />
          <ActionButton
            variant="secondary"
            label="清空"
            testId="mini-clear-btn"
            disabled={recorded.length === 0 && recentPianoEntries.length === 0 && !isRecording}
            onClick={handlePianoClear}
          />
        </ActionBar>
      );
    }

    if (activeTool === 'symbols') {
      return (
        <ActionBar>
          <ActionButton
            variant="secondary"
            icon={<IconVolumeOn />}
            label="听对比"
            testId="symbol-contrast-btn"
            onClick={handlePlaySymbolContrast}
          />
          <ActionButton
            variant="primary"
            label="下一个记号 →"
            testId="symbol-next-btn"
            onClick={handleNextSymbol}
          />
        </ActionBar>
      );
    }

    if (activeTool === 'scales') {
      return (
        <ActionBar>
          <ActionButton
            variant="secondary"
            label={hand === 'right' ? '切换左手' : '切换右手'}
            testId="scale-hand-btn"
            onClick={() => setHand((h) => (h === 'right' ? 'left' : 'right'))}
          />
          <ActionButton
            variant="primary"
            icon={isScalePlaying ? <IconStop /> : <IconPlay />}
            label={isScalePlaying ? '停止' : '演示指法'}
            testId="scale-play-btn"
            onClick={handlePlayScale}
          />
        </ActionBar>
      );
    }

    if (activeTool === 'chords') {
      return (
        <ActionBar>
          <ActionButton
            variant="secondary"
            label={`切换转位 (${INVERSION_SHORT_LABELS[inversion]})`}
            testId="chord-inv-cycle-btn"
            onClick={() => handleSelectInversion(((inversion + 1) % 3) as InversionIndex)}
          />
          <ActionButton
            variant="primary"
            icon={<IconVolumeOn />}
            label="琶音试听"
            testId="chord-play-arp"
            onClick={() => playCurrentChord(125)}
          />
        </ActionBar>
      );
    }

    // cof
    return (
      <ActionBar>
        <ActionButton
          variant="secondary"
          label="切换调性 →"
          testId="cof-next-key-btn"
          onClick={() => stepCofKey(1)}
        />
        <ActionButton
          variant="primary"
          icon={<IconVolumeOn />}
          label="琶音试听"
          testId="cof-arp-btn"
          onClick={() => {
            audioEngine.unlock();
            triggerHaptic('tap');
            audioEngine.playChord(cofActiveMidis, {
              arpeggiateMs: 120,
              durationSec: 1.05,
              velocity: 0.76,
            });
          }}
        />
      </ActionBar>
    );
  };

  const activeCardNum = String(selectedCardIdx + 1).padStart(2, '0');
  const totalCardsNum = String(THEORY_CARDS.length).padStart(2, '0');

  return (
    <>
      {/* Zone 2: Ergonomics-First ScreenWell + 1-Bit Sharp LCD */}
      <ScreenWell
        shutterTick={props.shutterTick}
        flashKey={winFlashTick}
        combo={completedCount}
        hideLed={activeMode === 'toolbox' && activeTool !== null}
      >
        {/* =============================================================== */}
        {/* MODE 1: INLINE INTERACTIVE LESSONS (Day-0 Default Entry)        */}
        {/* =============================================================== */}
        {activeMode === 'lessons' && (
          <>
            {/* Row 1: 2-Segment Switcher + Directory Button (≥36px) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
              {renderSeg2()}
              <button
                type="button"
                class="lcd-btn"
                data-testid="theory-lesson-dir-btn"
                style={{ minHeight: '36px', padding: '4px 10px', flexShrink: 0 }}
                onClick={() => {
                  audioEngine.playMechanicalClick('switch');
                  triggerHaptic('tap');
                  setDirAdvExpanded(activeCard.tier === 'advanced');
                  setLessonDirectoryOpen(true);
                }}
              >
                目录
              </button>
            </div>

            {/* Row 2: Crisp 7px Segmented Progress Bar */}
            <PixelProgressBar
              current={completedCount}
              total={THEORY_CARDS.length}
              ariaLabel={`入门课完成进度 ${completedCount} / ${THEORY_CARDS.length}`}
            />

            {/* Scroll-safe middle content (Rows 3 + 4) so outer frame NEVER overflows */}
            <div
              style={{
                flex: '1 1 0px',
                minHeight: 0,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              {/* Row 3: Lesson Header + Payoff + Concise Brief */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', flexShrink: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                  <span class="lcd-inv-tag mono tnum" style={{ flexShrink: 0 }}>
                    {activeCard.tier === 'starter' ? '起步' : '进阶'} {activeCardNum}/{totalCardsNum}
                  </span>
                  <h2
                    style={{
                      margin: 0,
                      fontSize: '14px',
                      fontWeight: 800,
                      lineHeight: 1.25,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      minWidth: 0,
                    }}
                  >
                    {activeCard.title}
                  </h2>
                </div>
                <div class="lcd-payoff">上琴用处：{activeCard.payoff}</div>
                <p
                  style={{
                    margin: 0,
                    fontSize: '11.5px',
                    fontWeight: 600,
                    lineHeight: 1.38,
                    color: 'var(--lcd-ink)',
                  }}
                >
                  {activeCard.brief}
                </p>
              </div>

              {/* Row 4: Compact Interactive Visual (centered in remaining LCD space) */}
              <div
                style={{
                  flex: '1 0 auto',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  gap: '8px',
                  minHeight: 0,
                }}
              >
                {renderLessonVisual()}
              </div>
            </div>

            {isActiveLessonCompleted && activeCard.toolLink && (
              <div style={{ flexShrink: 0, display: 'flex' }}>
                <button
                  type="button"
                  data-testid={`lesson-tool-link-${activeCard.toolLink.toolId}`}
                  class="lcd-btn"
                  style={{
                    width: '100%',
                    minHeight: '36px',
                    padding: '4px 10px',
                    fontSize: '11px',
                    justifyContent: 'space-between',
                  }}
                  onClick={() => handleOpenTool(activeCard.toolLink!.toolId)}
                >
                  <span>配套工具：{activeCard.toolLink.label}</span>
                  <span class="mono" aria-hidden="true">
                    打开 →
                  </span>
                </button>
              </div>
            )}

            {/* Row 5: 3-Second Micro-Win Quest Box */}
            <div
              class={`lcd-quest-box${isActiveLessonCompleted ? ' done' : ''}`}
              data-testid="theory-quest-box"
              style={{ flexShrink: 0 }}
            >
              <span style={{ minWidth: 0 }}>
                {isActiveLessonCompleted
                  ? `✓ ${activeCard.trySuccessText}`
                  : `▶ ${activeCard.tryPrompt}`}
              </span>
              <span class="mono tnum" style={{ flexShrink: 0, fontSize: '11px', fontWeight: 800 }}>
                {isActiveLessonCompleted ? '已懂 ✓' : '0/1'}
              </span>
            </div>

            {/* In-LCD Lesson Directory Overlay Sheet */}
            {lessonDirectoryOpen && (
              <div
                class="lcd-sheet"
                data-testid="theory-lesson-directory"
                role="dialog"
                aria-label="入门 9 课目录"
              >
                <div class="lcd-sheet-head">
                  <span class="mono tnum" style={{ fontSize: '12px', fontWeight: 800 }}>
                    入门 {THEORY_CARDS.length} 课目录 ({completedCount}/{THEORY_CARDS.length})
                  </span>
                  <button
                    type="button"
                    class="lcd-btn active"
                    data-testid="theory-lesson-dir-close"
                    style={{ minHeight: '36px', padding: '4px 10px' }}
                    onClick={() => {
                      audioEngine.playMechanicalClick('switch');
                      triggerHaptic('tap');
                      setLessonDirectoryOpen(false);
                    }}
                  >
                    完成
                  </button>
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    flex: '1 1 0px',
                    minHeight: 0,
                    overflowY: 'auto',
                    paddingRight: '2px',
                  }}
                >
                  <div
                    class="mono"
                    style={{
                      fontSize: '10.5px',
                      fontWeight: 800,
                      color: 'var(--lcd-mid)',
                      paddingTop: '2px',
                    }}
                  >
                    起步必学（01–05）
                  </div>
                  {THEORY_CARDS.map((card, idx) => ({ card, idx }))
                    .filter(({ card }) => card.tier === 'starter')
                    .map(({ card, idx }) => {
                      const done = props.prefs.completedLessonIds.includes(card.id);
                      const isCurrent = idx === selectedCardIdx;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          data-testid={`theory-card-${card.id}`}
                          class={`lcd-sheet-row${isCurrent ? ' active' : ''}`}
                          style={{ minHeight: '44px' }}
                          onClick={() => handleSelectLesson(idx)}
                        >
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '2px',
                              minWidth: 0,
                              flex: 1,
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                minWidth: 0,
                              }}
                            >
                              <span class="mono tnum" style={{ fontSize: '11px', flexShrink: 0 }}>
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <span
                                style={{
                                  fontSize: '12px',
                                  fontWeight: 800,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {card.title}
                              </span>
                            </div>
                            <span
                              class="lcd-payoff"
                              style={{
                                color: isCurrent ? 'var(--lcd-bg)' : 'var(--lcd-mid)',
                                opacity: isCurrent ? 0.88 : 1,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {card.payoff}
                            </span>
                          </div>
                          <span
                            class="mono"
                            style={{
                              flexShrink: 0,
                              fontSize: '10.5px',
                              fontWeight: 800,
                              padding: '2px 5px',
                              borderRadius: '2px',
                              border: isCurrent
                                ? '1px solid var(--lcd-bg)'
                                : '1px solid var(--lcd-ink)',
                            }}
                          >
                            {done ? '✓' : '起步'}
                          </span>
                        </button>
                      );
                    })}

                  <button
                    type="button"
                    class="lcd-fold-bar"
                    data-testid="theory-dir-adv-fold"
                    aria-expanded={dirAdvExpanded}
                    style={{ minHeight: '40px', marginTop: '2px' }}
                    onClick={() => {
                      audioEngine.playMechanicalClick('switch');
                      triggerHaptic('tap');
                      setDirAdvExpanded((v) => !v);
                    }}
                  >
                    <span>进阶拓展 · 熟键后看（06–09）</span>
                    <span class="mono" aria-hidden="true">
                      {dirAdvExpanded ? '▴' : '▾'}
                    </span>
                  </button>

                  {dirAdvExpanded &&
                    THEORY_CARDS.map((card, idx) => ({ card, idx }))
                      .filter(({ card }) => card.tier === 'advanced')
                      .map(({ card, idx }) => {
                        const done = props.prefs.completedLessonIds.includes(card.id);
                        const isCurrent = idx === selectedCardIdx;
                        return (
                          <button
                            key={card.id}
                            type="button"
                            data-testid={`theory-card-${card.id}`}
                            class={`lcd-sheet-row${isCurrent ? ' active' : ''}`}
                            style={{ minHeight: '44px' }}
                            onClick={() => handleSelectLesson(idx)}
                          >
                            <div
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '2px',
                                minWidth: 0,
                                flex: 1,
                              }}
                            >
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  minWidth: 0,
                                }}
                              >
                                <span class="mono tnum" style={{ fontSize: '11px', flexShrink: 0 }}>
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                <span
                                  style={{
                                    fontSize: '12px',
                                    fontWeight: 800,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                  }}
                                >
                                  {card.title}
                                </span>
                              </div>
                              <span
                                class="lcd-payoff"
                                style={{
                                  color: isCurrent ? 'var(--lcd-bg)' : 'var(--lcd-mid)',
                                  opacity: isCurrent ? 0.88 : 1,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                }}
                              >
                                {card.payoff}
                              </span>
                            </div>
                            <span
                              class="mono"
                              style={{
                                flexShrink: 0,
                                fontSize: '10.5px',
                                fontWeight: 800,
                                padding: '2px 5px',
                                borderRadius: '2px',
                                border: isCurrent
                                  ? '1px solid var(--lcd-bg)'
                                  : '1px solid var(--lcd-ink)',
                              }}
                            >
                              {done ? '✓' : '进阶'}
                            </span>
                          </button>
                        );
                      })}
                </div>
              </div>
            )}
          </>
        )}

        {/* =============================================================== */}
        {/* MODE 2A: TOOLBOX HUB (Soft Folding, Zero Hard Locks)            */}
        {/* =============================================================== */}
        {activeMode === 'toolbox' && activeTool === null && (
          <>
            <div style={{ display: 'flex', flexShrink: 0 }}>{renderSeg2()}</div>

            <div
              style={{
                flex: '1 1 0px',
                minHeight: 0,
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                paddingRight: '1px',
              }}
            >
              <div
                class="mono"
                style={{ fontSize: '10.5px', fontWeight: 800, color: 'var(--lcd-mid)' }}
              >
                起步常用
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {(['piano', 'symbols'] as const).map((toolId) => {
                  const meta = TOOL_META[toolId];
                  return (
                    <button
                      key={toolId}
                      type="button"
                      data-testid={`theory-sub-${toolId}`}
                      class="lcd-sheet-row"
                      style={{ minHeight: '60px', padding: '8px 10px' }}
                      onClick={() => handleOpenTool(toolId)}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 }}>
                        <span style={{ fontSize: '14px', fontWeight: 800 }}>{meta.title}</span>
                        <span class="lcd-payoff">{meta.subtitle}</span>
                      </div>
                      <span class="mono" style={{ fontSize: '13px', fontWeight: 800, flexShrink: 0 }}>
                        打开 →
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Soft-folded Advanced Tools (Zero Hard Locks) */}
              <button
                type="button"
                class="lcd-fold-bar"
                data-testid="theory-adv-fold"
                aria-expanded={advExpanded}
                style={{ minHeight: '40px' }}
                onClick={() => {
                  audioEngine.playMechanicalClick('switch');
                  triggerHaptic('tap');
                  setAdvExpanded((v) => !v);
                }}
              >
                <span>进阶拓展 · 熟键后随时看 (3)</span>
                <span class="mono" aria-hidden="true">
                  {advExpanded ? '▴' : '▾'}
                </span>
              </button>

              {advExpanded && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                    gap: '6px',
                  }}
                >
                  {(['scales', 'chords', 'cof'] as const).map((toolId) => {
                    const meta = TOOL_META[toolId];
                    return (
                      <button
                        key={toolId}
                        type="button"
                        data-testid={`theory-sub-${toolId}`}
                        class="lcd-btn"
                        style={{
                          minHeight: '48px',
                          flexDirection: 'column',
                          gap: '2px',
                          padding: '5px 4px',
                          lineHeight: 1.2,
                        }}
                        onClick={() => handleOpenTool(toolId)}
                      >
                        <span style={{ fontSize: '12px', fontWeight: 800 }}>{meta.title}</span>
                        <span style={{ fontSize: '9.5px', fontWeight: 600, opacity: 0.78 }}>
                          {toolId === 'scales'
                            ? '5套指法'
                            : toolId === 'chords'
                              ? '9和弦+进行'
                              : '12调关系'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* =============================================================== */}
        {/* MODE 2B: SPECIFIC TOOL VIEW                                     */}
        {/* =============================================================== */}
        {activeMode === 'toolbox' && activeTool !== null && (
          <>
            {/* Clean ≥36px Tool Header Bar */}
            <div
              class="row-between"
              style={{
                minHeight: '36px',
                gap: '6px',
                flexShrink: 0,
                paddingBottom: '4px',
                borderBottom: '1.5px solid var(--lcd-ink)',
              }}
            >
              <button
                type="button"
                class="lcd-btn"
                data-testid="theory-tool-back"
                style={{ minHeight: '36px', padding: '4px 8px', flexShrink: 0 }}
                onClick={handleBackToToolbox}
              >
                ← 工具箱
              </button>

              <span
                style={{
                  fontSize: '13px',
                  fontWeight: 800,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  flex: activeTool === 'piano' ? '0 1 auto' : 1,
                }}
              >
                {TOOL_META[activeTool].title}
              </span>

              {activeTool === 'piano' && (
                <div
                  style={{ display: 'flex', gap: '4px', flexShrink: 0 }}
                  role="group"
                  aria-label="切换键盘音区"
                >
                  {(
                    [
                      { id: 'c3', label: 'C3' },
                      { id: 'c4', label: 'C4' },
                      { id: 'dual', label: '双排' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`piano-mode-${m.id}`}
                      class={`lcd-btn${pianoViewMode === m.id ? ' active' : ''}`}
                      style={{ minHeight: '36px', padding: '4px 7px', fontSize: '11px' }}
                      onClick={() => {
                        audioEngine.playMechanicalClick('switch');
                        triggerHaptic('tap');
                        handleChangePianoViewMode(m.id);
                      }}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}

              {activeTool === 'symbols' && (
                <span class="mono tnum" style={{ fontSize: '11px', fontWeight: 800, flexShrink: 0 }}>
                  {visibleSymbols.length} 项
                </span>
              )}
            </div>

            {TOOL_META[activeTool].advanced && (
              <div class="lcd-payoff" style={{ flexShrink: 0 }}>
                进阶工具 · 认熟 C–B 七个白键后再看会更轻松
              </div>
            )}

            {/* 1. 随身小琴 (Mini Piano + Live Staff Echo + Tape Recorder) */}
            {activeTool === 'piano' && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                  flex: '1 1 0px',
                  minHeight: 0,
                  overflowY: 'auto',
                }}
              >
                <div class="row-between" style={{ gap: '6px', flexShrink: 0 }}>
                  <span
                    class="lcd-inv-tag mono"
                    style={
                      isRecording
                        ? { letterSpacing: '0.06em', padding: '2px 5px', fontSize: '10px' }
                        : {
                            background: 'transparent',
                            color: 'var(--lcd-ink)',
                            border: '1.5px solid var(--lcd-ink)',
                            padding: '1px 5px',
                            fontSize: '10px',
                          }
                    }
                  >
                    {isRecording ? '● 录音中' : isReplaying ? '▶ 回放中' : '■ 录音带'}
                  </span>
                  <span
                    class="mono"
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      flex: 1,
                      minWidth: 0,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      textAlign: 'center',
                    }}
                  >
                    {lastPianoLabel}
                  </span>
                  <span
                    class="mono tnum"
                    data-testid="mini-rec-count"
                    style={{ fontSize: '10.5px', fontWeight: 800, flexShrink: 0 }}
                  >
                    已录 {recorded.length} 音
                  </span>
                </div>

                <div
                  class="lcd-widget-box"
                  data-testid="mini-piano-staff"
                  style={{
                    padding: '4px 6px',
                    gap: '4px',
                    flex: '1 1 auto',
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'center',
                  }}
                >
                  <div class="lcd-widget-head">
                    <span
                      style={{
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {staffEchoMidis.length === 0 ? '弹下方琴键，上方实时记谱' : '实时记谱'}
                    </span>
                    <span
                      class="tnum"
                      style={{
                        color: 'var(--lcd-mid)',
                        flexShrink: 0,
                        maxWidth: '62%',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {staffEchoEntries.length > 0
                        ? staffEchoEntries
                            .map((entry) =>
                              entry.midis.map((m) => pitchFromMidi(m).name).join('+'),
                            )
                            .join(' · ')
                        : pianoViewMode === 'dual'
                          ? 'C3-C5'
                          : pianoViewMode === 'c3'
                            ? 'C3-C4'
                            : 'C4-C5'}
                    </span>
                  </div>
                  <StaffView
                    mode={pianoStaffMode}
                    width={300}
                    height={pianoViewMode === 'dual' ? 220 : undefined}
                    maxHeight={pianoViewMode === 'dual' ? 128 : 118}
                    showAnchorGuides={true}
                    notes={pianoStaffNotes}
                    ariaLabel="自由小琴实时五线谱"
                  />
                </div>

                {pianoViewMode !== 'dual' && (
                  <div style={{ flexShrink: 0 }}>
                    <RegisterMiniMap
                      rangeStartMidi={pianoViewMode === 'c3' ? 48 : 60}
                      rangeEndMidi={pianoViewMode === 'c3' ? 60 : 72}
                      activeMidis={
                        replayMidis.length > 0 ? replayMidis : latestStaffEntryMidis
                      }
                      label="88键音域定位"
                    />
                  </div>
                )}

                <div class="lcd-footer" style={{ paddingTop: '4px', fontSize: '10px' }}>
                  <span>支持多指和弦与滑奏</span>
                  <span>下方按键录音 / 回放</span>
                </div>
              </div>
            )}

            {/* 2. 记号速查 (13 Playable Symbols + Category Filter) */}
            {activeTool === 'symbols' && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  flex: '1 1 0px',
                  minHeight: 0,
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                    gap: '6px',
                    flexShrink: 0,
                  }}
                >
                  {SYMBOL_SHORT_CATS.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      class={`lcd-btn${symbolCat === cat.id ? ' active' : ''}`}
                      style={{ minHeight: '36px', padding: '4px 4px', fontSize: '11px' }}
                      onClick={() => {
                        audioEngine.playMechanicalClick('switch');
                        triggerHaptic('tap');
                        setSymbolCat(cat.id);
                        setSelectedSymbolIdx(0);
                      }}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    flex: '1 1 0px',
                    minHeight: 0,
                    overflowY: 'auto',
                    paddingRight: '2px',
                  }}
                >
                  {visibleSymbols.map((item, idx) => {
                    const isPlaying = playingSymbolId === item.id;
                    const isSelected = idx === clampedSymbolIdx;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`symbol-demo-${item.id}`}
                        aria-label={`试听 ${item.nameZh}：${item.demoHint}`}
                        class={`lcd-sheet-row${isPlaying ? ' active' : ''}`}
                        style={{
                          minHeight: '44px',
                          padding: '5px 8px',
                          background: isPlaying
                            ? 'var(--lcd-ink)'
                            : isSelected
                              ? 'rgba(24, 26, 23, 0.08)'
                              : 'transparent',
                        }}
                        onClick={() => handlePlaySymbol(item, idx)}
                      >
                        <span
                          class="mono"
                          style={{
                            width: '44px',
                            flexShrink: 0,
                            fontSize: '13px',
                            fontWeight: 800,
                            fontStyle: item.category === 'dynamics' ? 'italic' : 'normal',
                            textAlign: 'center',
                          }}
                        >
                          {item.glyph}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '12px', fontWeight: 800, lineHeight: 1.2 }}>
                            {item.nameZh}
                          </div>
                          <div
                            style={{
                              fontSize: '10px',
                              fontWeight: 600,
                              opacity: isPlaying ? 0.9 : 0.78,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {item.demoHint}
                          </div>
                        </div>
                        <span
                          class="mono"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '3px',
                            fontSize: '10px',
                            fontWeight: 800,
                            flexShrink: 0,
                            padding: '2px 6px',
                            borderRadius: '2px',
                            border: isPlaying
                              ? '1px solid var(--lcd-bg)'
                              : '1px solid var(--lcd-ink)',
                          }}
                        >
                          {isPlaying ? (
                            '播放中'
                          ) : (
                            <>
                              <IconVolumeOn size={11} />
                              <span>试听</span>
                            </>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 3. 音阶指法 (5 Scales + RH/LH + Speed + Turn Tip) */}
            {activeTool === 'scales' && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  flex: '1 1 0px',
                  minHeight: 0,
                  overflowY: 'auto',
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                    gap: '6px',
                    flexShrink: 0,
                  }}
                >
                  {BEGINNER_SCALES.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      class={`lcd-btn mono${idx === scaleIdx ? ' active' : ''}`}
                      style={{ minHeight: '36px', padding: '4px 4px', fontSize: '11.5px' }}
                      onClick={() => {
                        audioEngine.playMechanicalClick('switch');
                        triggerHaptic('tap');
                        setScaleIdx(idx);
                      }}
                    >
                      {SCALE_SHORT_LABELS[s.id] ?? s.nameZh}
                    </button>
                  ))}
                </div>

                <div class="row-between" style={{ gap: '6px', flexShrink: 0 }}>
                  <span class="mono tnum" style={{ fontSize: '10.5px', fontWeight: 800 }}>
                    {scale.nameZh} · {hand === 'right' ? '右手' : '左手'} ·{' '}
                    {scaleFingerings.join('-')}
                  </span>
                  <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                    <button
                      type="button"
                      class={`lcd-btn${speed === 'slow' ? ' active' : ''}`}
                      style={{ minHeight: '36px', padding: '4px 10px', fontSize: '11px' }}
                      onClick={() => {
                        audioEngine.playMechanicalClick('switch');
                        setSpeed('slow');
                      }}
                    >
                      慢速
                    </button>
                    <button
                      type="button"
                      class={`lcd-btn${speed === 'medium' ? ' active' : ''}`}
                      style={{ minHeight: '36px', padding: '4px 10px', fontSize: '11px' }}
                      onClick={() => {
                        audioEngine.playMechanicalClick('switch');
                        setSpeed('medium');
                      }}
                    >
                      中速
                    </button>
                  </div>
                </div>

                <div
                  style={{
                    border: '1.5px solid var(--lcd-ink)',
                    borderRadius: '3px',
                    padding: '2px 4px',
                    background: 'var(--lcd-bg)',
                    flexShrink: 0,
                  }}
                >
                  <StaffView
                    mode={hand === 'right' ? 'treble' : 'bass'}
                    keySignature={scale.keySignature}
                    maxHeight={96}
                    notes={scalePitches.map((p, idx) => ({
                      pitches: [p],
                      clef: hand === 'right' ? 'treble' : 'bass',
                      duration: 'quarter',
                      highlight:
                        scalePlayingIdx === idx
                          ? 'active'
                          : idx === scaleTurnIndex
                            ? 'correct'
                            : 'default',
                      label: `${scaleFingerings[idx]}指`,
                    }))}
                    ariaLabel={`${scale.nameZh}${hand === 'right' ? '右手' : '左手'}音阶五线谱`}
                  />
                </div>

                <div
                  data-testid="scale-turn-callout"
                  class="lcd-dither-box"
                  style={{
                    padding: '5px 7px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    flexShrink: 0,
                    background: isAtTurnPoint ? 'var(--lcd-ink)' : undefined,
                    color: isAtTurnPoint ? 'var(--lcd-bg)' : 'var(--lcd-ink)',
                    textShadow: isAtTurnPoint ? 'none' : undefined,
                  }}
                >
                  <span
                    class="lcd-inv-tag"
                    style={
                      isAtTurnPoint
                        ? { background: 'var(--lcd-bg)', color: 'var(--lcd-ink)', flexShrink: 0 }
                        : { flexShrink: 0 }
                    }
                  >
                    {isAtTurnPoint ? '★ 转指点' : '转指'}
                  </span>
                  <span
                    style={{
                      fontSize: '10.5px',
                      fontWeight: 700,
                      lineHeight: 1.35,
                      flex: 1,
                      minWidth: 0,
                    }}
                  >
                    {scaleTurnTip}
                  </span>
                </div>
              </div>
            )}

            {/* 4. 和弦库 (9 Triads + Inversions + 4 Pop Progressions + Interval Formula) */}
            {activeTool === 'chords' && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  flex: '1 1 0px',
                  minHeight: 0,
                  overflowY: 'auto',
                  paddingRight: '1px',
                }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                    gap: '6px',
                    flexShrink: 0,
                  }}
                >
                  {BEGINNER_CHORDS.map((c, idx) => (
                    <button
                      key={c.id}
                      type="button"
                      data-testid={`chord-chip-${c.id}`}
                      class={`lcd-btn mono${idx === chordIdx && playingProgIdx === null ? ' active' : ''}`}
                      style={{ minHeight: '36px', padding: '4px 2px', fontSize: '11.5px' }}
                      onClick={() => handleSelectChord(idx)}
                    >
                      {c.symbol}
                    </button>
                  ))}
                  <button
                    type="button"
                    data-testid="chord-play-block"
                    class="lcd-btn"
                    style={{ minHeight: '36px', padding: '4px 2px', fontSize: '11px' }}
                    onClick={() => playCurrentChord(0)}
                  >
                    齐奏
                  </button>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(112px, 39%) minmax(0, 1fr)',
                    gap: '6px',
                    alignItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  <div
                    style={{
                      border: '1.5px solid var(--lcd-ink)',
                      borderRadius: '3px',
                      padding: '1px 3px',
                      background: 'var(--lcd-bg)',
                    }}
                  >
                    <StaffView
                      mode="treble"
                      width={210}
                      maxHeight={96}
                      notes={[
                        {
                          pitches: activeChordPitchesDisplay,
                          duration: 'whole',
                          highlight: 'active',
                          label: `${activeChordDisplay.symbol} ${INVERSION_SHORT_LABELS[activeChordInvDisplay]}`,
                        },
                      ]}
                      ariaLabel={`${activeChordDisplay.nameZh}${INVERSION_SHORT_LABELS[activeChordInvDisplay]}五线谱`}
                    />
                  </div>

                  {/* 4-Progression Strip (each button ≥44px) */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                      gap: '6px',
                      minWidth: 0,
                    }}
                  >
                    {POP_PROGRESSIONS.map((prog, idx) => {
                      const active = playingProgIdx === idx;
                      const compactTitle = PROG_SHORT_LABELS[prog.id] ?? prog.nameZh;
                      return (
                        <button
                          key={prog.id}
                          type="button"
                          data-testid={`prog-play-${idx}`}
                          class={`lcd-btn${active ? ' active' : ''}`}
                          style={{
                            flexDirection: 'column',
                            alignItems: 'flex-start',
                            justifyContent: 'center',
                            width: '100%',
                            minWidth: 0,
                            minHeight: '44px',
                            padding: '3px 5px',
                            gap: '2px',
                            lineHeight: 1.2,
                            overflow: 'hidden',
                          }}
                          onClick={() => handlePlayProgression(idx)}
                        >
                          <span
                            class="tnum"
                            style={{
                              display: 'block',
                              width: '100%',
                              minWidth: 0,
                              fontSize: '9.5px',
                              fontWeight: 800,
                              textAlign: 'left',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {active ? '■' : '▶'} {compactTitle}
                          </span>
                          <span
                            class="mono"
                            style={{
                              display: 'block',
                              width: '100%',
                              minWidth: 0,
                              fontSize: '9px',
                              opacity: active ? 0.92 : 0.78,
                              textAlign: 'left',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {prog.chordIds.join('-')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 1-line Interval Formula Strip */}
                <div
                  class="lcd-widget-box"
                  data-testid="chord-interval-strip"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '6px',
                    padding: '4px 6px',
                    flexShrink: 0,
                  }}
                >
                  <span
                    style={{
                      fontSize: '9.5px',
                      fontWeight: 800,
                      lineHeight: 1.25,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      minWidth: 0,
                    }}
                  >
                    {chordRecipe.qualityZh} · {chordRecipe.formulaZh}
                  </span>
                  <span
                    class="lcd-inv-tag mono"
                    style={{ padding: '1px 5px', fontSize: '9.5px', flexShrink: 0 }}
                  >
                    {activeChordRootNotesLabel}
                  </span>
                </div>

                <div class="lcd-footer" style={{ flexShrink: 0 }}>
                  <span class="mono">
                    {activeChordDisplay.symbol} (
                    {activeChordPitchesDisplay.map((p) => p.label).join('-')})
                  </span>
                  <span
                    style={{
                      fontSize: '10px',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {activeChordDisplay.feelingZh}
                  </span>
                </div>
              </div>
            )}

            {/* 5. 五度圈 (Interactive Circle of Fifths) */}
            {activeTool === 'cof' && (
              <div
                style={{
                  flex: '1 1 0px',
                  minHeight: 0,
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <CircleOfFifthsView
                  prefs={props.prefs}
                  selectedKey={cofKey}
                  onSelectKey={setCofKey}
                  onActiveMidisChange={handleCofActiveMidisChange}
                />
              </div>
            )}
          </>
        )}
      </ScreenWell>

      {/* Zone 3: Semantic Tactile ActionBar (48px / 44px, zero rockers) */}
      {renderActionBar()}

      {/* Zone 4: Recessed LowerHardwareDeck with Passive Guard Rail + Live Keybed */}
      <LowerHardwareDeck leftLabel={deckLeftLabel} rightLabel={deckRightLabel}>
        <PianoKeyboard
          mode={kbMode}
          startMidi={kbStartMidi}
          whiteKeyCount={kbWhiteKeyCount}
          preferFlat={kbPreferFlat}
          displayMode={props.prefs.displayMode}
          hintLevel={kbHintLevel}
          dotMidis={kbDotMidis}
          highlightMidis={kbHighlightMidis}
          correctMidis={kbCorrectMidis}
          fingerLabels={kbFingerLabels}
          onPress={kbOnPress}
          onRelease={kbOnRelease}
        />
      </LowerHardwareDeck>
    </>
  );
}
