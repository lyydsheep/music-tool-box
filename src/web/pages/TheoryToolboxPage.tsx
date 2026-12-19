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
  { id: 'cards', label: '乐理速查卡' },
  { id: 'scales', label: '音阶与指法' },
  { id: 'chords', label: '和弦与进行' },
  { id: 'symbols', label: '记号速查' },
  { id: 'cof', label: '五度圈' },
  { id: 'piano', label: '自由小钢琴' },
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div
        role="tablist"
        aria-label="乐理与工具箱模块切换"
        class="tab-strip-fade"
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
              class={`chip${active ? ' active' : ''}`}
              style={{ flexShrink: 0, padding: '6px 8px' }}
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
        <div class="paper-card">
          <div class="section-head">
            <div>
              <h2 class="section-title">零基础 6 张乐理速查卡</h2>
              <p class="section-sub">每张 1 分钟看懂，带键盘、五线谱与实时示范音</p>
            </div>
          </div>
          <div class="grid-2">
            {THEORY_CARDS.map((card) => {
              const seen = props.prefs.seenIntroIds.includes(card.id) || viewedCardIds.includes(card.id);
              return (
                <button
                  key={card.id}
                  type="button"
                  class="stage-card"
                  data-testid={`theory-card-${card.id}`}
                  onClick={() => handleOpenCard(card.id)}
                >
                  <div class="row-between" style={{ width: '100%' }}>
                    <span class="stage-badge">{card.badge}</span>
                    {seen && (
                      <span
                        style={{
                          fontSize: '10px',
                          fontWeight: 700,
                          color: 'var(--success)',
                          background: 'var(--success-soft)',
                          padding: '1px 6px',
                          borderRadius: '999px',
                        }}
                      >
                        已看
                      </span>
                    )}
                  </div>
                  <div class="stage-name">{card.title}</div>
                  <div class="stage-desc">{card.subtitle}</div>
                </button>
              );
            })}
          </div>
        </div>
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div class="paper-card">
        <div class="section-head">
          <div>
            <h2 class="section-title">常用音阶与标准指法</h2>
            <p class="section-sub">{scale.summaryZh}</p>
          </div>
        </div>

        <div class="chip-row" style={{ marginBottom: '10px' }}>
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

        <div class="row-between" style={{ flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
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

        <div style={{ marginTop: '10px' }}>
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
        </div>

        <div
          class={`feedback-box ${isAtTurnPoint ? 'correct' : 'info'}`}
          style={{ marginTop: '10px' }}
          data-testid="scale-turn-callout"
        >
          <div style={{ fontWeight: 700 }}>
            {isAtTurnPoint ? '⚡ 正在经过转指关键点！' : '转指要点提醒'}
          </div>
          <div>{turnTip}</div>
        </div>

        <div class="row-between" style={{ marginTop: '10px' }}>
          <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
            指法顺序：{fingerings.join(' - ')}
          </div>
          <button
            type="button"
            class="primary-btn"
            data-testid="scale-play-btn"
            onClick={handlePlayScale}
          >
            {isPlaying ? '停止演示' : '演示指法'}
          </button>
        </div>
      </div>
    </div>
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div class="paper-card">
        <div class="section-head">
          <div>
            <h2 class="section-title">常用三和弦字典与转位</h2>
            <p class="section-sub">点击和弦或切换转位，立刻在谱面与琴键上看到组成音</p>
          </div>
        </div>

        <div class="chip-row" style={{ marginBottom: '10px' }}>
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

        <div class="row-between" style={{ flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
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

          <div class="row-wrap">
            <button
              type="button"
              class="pill-btn active"
              data-testid="chord-play-block"
              onClick={() => playCurrentChord(0)}
            >
              柱式齐奏
            </button>
            <button
              type="button"
              class="pill-btn"
              data-testid="chord-play-arp"
              onClick={() => playCurrentChord(130)}
            >
              分解琶音
            </button>
          </div>
        </div>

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

        <div style={{ marginTop: '8px' }}>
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
        </div>

        <div class="feedback-box info" style={{ marginTop: '10px' }}>
          <div style={{ fontWeight: 700 }}>
            {chord.nameZh} · {INVERSION_LABELS[inversion]}（组成音：
            {chordPitches.map((p) => p.label).join(' - ')}）
          </div>
          <div>{chord.feelingZh}</div>
        </div>
      </div>

      <div class="paper-card">
        <div class="section-head">
          <div>
            <h3 class="section-title">4 组经典流行伴奏和弦进行</h3>
            <p class="section-sub">点播放连续听 4 个和弦，观察键盘实时移动</p>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '10px' }}>
          {POP_PROGRESSIONS.map((prog, idx) => {
            const active = playingProgIdx === idx;
            return (
              <div
                key={prog.id}
                style={{
                  border: active ? '1.5px solid var(--accent)' : '1px solid var(--border-soft)',
                  background: active ? 'var(--accent-soft)' : 'var(--bg-page)',
                  borderRadius: 'var(--radius-md)',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div class="row-between">
                  <div>
                    <div style={{ fontSize: '13.5px', fontWeight: 700 }}>{prog.nameZh}</div>
                    <div style={{ fontSize: '11.5px', color: 'var(--ink-secondary)' }}>{prog.vibeZh}</div>
                  </div>
                  <button
                    type="button"
                    class={active ? 'secondary-btn' : 'pill-btn active'}
                    data-testid={`prog-play-${idx}`}
                    style={{ flexShrink: 0 }}
                    onClick={() => handlePlayProgression(idx)}
                  >
                    {active ? '停止' : '▶ 播放'}
                  </button>
                </div>

                <div class="chip-row">
                  {prog.chordIds.map((cid, cIdx) => {
                    const isCurrent = active && progStepIdx === cIdx;
                    return (
                      <span
                        key={`${prog.id}-${cIdx}`}
                        class={`chip${isCurrent ? ' active' : ''}`}
                        style={{ pointerEvents: 'none', padding: '3px 10px' }}
                      >
                        {cid}
                      </span>
                    );
                  })}
                  <span style={{ fontSize: '11px', color: 'var(--ink-muted)', alignSelf: 'center' }}>
                    ({prog.numerals})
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
      </div>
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div class="paper-card">
        <div class="section-head">
          <div>
            <h2 class="section-title">常见乐谱记号速查</h2>
            <p class="section-sub">每个记号都配有真实对比示范，听一次就记住</p>
          </div>
        </div>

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
          <div key={cat} class="paper-card">
            <div class="section-head">
              <h3 class="section-title">{SYMBOL_CATEGORY_LABELS[cat]}</h3>
              <span class="section-sub">{items.length} 项</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {items.map((item) => {
                const isPlaying = playingId === item.id;
                return (
                  <div
                    key={item.id}
                    style={{
                      border: isPlaying ? '1.5px solid var(--accent)' : '1px solid var(--border-soft)',
                      background: isPlaying ? 'var(--accent-soft)' : 'var(--bg-page)',
                      borderRadius: 'var(--radius-md)',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                    }}
                  >
                    <div class="row-between">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span
                          style={{
                            minWidth: '48px',
                            textAlign: 'center',
                            padding: '4px 8px',
                            borderRadius: '8px',
                            background: 'var(--bg-card)',
                            border: '1px solid var(--border-soft)',
                            fontSize: '15px',
                            fontWeight: 700,
                            fontStyle: item.category === 'dynamics' ? 'italic' : 'normal',
                            color: 'var(--ink-primary)',
                          }}
                        >
                          {item.glyph}
                        </span>
                        <div>
                          <div style={{ fontSize: '14px', fontWeight: 700 }}>{item.nameZh}</div>
                          <div style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>{item.englishName}</div>
                        </div>
                      </div>

                      <button
                        type="button"
                        class={`pill-btn${isPlaying ? ' active' : ''}`}
                        data-testid={`symbol-demo-${item.id}`}
                        style={{ flexShrink: 0 }}
                        onClick={() => handlePlaySymbol(item)}
                      >
                        {isPlaying ? '播放中…' : '▶ 听效果'}
                      </button>
                    </div>

                    <div style={{ fontSize: '12.5px', lineHeight: 1.5, color: 'var(--ink-primary)' }}>
                      {item.plainExplanation}
                    </div>
                    <div style={{ fontSize: '11.5px', color: 'var(--ink-secondary)' }}>
                      试听提示：{item.demoHint}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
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
  const [lastPlayedLabel, setLastPlayedLabel] = useState<string>('点击下方任意琴键开始自由弹奏');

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
    setLastPlayedLabel(`当前弹奏：${key.pitch.name}（${key.pitch.solfegeLabel}）`);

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
        setLastPlayedLabel(`正在回放：${p.name}（${p.solfegeLabel}）`);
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
    setLastPlayedLabel('录音已清空，可随时重新弹奏');
  };

  return (
    <div class="paper-card">
      <div class="section-head">
        <div>
          <h2 class="section-title">自由小钢琴 & 随手录音</h2>
          <p class="section-sub">支持滑奏与多指按压，随时录一段旋律听回放</p>
        </div>
        <span class="stage-badge" data-testid="mini-rec-count">
          已录 {recorded.length} 音
        </span>
      </div>

      <div class="row-between" style={{ flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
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

        <span style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>{lastPlayedLabel}</span>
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

      <div class="row-wrap" style={{ marginTop: '12px' }}>
        <button
          type="button"
          class={isRecording ? 'pill-btn warn' : 'primary-btn'}
          data-testid="mini-rec-btn"
          onClick={handleToggleRecord}
        >
          {isRecording ? '■ 停止录音' : '● 开始录音'}
        </button>

        <button
          type="button"
          class="secondary-btn"
          data-testid="mini-replay-btn"
          disabled={recorded.length === 0}
          style={recorded.length === 0 ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
          onClick={handleReplay}
        >
          {isReplaying ? '停止回放' : '▶ 回放录音'}
        </button>

        <button
          type="button"
          class="secondary-btn"
          disabled={recorded.length === 0 && !isRecording}
          style={recorded.length === 0 && !isRecording ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
          onClick={handleClear}
        >
          清空
        </button>
      </div>
    </div>
  );
}
