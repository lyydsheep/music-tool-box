import { useEffect, useRef, useState } from 'preact/hooks';
import { THEORY_CARDS, TheoryCardId } from '../../core/catalog/theoryCards';
import {
  BEGINNER_CHORDS,
  BEGINNER_SCALES,
  INVERSION_LABELS,
  InversionIndex,
  POP_PROGRESSIONS,
  getChordById,
  getChordPitches,
} from '../../core/catalog/chordsAndScales';
import {
  MUSIC_SYMBOLS,
  MusicSymbolItem,
  SYMBOL_CATEGORY_LABELS,
  SymbolCategory,
} from '../../core/catalog/symbols';
import { KeyRect } from '../../core/engraving/keyboardLayout';
import { KEY_SIGNATURES } from '../../core/music/keys';
import { isBlackKeyMidi, pitchFromMidi } from '../../core/music/pitch';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { UserPreferences } from '../../adapters/preferences';
import { CircleOfFifthsView } from '../components/CircleOfFifthsView';
import { PianoKeyboard } from '../components/PianoKeyboard';
import { StaffView } from '../components/StaffView';

export interface TheoryToolboxPageProps {
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  onOpenTheoryCard?: (cardId: string) => void;
}

type SubToolId = 'cards' | 'scales' | 'chords' | 'symbols' | 'cof' | 'piano';

interface RecordedNote {
  midi: number;
  deltaMs: number;
  durationMs: number;
}

const SUB_TOOLS: readonly { id: SubToolId; label: string }[] = [
  { id: 'cards', label: '乐理速查' },
  { id: 'scales', label: '音阶指法' },
  { id: 'chords', label: '和弦进行' },
  { id: 'symbols', label: '记号速查' },
  { id: 'cof', label: '五度圈' },
  { id: 'piano', label: '自由钢琴' },
];

function computeChordKeyboardStartMidi(midis: readonly number[]): number {
  const minMidi = Math.min(...midis);
  const maxMidi = Math.max(...midis);
  if (minMidi >= 60 && maxMidi <= 72) return 60;
  return isBlackKeyMidi(minMidi) ? minMidi - 1 : minMidi;
}

