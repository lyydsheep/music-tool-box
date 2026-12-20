import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { THEORY_CARDS, TheoryCardId } from '../../core/catalog/theoryCards';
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
import { isBlackKeyMidi, pitchFromMidi } from '../../core/music/pitch';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { UserPreferences } from '../../adapters/preferences';
import { CircleOfFifthsView } from '../components/CircleOfFifthsView';
import { BraunControlStrip, LowerHardwareDeck } from '../components/HandheldShell';
import { RegisterMiniMap } from '../components/LcdWidgets';
import { PianoKeyboard } from '../components/PianoKeyboard';
import { StaffView } from '../components/StaffView';

export interface TheoryToolboxPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onOpenTheoryCard?: (cardId: string) => void;
  shutterTick?: number;
}

type SubToolId = 'cards' | 'scales' | 'chords' | 'symbols' | 'cof' | 'piano';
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

const SUB_TOOLS: readonly { id: SubToolId; label: string }[] = [
  { id: 'cards', label: '卡片' },
  { id: 'scales', label: '音阶' },
  { id: 'chords', label: '和弦' },
  { id: 'symbols', label: '记号' },
  { id: 'cof', label: '五度圈' },
  { id: 'piano', label: '小琴' },
];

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

const PIANO_MODES: readonly PianoViewMode[] = ['c3', 'c4', 'dual'];

