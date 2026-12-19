import { useEffect, useRef, useState } from 'preact/hooks';
import { CIRCLE_OF_FIFTHS_ORDER, KEY_SIGNATURES, KeySignatureId } from '../../core/music/keys';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { UserPreferences } from '../../adapters/preferences';
import { StaffView } from './StaffView';

export interface CircleOfFifthsViewProps {
  prefs?: UserPreferences;
  initialKey?: KeySignatureId;
}

const CX = 150;
const CY = 150;
const OUTER_R = 138;
const MID_R = 86;
const INNER_R = 46;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function annularWedgePath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number,
): string {
  const p1 = polarToCartesian(cx, cy, rOuter, startDeg);
  const p2 = polarToCartesian(cx, cy, rOuter, endDeg);
  const p3 = polarToCartesian(cx, cy, rInner, endDeg);
  const p4 = polarToCartesian(cx, cy, rInner, startDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function formatKeyAccidentals(keyId: KeySignatureId): string {
  const info = KEY_SIGNATURES[keyId];
  if (info.accidentals.length === 0) return '无升降号（全白键）';
  const kind = info.fifths > 0 ? '升号' : '降号';
  const names = info.accidentals.map((a) => `${a.letter}${a.accidental === 1 ? '#' : 'b'}`).join('、');
  return `${Math.abs(info.fifths)} 个${kind}：${names}`;
}

export function CircleOfFifthsView(props: CircleOfFifthsViewProps) {
  const [selectedKey, setSelectedKey] = useState<KeySignatureId>(props.initialKey ?? 'C');
  const [activeChordIdx, setActiveChordIdx] = useState<number | null>(null);
  const [activeNoteIdx, setActiveNoteIdx] = useState<number | null>(null);
  const cancelSeqRef = useRef<(() => void) | null>(null);
  const timerIdsRef = useRef<number[]>([]);

  const clearPlayback = () => {
    cancelSeqRef.current?.();
    cancelSeqRef.current = null;
    for (const id of timerIdsRef.current) {
      window.clearTimeout(id);
    }
    timerIdsRef.current = [];
  };

  useEffect(() => {
    return () => clearPlayback();
  }, []);

  const info = KEY_SIGNATURES[selectedKey];
  const selectedIdx = CIRCLE_OF_FIFTHS_ORDER.indexOf(selectedKey);
  const subdominantIdx = (selectedIdx + CIRCLE_OF_FIFTHS_ORDER.length - 1) % CIRCLE_OF_FIFTHS_ORDER.length;
  const dominantIdx = (selectedIdx + 1) % CIRCLE_OF_FIFTHS_ORDER.length;

  const handleSelectKey = (keyId: KeySignatureId) => {
    clearPlayback();
    setSelectedKey(keyId);
    setActiveChordIdx(null);
    setActiveNoteIdx(null);
    audioEngine.unlock();
    triggerHaptic('tap');
    const tonic = KEY_SIGNATURES[keyId].diatonicChords[0];
    if (tonic) {
      cancelSeqRef.current = audioEngine.playChord(tonic.midis, { durationSec: 0.9, velocity: 0.72 });
    }
  };

  const handlePlayScale = () => {
    clearPlayback();
    setActiveChordIdx(null);
    audioEngine.unlock();
    triggerHaptic('tap');
    const rootMidi = info.scaleMidis[0] ?? 60;
    const midis = [...info.scaleMidis, rootMidi + 12];
    const events = midis.map((m, i) => ({
      midis: [m],
      offsetSec: i * 0.26,
      durationSec: 0.34,
      velocity: 0.74,
    }));
    cancelSeqRef.current = audioEngine.playSequence(events);
    midis.forEach((_, idx) => {
      const id = window.setTimeout(() => {
        setActiveNoteIdx(idx % info.scaleLabels.length);
      }, idx * 260);
      timerIdsRef.current.push(id);
    });
    const endId = window.setTimeout(() => setActiveNoteIdx(null), midis.length * 260 + 250);
    timerIdsRef.current.push(endId);
  };

  const handlePlayChord = (idx: number) => {
    const chord = info.diatonicChords[idx];
    if (!chord) return;
    clearPlayback();
    setActiveNoteIdx(null);
    audioEngine.unlock();
    triggerHaptic('tap');
    setActiveChordIdx(idx);
    cancelSeqRef.current = audioEngine.playChord(chord.midis, { durationSec: 1.05, velocity: 0.76 });
    const id = window.setTimeout(() => setActiveChordIdx(null), 900);
    timerIdsRef.current.push(id);
  };

  const handlePlayScaleNote = (idx: number) => {
    const midi = info.scaleMidis[idx];
    if (midi === undefined) return;
    clearPlayback();
    setActiveChordIdx(null);
    audioEngine.unlock();
    triggerHaptic('tap');
    setActiveNoteIdx(idx);
    cancelSeqRef.current = audioEngine.playNote(midi, { durationSec: 0.7, velocity: 0.76 });
    const id = window.setTimeout(() => setActiveNoteIdx(null), 500);
    timerIdsRef.current.push(id);
  };

  const accShort =
    info.fifths === 0 ? '0 升降' : info.fifths > 0 ? `${info.fifths} 升 (#)` : `${Math.abs(info.fifths)} 降 (b)`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <section style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div class="section-rule">
          <h3 class="section-title">五度圈交互转盘</h3>
          <span class="section-sub">外圈大调 · 内圈关系小调</span>
        </div>

        <svg
          viewBox="0 0 300 300"
          width="100%"
          role="group"
          aria-label="五度圈"
          style={{ display: 'block', maxWidth: '300px', margin: '4px auto 0', userSelect: 'none' }}
        >
          {CIRCLE_OF_FIFTHS_ORDER.map((keyId, i) => {
            const keyInfo = KEY_SIGNATURES[keyId];
            const centerDeg = -90 + i * 30;
            const startDeg = centerDeg - 15;
            const endDeg = centerDeg + 15;
            const isSelected = keyId === selectedKey;
            const isNeighbor = !isSelected && (i === subdominantIdx || i === dominantIdx);

            const outerFill = isSelected
              ? '#C23B22'
              : isNeighbor
                ? '#EAE3D5'
                : '#FAF8F4';
            const innerFill = isSelected
              ? '#161513'
              : isNeighbor
                ? '#EAE3D5'
                : '#F1EDE5';
            const outerText = isSelected ? '#FAF8F4' : '#161513';
            const innerText = isSelected ? '#FAF8F4' : '#5C5953';

            const majorPos = polarToCartesian(CX, CY, (OUTER_R + MID_R) / 2, centerDeg);
            const minorPos = polarToCartesian(CX, CY, (MID_R + INNER_R) / 2, centerDeg);

            return (
              <g
                key={keyId}
                data-testid={`cof-key-${keyId}`}
                role="button"
                tabIndex={0}
                aria-label={`${keyInfo.nameZh}，关系小调 ${keyInfo.relativeMinor}`}
                aria-pressed={isSelected}
                style={{ cursor: 'pointer' }}
                onClick={() => handleSelectKey(keyId)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectKey(keyId);
                  }
                }}
              >
                <path
                  d={annularWedgePath(CX, CY, MID_R, OUTER_R, startDeg, endDeg)}
                  fill={outerFill}
                  stroke="#D6D0C4"
                  stroke-width="1"
                />
                <path
                  d={annularWedgePath(CX, CY, INNER_R, MID_R, startDeg, endDeg)}
                  fill={innerFill}
                  stroke="#D6D0C4"
                  stroke-width="1"
                />
                <text
                  x={majorPos.x}
                  y={majorPos.y + 4.5}
                  text-anchor="middle"
                  font-family="var(--font-serif)"
                  font-size="13.5"
                  font-weight="700"
                  fill={outerText}
                  pointer-events="none"
                >
                  {keyId}
                </text>
                <text
                  x={minorPos.x}
                  y={minorPos.y + 3.5}
                  text-anchor="middle"
                  font-family="var(--font-mono)"
                  font-size="9.5"
                  font-weight={isSelected ? '600' : '500'}
                  fill={innerText}
                  pointer-events="none"
                >
                  {keyInfo.relativeMinor}
                </text>
              </g>
            );
          })}

          <circle
            cx={CX}
            cy={CY}
            r={INNER_R - 1}
            fill="#FFFFFF"
            stroke="#D6D0C4"
            stroke-width="1"
          />
          <text
            x={CX}
            y={CY - 8}
            text-anchor="middle"
            font-family="var(--font-serif)"
            font-size="14"
            font-weight="700"
            fill="#161513"
          >
            {info.id} 大调
          </text>
          <text
            x={CX}
            y={CY + 8}
            text-anchor="middle"
            font-family="var(--font-mono)"
            font-size="10"
            font-weight="500"
            fill="#5C5953"
          >
            {info.relativeMinor} 小调
          </text>
          <text
            x={CX}
            y={CY + 23}
            text-anchor="middle"
            font-family="var(--font-mono)"
            font-size="9"
            font-weight="500"
            fill="#969188"
          >
            {accShort}
          </text>
        </svg>

        <div
          class="row-between"
          style={{
            fontSize: '11px',
            color: 'var(--ink-3)',
            paddingTop: '4px',
          }}
        >
          <span>逆时针加降号 (b)</span>
          <span>浅底为 IV / V 邻调</span>
          <span>顺时针加升号 (#)</span>
        </div>
      </section>

      <section
        data-testid="cof-detail-card"
        style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
      >
        <div
          class="row-between"
          style={{
            paddingBottom: '10px',
            borderBottom: '1px solid var(--rule)',
            alignItems: 'flex-end',
          }}
        >
          <div>
            <h3
              class="serif"
              style={{
                margin: 0,
                fontSize: '20px',
                fontWeight: 700,
                lineHeight: 1.2,
                color: 'var(--ink)',
              }}
            >
              {info.nameZh} · {info.relativeMinor}
            </h3>
            <p class="section-sub" style={{ marginTop: '4px' }}>
              {formatKeyAccidentals(selectedKey)}
            </p>
          </div>
          <button
            type="button"
            class="secondary-btn"
            style={{ minHeight: '34px', padding: '5px 12px', fontSize: '12px', flexShrink: 0 }}
            onClick={handlePlayScale}
          >
            听音阶
          </button>
        </div>

        <div class="sheet-stage">
          <StaffView
            mode="treble"
            keySignature={selectedKey}
            notes={[]}
            ariaLabel={`${info.nameZh}调号五线谱`}
          />
        </div>

        <div>
          <div class="section-title" style={{ marginBottom: '8px' }}>
            本调音阶（点击单音试听）
          </div>
          <div class="chip-row">
            {info.scaleLabels.map((lbl, idx) => (
              <button
                key={`${selectedKey}-note-${idx}`}
                type="button"
                class={`chip mono${activeNoteIdx === idx ? ' active' : ''}`}
                onClick={() => handlePlayScaleNote(idx)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div class="section-title" style={{ marginBottom: '8px' }}>
            常用顺阶和弦
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              borderTop: '1px solid var(--rule)',
              borderLeft: '1px solid var(--rule)',
            }}
          >
            {info.diatonicChords.map((chord, idx) => {
              const isPlaying = activeChordIdx === idx;
              return (
                <button
                  key={`${selectedKey}-chord-${chord.numeral}`}
                  type="button"
                  data-testid={`cof-chord-${chord.numeral}`}
                  style={{
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderRight: '1px solid var(--rule)',
                    borderBottom: '1px solid var(--rule)',
                    background: isPlaying ? 'var(--accent-tint)' : 'var(--bg-surface)',
                    transition: 'background 0.12s',
                  }}
                  onClick={() => handlePlayChord(idx)}
                >
                  <div class="row-between">
                    <span
                      class="mono"
                      style={{
                        fontSize: '11px',
                        fontWeight: 600,
                        letterSpacing: '0.04em',
                        color: isPlaying ? 'var(--accent)' : 'var(--ink-3)',
                      }}
                    >
                      {chord.numeral}
                    </span>
                    <span style={{ fontSize: '11px', color: 'var(--ink-3)' }}>
                      {chord.quality === 'major' ? '大三和弦' : '小三和弦'}
                    </span>
                  </div>
                  <div
                    class="serif"
                    style={{
                      fontSize: '19px',
                      fontWeight: 700,
                      color: isPlaying ? 'var(--accent)' : 'var(--ink)',
                      marginTop: '4px',
                    }}
                  >
                    {chord.symbol}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