export function TheoryToolboxPage(props: TheoryToolboxPageProps) {
  const [subTool, setSubTool] = useState<SubToolId>('cards');
  const [viewedCardIds, setViewedCardIds] = useState<TheoryCardId[]>([]);

  const handleOpenCard = (cardId: TheoryCardId) => {
    setViewedCardIds((prev) => (prev.includes(cardId) ? prev : [...prev, cardId]));
    if (!props.prefs.seenIntroIds.includes(cardId)) {
      props.onUpdatePrefs({
        seenIntroIds: [...props.prefs.seenIntroIds, cardId],
      });
    }
    props.onOpenTheoryCard?.(cardId);
  };

  const seenCount = THEORY_CARDS.filter(
    (card) => props.prefs.seenIntroIds.includes(card.id) || viewedCardIds.includes(card.id),
  ).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <header class="page-masthead">
        <div>
          <div class="page-kicker">THEORY &amp; REFERENCE</div>
          <h1 class="page-title">乐理工具</h1>
        </div>
      </header>

      <div
        role="tablist"
        aria-label="乐理与工具箱模块切换"
        class="underline-tabs"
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
              class={`underline-tab${active ? ' active' : ''}`}
              onClick={() => {
                triggerHaptic('tap');
                setSubTool(tool.id);
              }}
            >
              {tool.label}
            </button>
          );
        })}
      </div>

      {subTool === 'cards' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div class="section-rule">
            <h2 class="section-title">基础乐理速查卡</h2>
            <span class="section-sub mono tnum">
              {seenCount} / {THEORY_CARDS.length} 已读
            </span>
          </div>
          <p class="section-sub" style={{ marginBottom: '2px' }}>
            每课配有五线谱、键盘标注与实时示范音
          </p>

          <div class="editorial-list" style={{ borderTop: '1px solid var(--rule)' }}>
            {THEORY_CARDS.map((card, idx) => {
              const seen =
                props.prefs.seenIntroIds.includes(card.id) || viewedCardIds.includes(card.id);
              const idxLabel = String(idx + 1).padStart(2, '0');
              return (
                <button
                  key={card.id}
                  type="button"
                  class="editorial-row"
                  data-testid={`theory-card-${card.id}`}
                  onClick={() => handleOpenCard(card.id)}
                >
                  <span class="editorial-idx">{idxLabel}</span>
                  <div class="editorial-row-main">
                    <span class="editorial-row-title">{card.title}</span>
                    <span class="editorial-row-sub">{card.subtitle}</span>
                  </div>
                  <div class="editorial-row-meta">
                    {seen && (
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          color: 'var(--ok)',
                          fontFamily: 'var(--font-sans)',
                          fontWeight: 500,
                        }}
                      >
                        <span class="read-dot" aria-hidden="true" />
                        已读
                      </span>
                    )}
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 14 14"
                      aria-hidden="true"
                      style={{ color: 'var(--ink-3)', flexShrink: 0 }}
                    >
                      <path
                        d="M5 3.25L8.75 7L5 10.75"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.25"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                      />
                    </svg>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {subTool === 'scales' && <ScaleFingeringSection prefs={props.prefs} />}
      {subTool === 'chords' && <ChordDictionarySection prefs={props.prefs} />}
      {subTool === 'symbols' && <SymbolsLookupSection />}
      {subTool === 'cof' && <CircleOfFifthsView prefs={props.prefs} />}
      {subTool === 'piano' && <MiniPianoSection prefs={props.prefs} />}
    </div>
  );
}

/* ============================================================================
 * Point 15: Scale & Fingering Section
 * ========================================================================== */

function ScaleFingeringSection(props: { prefs: UserPreferences }) {
  const [scaleId, setScaleId] = useState<string>(BEGINNER_SCALES[0]!.id);
  const [hand, setHand] = useState<'right' | 'left'>('right');
  const [speed, setSpeed] = useState<'slow' | 'medium'>('slow');
  const [playingIdx, setPlayingIdx] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const timersRef = useRef<number[]>([]);

  const scale = BEGINNER_SCALES.find((s) => s.id === scaleId) ?? BEGINNER_SCALES[0]!;
  const pitches = hand === 'right' ? scale.pitches : scale.lhPitches;
  const fingerings = hand === 'right' ? scale.rhFingerings : scale.lhFingerings;
  const turnIndex = hand === 'right' ? scale.rhTurnIndex : scale.lhTurnIndex;
  const turnTip = hand === 'right' ? scale.rhTurnTip : scale.lhTurnTip;

  const stopPlayback = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    setIsPlaying(false);
    setPlayingIdx(null);
  };

  useEffect(() => {
    stopPlayback();
    return () => stopPlayback();
  }, [scaleId, hand, speed]);

  const handlePlayScale = () => {
    if (isPlaying) {
      stopPlayback();
      return;
    }
    audioEngine.unlock();
    triggerHaptic('tap');
    setIsPlaying(true);
    const stepMs = speed === 'slow' ? 620 : 380;

    pitches.forEach((p, idx) => {
      const id = window.setTimeout(() => {
        setPlayingIdx(idx);
        audioEngine.playNote(p.midi, {
          durationSec: (stepMs / 1000) * 1.05,
          velocity: idx === turnIndex ? 0.88 : 0.74,
        });
      }, idx * stepMs);
      timersRef.current.push(id);
    });

    const endId = window.setTimeout(() => {
      setIsPlaying(false);
      setPlayingIdx(null);
    }, pitches.length * stepMs + 240);
    timersRef.current.push(endId);
  };

  const fingerLabels: Record<number, string> = {};
  pitches.forEach((p, idx) => {
    fingerLabels[p.midi] = fingerings[idx] ?? '';
  });

  const activeMidi = playingIdx !== null ? pitches[playingIdx]?.midi : undefined;
  const turnMidi = pitches[turnIndex]?.midi;
  const isAtTurnPoint = playingIdx === turnIndex;
  const scalePreferFlat =
    pitches.some((p) => p.accidental < 0) || KEY_SIGNATURES[scale.keySignature].fifths < 0;

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div>
        <div class="section-rule">
          <h2 class="section-title">常用音阶与标准指法</h2>
          <span class="mono" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
            {scale.nameZh}
          </span>
        </div>
        <p class="section-sub" style={{ marginTop: '4px' }}>
          {scale.summaryZh}
        </p>
      </div>

      <div class="chip-row">
        {BEGINNER_SCALES.map((s) => (
          <button
            key={s.id}
            type="button"
            class={`chip${s.id === scale.id ? ' active' : ''}`}
            onClick={() => {
              triggerHaptic('tap');
              setScaleId(s.id);
            }}
          >
            {s.nameZh}
          </button>
        ))}
      </div>

      <div class="row-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
        <div class="segmented" role="group" aria-label="选择左右手">
          <button
            type="button"
            class={hand === 'right' ? 'active' : ''}
            onClick={() => setHand('right')}
          >
            右手上行
          </button>
          <button
            type="button"
            class={hand === 'left' ? 'active' : ''}
            onClick={() => setHand('left')}
          >
            左手上行
          </button>
        </div>

        <div class="segmented" role="group" aria-label="选择演示速度">
          <button
            type="button"
            class={speed === 'slow' ? 'active' : ''}
            onClick={() => setSpeed('slow')}
          >
            慢速
          </button>
          <button
            type="button"
            class={speed === 'medium' ? 'active' : ''}
            onClick={() => setSpeed('medium')}
          >
            中速
          </button>
        </div>
      </div>

      <div class="sheet-stage">
        <StaffView
          mode={hand === 'right' ? 'treble' : 'bass'}
          keySignature={scale.keySignature}
          notes={pitches.map((p, idx) => ({
            pitches: [p],
            clef: hand === 'right' ? 'treble' : 'bass',
            duration: 'quarter',
            highlight: playingIdx === idx ? 'active' : idx === turnIndex ? 'correct' : 'default',
            label: `${fingerings[idx]}指`,
          }))}
          ariaLabel={`${scale.nameZh}${hand === 'right' ? '右手' : '左手'}音阶五线谱`}
        />
      </div>

      <PianoKeyboard
        startMidi={pitches[0]!.midi}
        whiteKeyCount={8}
        preferFlat={scalePreferFlat}
        displayMode={props.prefs.displayMode}
        hintLevel="beginner"
        fingerLabels={fingerLabels}
        highlightMidis={activeMidi !== undefined ? [activeMidi] : []}
        correctMidis={turnMidi !== undefined && activeMidi !== turnMidi ? [turnMidi] : []}
        onPress={(midi) => {
          audioEngine.unlock();
          triggerHaptic('tap');
          audioEngine.playNote(midi, { durationSec: 0.7, velocity: 0.78 });
          const foundIdx = pitches.findIndex((p) => p.midi === midi);
          if (foundIdx !== -1) setPlayingIdx(foundIdx);
        }}
      />

      <div
        class={`feedback-box ${isAtTurnPoint ? 'correct' : 'info'}`}
        data-testid="scale-turn-callout"
      >
        <div style={{ fontWeight: 600 }}>
          {isAtTurnPoint ? '当前音：转指关键位置' : '转指要点'}
        </div>
        <div style={{ color: 'var(--ink-2)' }}>{turnTip}</div>
      </div>

      <div
        class="row-between"
        style={{ paddingTop: '12px', borderTop: '1px solid var(--rule)' }}
      >
        <div class="mono tnum" style={{ fontSize: '12px', color: 'var(--ink-2)', whiteSpace: 'nowrap' }}>
          指法：{fingerings.join('-')}
        </div>
        <button
          type="button"
          class={isPlaying ? 'primary-btn accent' : 'primary-btn'}
          data-testid="scale-play-btn"
          style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
          onClick={handlePlayScale}
        >
          {isPlaying ? '停止演示' : '演示指法'}
        </button>
      </div>
    </section>
  );
}