const PROG_SHORT_LABELS: Readonly<Record<string, string>> = {
  'pop-1564': '万能 1-5-6-4',
  'pop-1645': '抒情 1-6-4-5',
  'pop-4536': '黄金 4-5-3-6',
  'pop-6415': '燃曲 6-4-1-5',
};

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
  const [subTool, setSubTool] = useState<SubToolId>('cards');
  const [lastLiveNote, setLastLiveNote] = useState<string>('READY');

  // --- Cards state ---
  const [selectedCardIdx, setSelectedCardIdx] = useState<number>(0);
  const [viewedCardIds, setViewedCardIds] = useState<TheoryCardId[]>([]);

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
  const [cofActiveMidis, setCofActiveMidis] = useState<number[]>(() =>
    KEY_SIGNATURES.C.diatonicChords[0]?.midis ?? [60, 64, 67],
  );
  const [cofPreferFlat, setCofPreferFlat] = useState<boolean>(false);
  const [cofActiveLabel, setCofActiveLabel] = useState<string>('I C');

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
  }, [stopScalePlayback, stopChordPlayback, stopSymbolPlayback, stopPianoReplay]);

  useEffect(() => {
    return () => stopAllPlayback();
  }, [stopAllPlayback]);

  useEffect(() => {
    stopScalePlayback();
  }, [scaleIdx, hand, speed, stopScalePlayback]);

  // --- Derived values ---
  const seenCount = THEORY_CARDS.filter(
    (card) => props.prefs.seenIntroIds.includes(card.id) || viewedCardIds.includes(card.id),
  ).length;
  const focusedCard = THEORY_CARDS[selectedCardIdx] ?? THEORY_CARDS[0]!;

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
    ? getChordPitches(activeProgChord, 0).some((p) => p.accidental < 0) || activeProgChord.id === 'F'
    : chordPreferFlat;
  const chordRecipe = getChordIntervalRecipe(activeChordDisplay.quality);
  const activeChordRootNotesLabel = activeChordDisplay.inversions[0]
    .map((p) => p.label)
    .join(' · ');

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

  const visibleSymbols =
    symbolCat === 'all'
      ? MUSIC_SYMBOLS
      : MUSIC_SYMBOLS.filter((s) => s.category === symbolCat);
  const clampedSymbolIdx = Math.min(selectedSymbolIdx, Math.max(0, visibleSymbols.length - 1));

  // --- Handlers: Cards ---
  const handleOpenCard = (cardId: TheoryCardId, idx?: number) => {
    if (idx !== undefined) setSelectedCardIdx(idx);
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    setViewedCardIds((prev) => (prev.includes(cardId) ? prev : [...prev, cardId]));
    if (!props.prefs.seenIntroIds.includes(cardId)) {
      props.onUpdatePrefs({
        seenIntroIds: [...props.prefs.seenIntroIds, cardId],
      });
    }
    props.onOpenTheoryCard?.(cardId);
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

  // --- Handlers: Circle of Fifths ---
  const handleCofActiveMidisChange = useCallback(
    (midis: number[], preferFlat: boolean, label?: string) => {
      setCofActiveMidis(midis);
      setCofPreferFlat(preferFlat);
      if (label) setCofActiveLabel(label);
    },
    [],
  );

  const stepCofKey = (delta: number) => {
    const idx = CIRCLE_OF_FIFTHS_ORDER.indexOf(cofKey);
    const nextIdx = (idx + delta + CIRCLE_OF_FIFTHS_ORDER.length) % CIRCLE_OF_FIFTHS_ORDER.length;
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
    setLastLiveNote(key.pitch.name);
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

  // --- Sub-tool switcher ---
  const handleSwitchSubTool = (next: SubToolId) => {
    if (next === subTool) return;
    stopAllPlayback();
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    setSubTool(next);
  };

  // --- Braun Control Strip context-aware mapping ---
  let rockerLabel = '切课 − / +';
  let onRockerMinus = () =>
    setSelectedCardIdx((i) => (i - 1 + THEORY_CARDS.length) % THEORY_CARDS.length);
  let onRockerPlus = () => setSelectedCardIdx((i) => (i + 1) % THEORY_CARDS.length);
  let actionLabel = '打开当前卡';
  let actionTestId: string | undefined;
  let onAction = () => handleOpenCard(focusedCard.id);
  let stripCombo = seenCount;

  if (subTool === 'scales') {
    rockerLabel = '调式 − / +';
    onRockerMinus = () =>
      setScaleIdx((i) => (i - 1 + BEGINNER_SCALES.length) % BEGINNER_SCALES.length);
    onRockerPlus = () => setScaleIdx((i) => (i + 1) % BEGINNER_SCALES.length);
    actionLabel = isScalePlaying ? '停止演示' : '演示指法';
    actionTestId = 'scale-play-btn';
    onAction = handlePlayScale;
    stripCombo = scalePlayingIdx !== null ? scalePlayingIdx + 1 : scaleIdx + 1;
  } else if (subTool === 'chords') {
    rockerLabel = '和弦 − / +';
    onRockerMinus = () =>
      handleSelectChord((chordIdx - 1 + BEGINNER_CHORDS.length) % BEGINNER_CHORDS.length);
    onRockerPlus = () => handleSelectChord((chordIdx + 1) % BEGINNER_CHORDS.length);
    actionLabel = '琶音试听';
    onAction = () => playCurrentChord(125);
    stripCombo = playingProgIdx !== null && progStepIdx !== null ? progStepIdx + 1 : chordIdx + 1;
  } else if (subTool === 'symbols') {
    rockerLabel = '记号 − / +';
    onRockerMinus = () => {
      const next = (clampedSymbolIdx - 1 + visibleSymbols.length) % visibleSymbols.length;
      setSelectedSymbolIdx(next);
      const item = visibleSymbols[next];
      if (item) handlePlaySymbol(item, next);
    };
    onRockerPlus = () => {
      const next = (clampedSymbolIdx + 1) % visibleSymbols.length;
      setSelectedSymbolIdx(next);
      const item = visibleSymbols[next];
      if (item) handlePlaySymbol(item, next);
    };
    actionLabel = '听对比';
    onAction = handlePlaySymbolContrast;
    stripCombo = playingSymbolId ? 5 : clampedSymbolIdx + 1;
  } else if (subTool === 'cof') {
    rockerLabel = '调性 − / +';
    onRockerMinus = () => stepCofKey(-1);
    onRockerPlus = () => stepCofKey(1);
    actionLabel = '琶音试听';
    onAction = () => {
      audioEngine.unlock();
      triggerHaptic('tap');
      audioEngine.playChord(cofActiveMidis, { arpeggiateMs: 120, durationSec: 1.05, velocity: 0.76 });
    };
    stripCombo = (CIRCLE_OF_FIFTHS_ORDER.indexOf(cofKey) % 5) + 1;
  } else if (subTool === 'piano') {
    rockerLabel = '八度 − / +';
    onRockerMinus = () => {
      const idx = PIANO_MODES.indexOf(pianoViewMode);
      handleChangePianoViewMode(PIANO_MODES[(idx - 1 + PIANO_MODES.length) % PIANO_MODES.length]!);
    };
    onRockerPlus = () => {
      const idx = PIANO_MODES.indexOf(pianoViewMode);
      handleChangePianoViewMode(PIANO_MODES[(idx + 1) % PIANO_MODES.length]!);
    };
    actionLabel = isRecording ? '停止录音' : '录音';
    actionTestId = 'mini-rec-btn';
    onAction = handleToggleRecord;
    stripCombo = recorded.length;
  }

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
  let deckRightLabel = `KEY ${lastLiveNote}`;
  let kbOnPress = (midi: number, key: KeyRect) => {
    audioEngine.unlock();
    triggerHaptic('tap');
    audioEngine.playNote(midi, { durationSec: 0.75, velocity: 0.78, mechanicalClick: true });
    setLastLiveNote(key.pitch.name);
  };
  let kbOnRelease: ((midi: number) => void) | undefined;

  if (subTool === 'cards') {
    kbDotMidis = focusedCard.initialHighlightMidis ?? [60, 65];
    kbHintLevel = 'beginner';
    deckRightLabel = `CARD ${String(selectedCardIdx + 1).padStart(2, '0')} · ${lastLiveNote}`;
  } else if (subTool === 'scales') {
    kbStartMidi = scalePitches[0]!.midi;
    kbWhiteKeyCount = 8;
    kbPreferFlat = scalePreferFlat;
    kbHintLevel = 'beginner';
    kbFingerLabels = scaleFingerLabels;
    kbHighlightMidis = activeScaleMidi !== undefined ? [activeScaleMidi] : [];
    kbCorrectMidis =
      turnScaleMidi !== undefined && activeScaleMidi !== turnScaleMidi ? [turnScaleMidi] : [];
    deckRightLabel = `${scale.nameZh} · ${hand === 'right' ? 'RH' : 'LH'}`;
    kbOnPress = (midi, key) => {
      audioEngine.unlock();
      triggerHaptic('tap');
      audioEngine.playNote(midi, { durationSec: 0.7, velocity: 0.78, mechanicalClick: true });
      setLastLiveNote(key.pitch.name);
      const foundIdx = scalePitches.findIndex((p) => p.midi === midi);
      if (foundIdx !== -1) setScalePlayingIdx(foundIdx);
    };
  } else if (subTool === 'chords') {
    const isProgActive = playingProgIdx !== null && progHighlightMidis.length > 0;
    kbStartMidi = isProgActive ? 60 : computeChordKeyboardStartMidi(chordMidis);
    kbWhiteKeyCount = isProgActive ? 10 : 8;
    kbPreferFlat = chordKeybedPreferFlat;
    kbHintLevel = 'beginner';
    kbDotMidis = activeChordDotMidis;
    kbHighlightMidis = soundingChordMidis;
    deckRightLabel = `${activeChordDisplay.symbol} · ${INVERSION_SHORT_LABELS[activeChordInvDisplay]}`;
  } else if (subTool === 'symbols') {
    kbStartMidi =
      symbolActiveMidis.length > 0 ? computeChordKeyboardStartMidi(symbolActiveMidis) : 60;
    kbDotMidis = symbolActiveMidis;
    kbHighlightMidis = symbolActiveMidis;
    kbHintLevel = 'beginner';
    deckRightLabel = playingSymbolId ? `DEMO · ${playingSymbolId.toUpperCase()}` : `SYMBOL · ${lastLiveNote}`;
  } else if (subTool === 'cof') {
    kbStartMidi = computeChordKeyboardStartMidi(cofActiveMidis);
    kbWhiteKeyCount = 8;
    kbPreferFlat = cofPreferFlat;
    kbHintLevel = 'beginner';
    kbDotMidis = cofActiveMidis;
    deckRightLabel = `${cofKey} MAJ · ${cofActiveLabel}`;
  } else if (subTool === 'piano') {
    kbMode = pianoViewMode === 'dual' ? 'dual-row' : 'single-octave';
    kbStartMidi = pianoViewMode === 'c3' ? 48 : 60;
    kbWhiteKeyCount = 8;
    kbHintLevel = props.prefs.hintLevel;
    kbDotMidis = replayMidis;
    kbHighlightMidis = replayMidis;
    deckRightLabel =
      pianoViewMode === 'dual' ? 'DUAL C3-C5' : pianoViewMode === 'c3' ? 'BASS C3-C4' : 'MID C4-C5';
    kbOnPress = handlePianoPress;
    kbOnRelease = handlePianoRelease;
  }

  return (
    <>
      {/* Zone 2: Stepped Dark Bezel Well + 1-Bit Reflective Sharp Memory LCD */}
      <section class="pk-screen-well">
        <div class="pk-bezel-bar">
          <span>SHARP MEMORY LCD · 1-BIT</span>
          <span>THEORY BANK</span>
        </div>

        <div class="pk-lcd">
          {props.shutterTick ? <div key={props.shutterTick} class="pk-lcd-shutter" /> : null}

          <div class="lcd-statusbar" style={{ paddingBottom: '6px', flexShrink: 0 }}>
            <div
              role="tablist"
              aria-label="乐理与工具箱模块切换"
              class="lcd-subtabs"
              style={{ width: '100%', justifyContent: 'space-between' }}
            >
              {SUB_TOOLS.map((tool) => {
                const active = subTool === tool.id;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`theory-sub-${tool.id}`}
                    class={`lcd-btn${active ? ' active' : ''}`}
                    style={{
                      flex: 1,
                      minHeight: '23px',
                      padding: '1px 4px',
                      fontSize: '11px',
                    }}
                    onClick={() => handleSwitchSubTool(tool.id)}
                  >
                    {tool.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 1. 卡片 (Theory Cartridge Index) */}
          {subTool === 'cards' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', flex: 1 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {THEORY_CARDS.map((card, idx) => {
                  const seen =
                    props.prefs.seenIntroIds.includes(card.id) || viewedCardIds.includes(card.id);
                  const focused = idx === selectedCardIdx;
                  const idxLabel = String(idx + 1).padStart(2, '0');
                  return (
                    <button
                      key={card.id}
                      type="button"
                      data-testid={`theory-card-${card.id}`}
                      onClick={() => handleOpenCard(card.id, idx)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                        width: '100%',
                        textAlign: 'left',
                        padding: '4px 7px',
                        borderRadius: '3px',
                        border: focused
                          ? '1.5px solid var(--lcd-ink)'
                          : '1px solid rgba(24, 26, 23, 0.35)',
                        background: focused ? 'rgba(24, 26, 23, 0.1)' : 'transparent',
                        color: 'var(--lcd-ink)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                        <span class="mono tnum" style={{ fontSize: '10.5px', fontWeight: 800 }}>
                          {focused ? '▸' : ' '}
                          {idxLabel}
                        </span>
                        <span
                          style={{
                            fontSize: '12px',
                            fontWeight: focused ? 800 : 700,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {card.title}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                        {seen ? (
                          <span class="lcd-inv-tag" style={{ padding: '1px 5px', fontSize: '9.5px' }}>
                            已读
                          </span>
                        ) : (
                          <span class="mono" style={{ fontSize: '10px', color: 'var(--lcd-mid)' }}>
                            OPEN
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div class="lcd-footer">
                <span
                  style={{
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    fontSize: '10.5px',
                  }}
                >
                  {focusedCard.subtitle}
                </span>
                <span class="mono tnum" style={{ flexShrink: 0 }}>
                  {seenCount}/{THEORY_CARDS.length} 已读
                </span>
              </div>
            </div>
          )}

          {/* 2. 音阶 (Scales & Fingering) */}
          {subTool === 'scales' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
              <div class="row-between" style={{ gap: '4px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: '3px' }}>
                  {BEGINNER_SCALES.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      class={`lcd-btn mono${idx === scaleIdx ? ' active' : ''}`}
                      style={{ minHeight: '23px', padding: '1px 6px', fontSize: '11px' }}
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

                <div style={{ display: 'flex', gap: '3px' }}>
                  <button
                    type="button"
                    class={`lcd-btn${hand === 'right' ? ' active' : ''}`}
                    style={{ minHeight: '23px', padding: '1px 5px', fontSize: '10.5px' }}
                    onClick={() => setHand('right')}
                  >
                    右手
                  </button>
                  <button
                    type="button"
                    class={`lcd-btn${hand === 'left' ? ' active' : ''}`}
                    style={{ minHeight: '23px', padding: '1px 5px', fontSize: '10.5px' }}
                    onClick={() => setHand('left')}
                  >
                    左手
                  </button>
                  <button
                    type="button"
                    class={`lcd-btn${speed === 'slow' ? ' active' : ''}`}
                    style={{ minHeight: '23px', padding: '1px 5px', fontSize: '10.5px' }}
                    onClick={() => setSpeed('slow')}
                  >
                    慢
                  </button>
                  <button
                    type="button"
                    class={`lcd-btn${speed === 'medium' ? ' active' : ''}`}
                    style={{ minHeight: '23px', padding: '1px 5px', fontSize: '10.5px' }}
                    onClick={() => setSpeed('medium')}
                  >
                    中
                  </button>
                </div>
              </div>

              <div
                style={{
                  border: '1.5px solid var(--lcd-ink)',
                  borderRadius: '3px',
                  padding: '2px 4px',
                  background: 'var(--lcd-bg)',
                }}
              >
                <StaffView
                  mode={hand === 'right' ? 'treble' : 'bass'}
                  keySignature={scale.keySignature}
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
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {scaleTurnTip}
                </span>
              </div>

              <div class="lcd-footer">
                <span class="mono tnum">指法 {scaleFingerings.join('-')}</span>
                <span style={{ fontSize: '10.5px' }}>{scale.nameZh}</span>
              </div>
            </div>
          )}

          {/* 3. 和弦 (Chords & 4-Progression Strip) */}
          {subTool === 'chords' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', flex: 1 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                  gap: '4px',
                }}
              >
                {BEGINNER_CHORDS.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`chord-chip-${c.id}`}
                    class={`lcd-btn mono${idx === chordIdx && playingProgIdx === null ? ' active' : ''}`}
                    style={{ minHeight: '28px', padding: '2px 4px', fontSize: '11px' }}
                    onClick={() => handleSelectChord(idx)}
                  >
                    {c.symbol}
                  </button>
                ))}
              </div>

              <div class="row-between" style={{ gap: '4px' }}>
                <div style={{ display: 'flex', gap: '3px' }}>
                  {([0, 1, 2] as const).map((inv) => (
                    <button
                      key={inv}
                      type="button"
                      data-testid={`chord-inv-${inv}`}
                      class={`lcd-btn${inversion === inv ? ' active' : ''}`}
                      style={{ minHeight: '24px', padding: '1px 6px', fontSize: '10.5px' }}
                      onClick={() => handleSelectInversion(inv)}
                    >
                      {INVERSION_SHORT_LABELS[inv]}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: '3px' }}>
                  <button
                    type="button"
                    data-testid="chord-play-block"
                    class="lcd-btn"
                    style={{ minHeight: '24px', padding: '1px 6px', fontSize: '10.5px' }}
                    onClick={() => playCurrentChord(0)}
                  >
                    齐奏
                  </button>
                  <button
                    type="button"
                    data-testid="chord-play-arp"
                    class="lcd-btn"
                    style={{ minHeight: '24px', padding: '1px 6px', fontSize: '10.5px' }}
                    onClick={() => playCurrentChord(125)}
                  >
                    琶音
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(122px, 41%) minmax(0, 1fr)',
                  gap: '6px',
                  alignItems: 'center',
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
                    maxHeight={106}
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

                {/* Compact 4-progression strip */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                    gap: '4px',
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

              {/* 1-line 1-bit Interval Structure Strip */}
              <div
                class="lcd-widget-box"
                data-testid="chord-interval-strip"
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '6px',
                  padding: '4px 6px',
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

              <div class="lcd-footer">
                <span class="mono">
                  {activeChordDisplay.symbol} ({activeChordPitchesDisplay.map((p) => p.label).join('-')})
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

          {/* 4. 记号 (Musical Symbols Lookup) */}
          {subTool === 'symbols' && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                flex: '1 1 0px',
                minHeight: 0,
              }}
            >
              <div class="row-between" style={{ gap: '4px', flexShrink: 0 }}>
                <div style={{ display: 'flex', gap: '3px' }}>
                  {SYMBOL_SHORT_CATS.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      class={`lcd-btn${symbolCat === cat.id ? ' active' : ''}`}
                      style={{ minHeight: '22px', padding: '1px 7px', fontSize: '10.5px' }}
                      onClick={() => {
                        audioEngine.playMechanicalClick('switch');
                        setSymbolCat(cat.id);
                        setSelectedSymbolIdx(0);
                      }}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                <span class="mono tnum" style={{ fontSize: '10px', fontWeight: 700 }}>
                  {visibleSymbols.length} 项
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '3px',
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
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`试听 ${item.nameZh}：${item.demoHint}`}
                      onClick={() => handlePlaySymbol(item, idx)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handlePlaySymbol(item, idx);
                        }
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                        padding: '4px 6px',
                        flexShrink: 0,
                        cursor: 'pointer',
                        borderRadius: '3px',
                        border: isPlaying || isSelected
                          ? '1.5px solid var(--lcd-ink)'
                          : '1px solid rgba(24, 26, 23, 0.3)',
                        background: isPlaying
                          ? 'var(--lcd-ink)'
                          : isSelected
                            ? 'rgba(24, 26, 23, 0.08)'
                            : 'transparent',
                        color: isPlaying ? 'var(--lcd-bg)' : 'var(--lcd-ink)',
                        textShadow: isPlaying ? 'none' : undefined,
                      }}
                    >
                      <span
                        class="mono"
                        style={{
                          width: '44px',
                          flexShrink: 0,
                          fontSize: '12px',
                          fontWeight: 800,
                          fontStyle: item.category === 'dynamics' ? 'italic' : 'normal',
                          textAlign: 'center',
                        }}
                      >
                        {item.glyph}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '11.5px', fontWeight: 800, lineHeight: 1.2 }}>
                          {item.nameZh}
                        </div>
                        <div
                          style={{
                            fontSize: '9.5px',
                            opacity: isPlaying ? 0.88 : 0.78,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {item.demoHint}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid={`symbol-demo-${item.id}`}
                        class={`lcd-btn${isPlaying ? ' active' : ''}`}
                        style={{
                          minHeight: '22px',
                          padding: '1px 7px',
                          fontSize: '10px',
                          flexShrink: 0,
                          borderColor: isPlaying ? 'var(--lcd-bg)' : 'var(--lcd-ink)',
                          background: isPlaying ? 'var(--lcd-bg)' : 'transparent',
                          color: isPlaying ? 'var(--lcd-ink)' : 'var(--lcd-ink)',
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePlaySymbol(item, idx);
                        }}
                      >
                        {isPlaying ? '播放中' : '试听'}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div class="lcd-footer" style={{ flexShrink: 0 }}>
                <span style={{ fontSize: '10px' }}>↓ 共 {visibleSymbols.length} 项，上下滑动 · 点击试听</span>
                <span style={{ fontSize: '10px', flexShrink: 0 }}>
                  {playingSymbolId ? '播放中' : '就绪'}
                </span>
              </div>
            </div>
          )}

          {/* 5. 五度圈 (1-Bit Architectural Circle of Fifths) */}
          {subTool === 'cof' && (
            <CircleOfFifthsView
              prefs={props.prefs}
              selectedKey={cofKey}
              onSelectKey={setCofKey}
              onActiveMidisChange={handleCofActiveMidisChange}
            />
          )}

          {/* 6. 自由小琴 (1-Bit Tape-Recorder Mini Piano + Live Staff Echo) */}
          {subTool === 'piano' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flex: 1 }}>
              <div class="row-between" style={{ gap: '6px' }}>
                <span
                  class="lcd-inv-tag mono"
                  style={
                    isRecording
                      ? { letterSpacing: '0.06em', padding: '1px 5px', fontSize: '10px' }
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
                style={{ padding: '3px 5px', gap: '2px' }}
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
                  height={pianoViewMode === 'dual' ? 228 : undefined}
                  maxHeight={pianoViewMode === 'dual' ? 148 : 138}
                  showAnchorGuides={true}
                  notes={pianoStaffNotes}
                  ariaLabel="自由小琴实时五线谱"
                />
              </div>

              {pianoViewMode !== 'dual' && (
                <RegisterMiniMap
                  rangeStartMidi={pianoViewMode === 'c3' ? 48 : 60}
                  rangeEndMidi={pianoViewMode === 'c3' ? 60 : 72}
                  activeMidis={
                    replayMidis.length > 0 ? replayMidis : latestStaffEntryMidis
                  }
                  label="88键音域定位"
                />
              )}

              <div class="row-between" style={{ gap: '4px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: '3px' }} role="group" aria-label="切换键盘音区">
                  {(
                    [
                      { id: 'c3', label: '低音 C3' },
                      { id: 'c4', label: '中音 C4' },
                      { id: 'dual', label: '双排' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      class={`lcd-btn${pianoViewMode === m.id ? ' active' : ''}`}
                      style={{ minHeight: '24px', padding: '1px 6px', fontSize: '10.5px' }}
                      onClick={() => {
                        audioEngine.playMechanicalClick('switch');
                        handleChangePianoViewMode(m.id);
                      }}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: '4px' }}>
                  <button
                    type="button"
                    class={`lcd-btn${isReplaying ? ' active' : ''}`}
                    data-testid="mini-replay-btn"
                    disabled={recorded.length === 0}
                    style={
                      recorded.length === 0
                        ? { opacity: 0.4, cursor: 'not-allowed', minHeight: '24px', padding: '1px 7px', fontSize: '10.5px' }
                        : { minHeight: '24px', padding: '1px 7px', fontSize: '10.5px' }
                    }
                    onClick={handlePianoReplay}
                  >
                    {isReplaying ? '■ 停止' : '▶ 回放'}
                  </button>
                  <button
                    type="button"
                    class="lcd-btn"
                    disabled={recorded.length === 0 && recentPianoEntries.length === 0 && !isRecording}
                    style={
                      recorded.length === 0 && recentPianoEntries.length === 0 && !isRecording
                        ? { opacity: 0.4, cursor: 'not-allowed', minHeight: '24px', padding: '1px 7px', fontSize: '10.5px' }
                        : { minHeight: '24px', padding: '1px 7px', fontSize: '10.5px' }
                    }
                    onClick={handlePianoClear}
                  >
                    清空
                  </button>
                </div>
              </div>

              <div class="lcd-footer" style={{ paddingTop: '4px', fontSize: '10px' }}>
                <span>支持多指和弦与滑奏</span>
                <span>橙键录音</span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Zone 3: Braun ET66 Tactile Function Strip */}
      <BraunControlStrip
        combo={stripCombo}
        hideCombo={true}
        rockerLabel={rockerLabel}
        onRockerMinus={onRockerMinus}
        onRockerPlus={onRockerPlus}
        actionLabel={actionLabel}
        actionTestId={actionTestId}
        onAction={onAction}
        muted={props.prefs.muted}
        onToggleMute={() => props.onUpdatePrefs({ muted: !props.prefs.muted })}
      />

      {/* Zone 4: Always-Live Mechanical Piano Keybed */}
      <LowerHardwareDeck leftLabel="MOD-A · MECHANICAL KEYBED" rightLabel={deckRightLabel}>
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