/* ============================================================================
 * Point 16: Chord Dictionary & Pop Progressions Section
 * ========================================================================== */

function ChordDictionarySection(props: { prefs: UserPreferences }) {
  const [selectedChordId, setSelectedChordId] = useState<string>(BEGINNER_CHORDS[0]!.id);
  const [inversion, setInversion] = useState<InversionIndex>(0);
  const [playingProgIdx, setPlayingProgIdx] = useState<number | null>(null);
  const [progStepIdx, setProgStepIdx] = useState<number | null>(null);
  const [progHighlightMidis, setProgHighlightMidis] = useState<number[]>([]);
  const timersRef = useRef<number[]>([]);

  const chord = getChordById(selectedChordId) ?? BEGINNER_CHORDS[0]!;
  const chordPitches = getChordPitches(chord, inversion);
  const chordMidis = chordPitches.map((p) => p.midi);
  const chordStartMidi = computeChordKeyboardStartMidi(chordMidis);
  const chordPreferFlat = chordPitches.some((p) => p.accidental < 0) || chord.id === 'F';
  const activeProgChord =
    playingProgIdx !== null && progStepIdx !== null
      ? getChordById(POP_PROGRESSIONS[playingProgIdx]?.chordIds[progStepIdx] ?? '')
      : undefined;
  const progPreferFlat = activeProgChord
    ? getChordPitches(activeProgChord, 0).some((p) => p.accidental < 0) || activeProgChord.id === 'F'
    : false;

  const stopProg = () => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    setPlayingProgIdx(null);
    setProgStepIdx(null);
    setProgHighlightMidis([]);
  };

  useEffect(() => {
    return () => stopProg();
  }, []);

  const playCurrentChord = (arpeggiateMs = 0, targetChord = chord, targetInv = inversion) => {
    const pitches = getChordPitches(targetChord, targetInv);
    audioEngine.unlock();
    triggerHaptic('tap');
    audioEngine.playChord(
      pitches.map((p) => p.midi),
      { arpeggiateMs, durationSec: 1.15, velocity: 0.76 },
    );
  };

  const handleSelectChord = (id: string) => {
    const next = getChordById(id);
    if (!next) return;
    setSelectedChordId(id);
    playCurrentChord(0, next, inversion);
  };

  const handleSelectInversion = (inv: InversionIndex) => {
    setInversion(inv);
    playCurrentChord(0, chord, inv);
  };

  const handlePlayProgression = (progIdx: number) => {
    if (playingProgIdx === progIdx) {
      stopProg();
      return;
    }
    stopProg();
    const prog = POP_PROGRESSIONS[progIdx];
    if (!prog) return;
    audioEngine.unlock();
    triggerHaptic('tap');
    setPlayingProgIdx(progIdx);

    const stepMs = 820;
    prog.chordIds.forEach((cid, step) => {
      const id = window.setTimeout(() => {
        const spec = getChordById(cid);
        if (!spec) return;
        const midis = getChordPitches(spec, 0).map((p) => p.midi);
        setProgStepIdx(step);
        setProgHighlightMidis(midis);
        audioEngine.playChord(midis, { durationSec: 0.78, velocity: 0.74 });
      }, step * stepMs);
      timersRef.current.push(id);
    });

    const endId = window.setTimeout(() => {
      setPlayingProgIdx(null);
      setProgStepIdx(null);
      setProgHighlightMidis([]);
    }, prog.chordIds.length * stepMs + 220);
    timersRef.current.push(endId);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      <section style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div>
          <div class="section-rule">
            <h2 class="section-title">常用三和弦字典与转位</h2>
            <span class="mono" style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ink)' }}>
              {chord.symbol}
            </span>
          </div>
          <p class="section-sub" style={{ marginTop: '4px' }}>
            选择和弦与转位，在谱面和琴键上查看组成音
          </p>
        </div>

        <div class="chip-row">
          {BEGINNER_CHORDS.map((c) => (
            <button
              key={c.id}
              type="button"
              class={`chip${c.id === chord.id ? ' active' : ''}`}
              data-testid={`chord-chip-${c.id}`}
              onClick={() => handleSelectChord(c.id)}
            >
              {c.symbol}
            </button>
          ))}
        </div>

        <div class="row-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div class="segmented" role="group" aria-label="和弦转位">
            {([0, 1, 2] as const).map((inv) => (
              <button
                key={inv}
                type="button"
                class={inversion === inv ? 'active' : ''}
                data-testid={`chord-inv-${inv}`}
                onClick={() => handleSelectInversion(inv)}
              >
                {INVERSION_LABELS[inv]}
              </button>
            ))}
          </div>

          <div class="row-wrap" style={{ gap: '6px' }}>
            <button
              type="button"
              class="secondary-btn"
              data-testid="chord-play-block"
              style={{ minHeight: '34px', padding: '5px 11px', fontSize: '12px' }}
              onClick={() => playCurrentChord(0)}
            >
              柱式齐奏
            </button>
            <button
              type="button"
              class="secondary-btn"
              data-testid="chord-play-arp"
              style={{ minHeight: '34px', padding: '5px 11px', fontSize: '12px' }}
              onClick={() => playCurrentChord(130)}
            >
              分解琶音
            </button>
          </div>
        </div>

        <div class="sheet-stage">
          <StaffView
            mode="treble"
            notes={[
              {
                pitches: chordPitches,
                duration: 'whole',
                highlight: 'active',
                label: `${chord.symbol} (${INVERSION_LABELS[inversion]})`,
              },
            ]}
            ariaLabel={`${chord.nameZh}${INVERSION_LABELS[inversion]}五线谱`}
          />
        </div>

        <PianoKeyboard
          startMidi={chordStartMidi}
          whiteKeyCount={8}
          preferFlat={chordPreferFlat}
          displayMode={props.prefs.displayMode}
          hintLevel="beginner"
          highlightMidis={chordMidis}
          onPress={(midi) => {
            audioEngine.unlock();
            triggerHaptic('tap');
            audioEngine.playNote(midi, { durationSec: 0.7, velocity: 0.78 });
          }}
        />

        <div class="feedback-box info">
          <div style={{ fontWeight: 600 }}>
            {chord.nameZh} · {INVERSION_LABELS[inversion]}
            <span class="mono" style={{ marginLeft: '8px', fontSize: '12px', color: 'var(--ink-2)' }}>
              {chordPitches.map((p) => p.label).join(' – ')}
            </span>
          </div>
          <div style={{ color: 'var(--ink-2)' }}>{chord.feelingZh}</div>
        </div>
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div>
          <div class="section-rule">
            <h3 class="section-title">经典流行伴奏和弦进行</h3>
            <span class="section-sub mono tnum">{POP_PROGRESSIONS.length} 组</span>
          </div>
          <p class="section-sub" style={{ marginTop: '4px' }}>
            连续试听 4 个和弦并观察键盘上的和声移动
          </p>
        </div>

        <div class="editorial-list" style={{ borderTop: '1px solid var(--rule)' }}>
          {POP_PROGRESSIONS.map((prog, idx) => {
            const active = playingProgIdx === idx;
            return (
              <div
                key={prog.id}
                style={{
                  borderBottom: '1px solid var(--rule)',
                  background: active ? 'var(--accent-tint)' : 'transparent',
                  padding: '12px 6px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  transition: 'background 0.12s',
                }}
              >
                <div class="row-between" style={{ alignItems: 'flex-start' }}>
                  <div style={{ display: 'flex', gap: '12px', minWidth: 0 }}>
                    <span class="editorial-idx" style={{ paddingTop: '2px' }}>
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink)' }}>
                        {prog.nameZh}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--ink-2)', marginTop: '2px' }}>
                        {prog.vibeZh}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    class={active ? 'primary-btn accent' : 'secondary-btn'}
                    data-testid={`prog-play-${idx}`}
                    style={{
                      flexShrink: 0,
                      minHeight: '34px',
                      padding: '5px 11px',
                      fontSize: '12px',
                    }}
                    onClick={() => handlePlayProgression(idx)}
                  >
                    {active ? '停止' : '播放进行'}
                  </button>
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '6px',
                    paddingLeft: '42px',
                  }}
                >
                  {prog.chordIds.map((cid, cIdx) => {
                    const isCurrent = active && progStepIdx === cIdx;
                    return (
                      <span
                        key={`${prog.id}-${cIdx}`}
                        class="mono"
                        style={{
                          fontSize: '12px',
                          fontWeight: isCurrent ? 700 : 500,
                          color: isCurrent ? 'var(--bg-paper)' : 'var(--ink)',
                          background: isCurrent ? 'var(--accent)' : 'var(--bg-tint)',
                          borderRadius: '4px',
                          padding: '2px 8px',
                        }}
                      >
                        {cid}
                      </span>
                    );
                  })}
                  <span class="mono" style={{ fontSize: '11px', color: 'var(--ink-3)', marginLeft: '4px' }}>
                    {prog.numerals}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <PianoKeyboard
          startMidi={60}
          whiteKeyCount={10}
          preferFlat={progPreferFlat}
          displayMode={props.prefs.displayMode}
          hintLevel="beginner"
          highlightMidis={progHighlightMidis}
          onPress={(midi) => {
            audioEngine.unlock();
            triggerHaptic('tap');
            audioEngine.playNote(midi, { durationSec: 0.7, velocity: 0.75 });
          }}
        />
      </section>
    </div>
  );
}

/* ============================================================================
 * Point 17: Musical Symbols Lookup Section
 * ========================================================================== */

function SymbolsLookupSection() {
  const [category, setCategory] = useState<'all' | SymbolCategory>('all');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<number | null>(null);

  const stopDemo = () => {
    cancelRef.current?.();
    cancelRef.current = null;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPlayingId(null);
  };

  useEffect(() => {
    return () => stopDemo();
  }, []);

  const handlePlaySymbol = (item: MusicSymbolItem) => {
    stopDemo();
    audioEngine.unlock();
    triggerHaptic('tap');
    setPlayingId(item.id);
    cancelRef.current = audioEngine.playSequence(item.demoEvents);
    const totalMs =
      Math.max(...item.demoEvents.map((e) => (e.offsetSec + e.durationSec) * 1000), 600) + 120;
    timerRef.current = window.setTimeout(() => {
      setPlayingId(null);
    }, totalMs);
  };

  const categoriesToShow: SymbolCategory[] =
    category === 'all' ? ['dynamics', 'articulation', 'repeat-pedal'] : [category];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div>
        <div class="section-rule">
          <h2 class="section-title">常见乐谱记号速查</h2>
          <span class="section-sub mono tnum">{MUSIC_SYMBOLS.length} 项</span>
        </div>
        <p class="section-sub" style={{ marginTop: '4px', marginBottom: '10px' }}>
          每个记号配有对照音频示范
        </p>

        <div class="chip-row">
          <button
            type="button"
            class={`chip${category === 'all' ? ' active' : ''}`}
            onClick={() => setCategory('all')}
          >
            全部记号
          </button>
          {(['dynamics', 'articulation', 'repeat-pedal'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              class={`chip${category === cat ? ' active' : ''}`}
              onClick={() => setCategory(cat)}
            >
              {SYMBOL_CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>
      </div>

      {categoriesToShow.map((cat) => {
        const items = MUSIC_SYMBOLS.filter((s) => s.category === cat);
        return (
          <section key={cat} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div class="section-rule">
              <h3 class="section-title">{SYMBOL_CATEGORY_LABELS[cat]}</h3>
              <span class="section-sub mono tnum">{items.length} 项</span>
            </div>

            <div class="editorial-list">
              {items.map((item) => {
                const isPlaying = playingId === item.id;
                return (
                  <div
                    key={item.id}
                    style={{
                      borderBottom: '1px solid var(--rule)',
                      background: isPlaying ? 'var(--accent-tint)' : 'transparent',
                      padding: '13px 4px',
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '12px',
                      transition: 'background 0.12s',
                    }}
                  >
                    <div
                      class="serif"
                      style={{
                        width: '48px',
                        flexShrink: 0,
                        textAlign: 'center',
                        fontSize: '22px',
                        fontWeight: 700,
                        lineHeight: 1.2,
                        fontStyle: item.category === 'dynamics' ? 'italic' : 'normal',
                        color: isPlaying ? 'var(--accent)' : 'var(--ink)',
                        paddingTop: '1px',
                      }}
                    >
                      {item.glyph}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--ink)' }}>
                          {item.nameZh}
                        </span>
                        <span class="mono" style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
                          {item.englishName}
                        </span>
                      </div>
                      <div
                        style={{
                          fontSize: '12.5px',
                          lineHeight: 1.5,
                          color: 'var(--ink-2)',
                          marginTop: '3px',
                        }}
                      >
                        {item.plainExplanation}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--ink-3)', marginTop: '3px' }}>
                        {item.demoHint}
                      </div>
                    </div>

                    <button
                      type="button"
                      class="secondary-btn"
                      data-testid={`symbol-demo-${item.id}`}
                      style={{
                        flexShrink: 0,
                        minHeight: '34px',
                        padding: '5px 10px',
                        fontSize: '12px',
                        borderColor: isPlaying ? 'var(--accent)' : 'var(--rule-strong)',
                        color: isPlaying ? 'var(--accent)' : 'var(--ink)',
                      }}
                      onClick={() => handlePlaySymbol(item)}
                    >
                      {isPlaying ? '播放中' : '听效果'}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/* ============================================================================
 * Point 19: Free Mini Piano & Lightweight Recorder
 * ========================================================================== */

type PianoViewMode = 'c3' | 'c4' | 'dual';

function MiniPianoSection(props: { prefs: UserPreferences }) {
  const [viewMode, setViewMode] = useState<PianoViewMode>('c4');
  const [isRecording, setIsRecording] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);
  const [recorded, setRecorded] = useState<RecordedNote[]>([]);
  const [replayMidis, setReplayMidis] = useState<number[]>([]);
  const [lastPlayedLabel, setLastPlayedLabel] = useState<string>('点击琴键开始弹奏');

  const isRecordingRef = useRef(false);
  const recordOriginMsRef = useRef<number | null>(null);
  const nextNoteIndexRef = useRef<number>(0);
  const activePressRef = useRef<Map<number, { startMs: number; noteIndex: number }>>(new Map());
  const replayTimersRef = useRef<number[]>([]);

  const stopReplay = () => {
    for (const id of replayTimersRef.current) {
      window.clearTimeout(id);
    }
    replayTimersRef.current = [];
    setIsReplaying(false);
    setReplayMidis([]);
  };

  useEffect(() => {
    return () => stopReplay();
  }, []);

  const handleToggleRecord = () => {
    stopReplay();
    audioEngine.unlock();
    triggerHaptic('tap');
    if (isRecording) {
      isRecordingRef.current = false;
      setIsRecording(false);
      activePressRef.current.clear();
    } else {
      setRecorded([]);
      recordOriginMsRef.current = null;
      nextNoteIndexRef.current = 0;
      activePressRef.current.clear();
      isRecordingRef.current = true;
      setIsRecording(true);
    }
  };

  const handleKeyPress = (midi: number, key: KeyRect) => {
    audioEngine.unlock();
    triggerHaptic('tap');
    audioEngine.playNote(midi, { durationSec: 0.9, velocity: 0.8 });
    setLastPlayedLabel(`${key.pitch.name}（${key.pitch.solfegeLabel}）`);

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

  const handleKeyRelease = (midi: number) => {
    if (!isRecordingRef.current) return;
    const active = activePressRef.current.get(midi);
    if (!active) return;
    activePressRef.current.delete(midi);
    const heldMs = Math.max(120, Math.min(2400, Math.round(performance.now() - active.startMs)));
    setRecorded((prev) =>
      prev.map((item, idx) => (idx === active.noteIndex ? { ...item, durationMs: heldMs } : item)),
    );
  };

  const handleReplay = () => {
    if (isReplaying) {
      stopReplay();
      return;
    }
    if (recorded.length === 0) return;
    if (isRecording) {
      isRecordingRef.current = false;
      setIsRecording(false);
    }
    audioEngine.unlock();
    triggerHaptic('tap');
    setIsReplaying(true);

    let maxEndMs = 300;
    recorded.forEach((note) => {
      const endMs = note.deltaMs + note.durationMs + 140;
      if (endMs > maxEndMs) maxEndMs = endMs;

      const onId = window.setTimeout(() => {
        const p = pitchFromMidi(note.midi);
        setLastPlayedLabel(`回放：${p.name}（${p.solfegeLabel}）`);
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
    }, maxEndMs);
    replayTimersRef.current.push(doneId);
  };

  const handleClear = () => {
    stopReplay();
    isRecordingRef.current = false;
    setIsRecording(false);
    recordOriginMsRef.current = null;
    nextNoteIndexRef.current = 0;
    activePressRef.current.clear();
    setRecorded([]);
    setLastPlayedLabel('录音已清空');
  };

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div>
        <div class="section-rule">
          <h2 class="section-title">自由小钢琴与随手录音</h2>
          <span
            class="mono tnum"
            data-testid="mini-rec-count"
            style={{
              fontSize: '11px',
              fontWeight: isRecording ? 700 : 500,
              color: isRecording ? 'var(--accent)' : 'var(--ink-3)',
            }}
          >
            已录 {recorded.length} 音
          </span>
        </div>
        <p class="section-sub" style={{ marginTop: '4px' }}>
          支持滑奏与多指按压，可录制旋律并回放
        </p>
      </div>

      <div class="row-between" style={{ flexWrap: 'wrap', gap: '8px' }}>
        <div class="segmented" role="group" aria-label="切换键盘音区">
          <button
            type="button"
            class={viewMode === 'c3' ? 'active' : ''}
            onClick={() => setViewMode('c3')}
          >
            低音 C3
          </button>
          <button
            type="button"
            class={viewMode === 'c4' ? 'active' : ''}
            onClick={() => setViewMode('c4')}
          >
            中央 C4
          </button>
          <button
            type="button"
            class={viewMode === 'dual' ? 'active' : ''}
            onClick={() => setViewMode('dual')}
          >
            双排键盘
          </button>
        </div>

        <span class="mono" style={{ fontSize: '12px', color: 'var(--ink-2)' }}>
          {lastPlayedLabel}
        </span>
      </div>

      <PianoKeyboard
        mode={viewMode === 'dual' ? 'dual-row' : 'single-octave'}
        startMidi={viewMode === 'c3' ? 48 : 60}
        whiteKeyCount={8}
        displayMode={props.prefs.displayMode}
        hintLevel={props.prefs.hintLevel}
        highlightMidis={replayMidis}
        onPress={handleKeyPress}
        onRelease={handleKeyRelease}
      />

      <div
        class="row-wrap"
        style={{ paddingTop: '12px', borderTop: '1px solid var(--rule)' }}
      >
        <button
          type="button"
          class={isRecording ? 'primary-btn accent' : 'primary-btn'}
          data-testid="mini-rec-btn"
          onClick={handleToggleRecord}
        >
          {isRecording ? '停止录音' : '开始录音'}
        </button>

        <button
          type="button"
          class="secondary-btn"
          data-testid="mini-replay-btn"
          disabled={recorded.length === 0}
          style={recorded.length === 0 ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
          onClick={handleReplay}
        >
          {isReplaying ? '停止回放' : '回放录音'}
        </button>

        <button
          type="button"
          class="secondary-btn"
          disabled={recorded.length === 0 && !isRecording}
          style={
            recorded.length === 0 && !isRecording
              ? { opacity: 0.45, cursor: 'not-allowed' }
              : undefined
          }
          onClick={handleClear}
        >
          清空
        </button>
      </div>
    </section>
  );
}
