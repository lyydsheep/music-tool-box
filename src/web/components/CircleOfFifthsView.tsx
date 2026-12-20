import { useEffect, useRef, useState } from 'preact/hooks';
import { CIRCLE_OF_FIFTHS_ORDER, KEY_SIGNATURES, KeySignatureId } from '../../core/music/keys';
import { audioEngine } from '../../adapters/audio';
import { triggerHaptic } from '../../adapters/haptics';
import { UserPreferences } from '../../adapters/preferences';
import { StaffView } from './StaffView';

export interface CircleOfFifthsViewProps {
  prefs?: UserPreferences;
  initialKey?: KeySignatureId;
  selectedKey?: KeySignatureId;
  onSelectKey?: (keyId: KeySignatureId) => void;
  onActiveMidisChange?: (midis: number[], preferFlat: boolean, label?: string) => void;
}

const CX = 130;
const CY = 130;
const OUTER_R = 123;
const MID_R = 80;
const INNER_R = 43;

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

function formatKeyAccidentalsShort(keyId: KeySignatureId): string {
  const info = KEY_SIGNATURES[keyId];
  if (info.accidentals.length === 0) return '0 升降 · 全白键';
  const kind = info.fifths > 0 ? '升' : '降';
  const names = info.accidentals.map((a) => `${a.letter}${a.accidental === 1 ? '#' : 'b'}`).join(' ');
  return `${Math.abs(info.fifths)}${kind}: ${names}`;
}

export function CircleOfFifthsView(props: CircleOfFifthsViewProps) {
  const [internalKey, setInternalKey] = useState<KeySignatureId>(props.initialKey ?? 'C');
  const selectedKey = props.selectedKey ?? internalKey;

  const [activeChordIdx, setActiveChordIdx] = useState<number>(0);
  const [activeNoteIdx, setActiveNoteIdx] = useState<number | null>(null);
  const cancelSeqRef = useRef<(() => void) | null>(null);
  const timerIdsRef = useRef<number[]>([]);
  const onActiveMidisChangeRef = useRef(props.onActiveMidisChange);
  onActiveMidisChangeRef.current = props.onActiveMidisChange;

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

  // Sync active chord MIDIs to parent keybed whenever key changes externally or on mount.
  useEffect(() => {
    clearPlayback();
    setActiveChordIdx(0);
    setActiveNoteIdx(null);
    const tonic = KEY_SIGNATURES[selectedKey].diatonicChords[0];
    if (tonic) {
      onActiveMidisChangeRef.current?.(
        tonic.midis,
        KEY_SIGNATURES[selectedKey].fifths < 0,
        `${tonic.numeral} ${tonic.symbol}`,
      );
    }
  }, [selectedKey]);

  const handleSelectKey = (keyId: KeySignatureId) => {
    clearPlayback();
    if (props.selectedKey === undefined) {
      setInternalKey(keyId);
    }
    props.onSelectKey?.(keyId);
    setActiveChordIdx(0);
    setActiveNoteIdx(null);
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    const nextInfo = KEY_SIGNATURES[keyId];
    const tonic = nextInfo.diatonicChords[0];
    if (tonic) {
      onActiveMidisChangeRef.current?.(
        tonic.midis,
        nextInfo.fifths < 0,
        `${tonic.numeral} ${tonic.symbol}`,
      );
      cancelSeqRef.current = audioEngine.playChord(tonic.midis, { durationSec: 0.9, velocity: 0.72 });
    }
  };

  const handlePlayScale = () => {
    clearPlayback();
    audioEngine.unlock();
    triggerHaptic('tap');
    const rootMidi = info.scaleMidis[0] ?? 60;
    const midis = [...info.scaleMidis, rootMidi + 12];
    const events = midis.map((m, i) => ({
      midis: [m],
      offsetSec: i * 0.24,
      durationSec: 0.32,
      velocity: 0.74,
    }));
    cancelSeqRef.current = audioEngine.playSequence(events);
    midis.forEach((m, idx) => {
      const id = window.setTimeout(() => {
        const label = info.scaleLabels[idx % info.scaleLabels.length] ?? '';
        setActiveNoteIdx(idx % info.scaleLabels.length);
        onActiveMidisChangeRef.current?.([m], info.fifths < 0, `${info.id} 音阶 · ${label}`);
      }, idx * 240);
      timerIdsRef.current.push(id);
    });
    const endId = window.setTimeout(() => {
      setActiveNoteIdx(null);
      const activeChord = info.diatonicChords[activeChordIdx] ?? info.diatonicChords[0];
      if (activeChord) {
        onActiveMidisChangeRef.current?.(
          activeChord.midis,
          info.fifths < 0,
          `${activeChord.numeral} ${activeChord.symbol}`,
        );
      }
    }, midis.length * 240 + 220);
    timerIdsRef.current.push(endId);
  };

  const handlePlayChord = (idx: number) => {
    const chord = info.diatonicChords[idx];
    if (!chord) return;
    clearPlayback();
    setActiveNoteIdx(null);
    setActiveChordIdx(idx);
    audioEngine.unlock();
    audioEngine.playMechanicalClick('switch');
    triggerHaptic('tap');
    onActiveMidisChangeRef.current?.(
      chord.midis,
      info.fifths < 0,
      `${chord.numeral} ${chord.symbol}`,
    );
    cancelSeqRef.current = audioEngine.playChord(chord.midis, { durationSec: 1.05, velocity: 0.76 });
  };

  const handlePlayScaleNote = (idx: number) => {
    const midi = info.scaleMidis[idx];
    const lbl = info.scaleLabels[idx];
    if (midi === undefined) return;
    clearPlayback();
    audioEngine.unlock();
    triggerHaptic('tap');
    setActiveNoteIdx(idx);
    onActiveMidisChangeRef.current?.([midi], info.fifths < 0, `${info.id} · ${lbl ?? ''}`);
    cancelSeqRef.current = audioEngine.playNote(midi, { durationSec: 0.65, velocity: 0.76 });
    const id = window.setTimeout(() => {
      setActiveNoteIdx(null);
      const activeChord = info.diatonicChords[activeChordIdx] ?? info.diatonicChords[0];
      if (activeChord) {
        onActiveMidisChangeRef.current?.(
          activeChord.midis,
          info.fifths < 0,
          `${activeChord.numeral} ${activeChord.symbol}`,
        );
      }
    }, 520);
    timerIdsRef.current.push(id);
  };

  const accShort =
    info.fifths === 0 ? '0 升降' : info.fifths > 0 ? `${info.fifths}#` : `${Math.abs(info.fifths)}b`;

  return (
    <div
      class="cof-root"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '7px',
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
      }}
    >
      <div
        class="cof-top-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: '156px minmax(0, 1fr)',
          gap: '8px',
          alignItems: 'center',
        }}
      >
        <svg
          class="cof-wheel-svg"
          viewBox="0 0 260 260"
          width="100%"
          role="group"
          aria-label="五度圈"
          style={{ display: 'block', maxWidth: '156px', margin: '0 auto', userSelect: 'none' }}
        >
          <defs>
            <pattern id="cof-lcd-dither" width="4" height="4" patternUnits="userSpaceOnUse">
              <rect width="4" height="4" fill="#CAD2C0" />
              <rect x="0" y="0" width="1.35" height="1.35" fill="#181A17" opacity="0.32" />
              <rect x="2" y="2" width="1.35" height="1.35" fill="#181A17" opacity="0.32" />
            </pattern>
          </defs>

          {CIRCLE_OF_FIFTHS_ORDER.map((keyId, i) => {
            const keyInfo = KEY_SIGNATURES[keyId];
            const centerDeg = -90 + i * 30;
            const startDeg = centerDeg - 15;
            const endDeg = centerDeg + 15;
            const isSelected = keyId === selectedKey;
            const isNeighbor = !isSelected && (i === subdominantIdx || i === dominantIdx);

            const outerFill = isSelected
              ? '#181A17'
              : isNeighbor
                ? 'url(#cof-lcd-dither)'
                : '#CAD2C0';
            const innerFill = isSelected
              ? '#181A17'
              : isNeighbor
                ? 'url(#cof-lcd-dither)'
                : '#BEC7B3';
            const outerText = isSelected ? '#CAD2C0' : '#181A17';
            const innerText = isSelected ? '#CAD2C0' : '#181A17';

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
                  stroke="#181A17"
                  stroke-width={isSelected ? '1.6' : '1'}
                />
                <path
                  d={annularWedgePath(CX, CY, INNER_R, MID_R, startDeg, endDeg)}
                  fill={innerFill}
                  stroke="#181A17"
                  stroke-width={isSelected ? '1.4' : '0.9'}
                />
                <text
                  x={majorPos.x}
                  y={majorPos.y + 4.5}
                  text-anchor="middle"
                  font-family="var(--font-mono)"
                  font-size="13.5"
                  font-weight="800"
                  fill={outerText}
                  style={{ textShadow: 'none' }}
                  pointer-events="none"
                >
                  {keyId}
                </text>
                <text
                  x={minorPos.x}
                  y={minorPos.y + 3.6}
                  text-anchor="middle"
                  font-family="var(--font-mono)"
                  font-size="10.5"
                  font-weight={isSelected ? '800' : '700'}
                  fill={innerText}
                  style={{ textShadow: 'none' }}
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
            fill="#CAD2C0"
            stroke="#181A17"
            stroke-width="1.5"
          />
          <text
            x={CX}
            y={CY - 9}
            text-anchor="middle"
            font-family="var(--font-mono)"
            font-size="15"
            font-weight="800"
            fill="#181A17"
          >
            {info.id}
          </text>
          <text
            x={CX}
            y={CY + 6}
            text-anchor="middle"
            font-family="var(--font-mono)"
            font-size="10.5"
            font-weight="800"
            fill="#181A17"
          >
            {info.relativeMinor}
          </text>
          <text
            x={CX}
            y={CY + 22}
            text-anchor="middle"
            font-family="var(--font-mono)"
            font-size="10"
            font-weight="800"
            fill="#181A17"
          >
            {accShort}
          </text>
        </svg>

        <section
          data-testid="cof-detail-card"
          class="lcd-dither-box"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            minWidth: 0,
            padding: '6px 6px',
          }}
        >
          <div class="row-between" style={{ gap: '4px' }}>
            <span class="lcd-inv-tag mono">
              {info.id} 大调
            </span>
            <span class="mono" style={{ fontSize: '10.5px', fontWeight: 700 }}>
              {info.relativeMinor}
            </span>
          </div>

          <div
            class="mono"
            style={{
              fontSize: '10px',
              fontWeight: 700,
              color: 'var(--lcd-ink)',
              lineHeight: 1.3,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {formatKeyAccidentalsShort(selectedKey)}
          </div>

          <div
            style={{
              background: 'var(--lcd-bg)',
              border: '1px solid var(--lcd-ink)',
              borderRadius: '2px',
              padding: '2px 3px',
            }}
          >
            <StaffView
              mode="treble"
              keySignature={selectedKey}
              notes={[]}
              width={210}
              maxHeight={76}
              ariaLabel={`${info.nameZh}调号五线谱`}
            />
          </div>

          <div class="row-between" style={{ gap: '4px' }}>
            <span
              style={{
                fontSize: '9px',
                color: '#181A17',
                fontWeight: 800,
                whiteSpace: 'nowrap',
                background: '#CAD2C0',
                border: '1px solid rgba(24, 26, 23, 0.45)',
                borderRadius: '2px',
                padding: '1px 4px',
                lineHeight: 1.25,
                textShadow: 'none',
              }}
            >
              逆降 · 顺升
            </span>
            <button
              type="button"
              class="lcd-btn"
              style={{ minHeight: '36px', padding: '2px 7px', fontSize: '10.5px' }}
              onClick={handlePlayScale}
            >
              ▶ 听音阶
            </button>
          </div>
        </section>
      </div>

      {/* 7-note scale strip */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
          gap: '3px',
          flexShrink: 0,
        }}
      >
        {info.scaleLabels.map((lbl, idx) => (
          <button
            key={`${selectedKey}-note-${idx}`}
            type="button"
            class={`lcd-btn mono${activeNoteIdx === idx ? ' active' : ''}`}
            style={{ minHeight: '36px', padding: '2px 2px', fontSize: '10.5px' }}
            onClick={() => handlePlayScaleNote(idx)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* 4 clickable diatonic chords I / IV / V / vi synced to lower keybed */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '4px' }}>
        {info.diatonicChords.map((chord, idx) => {
          const isActive = activeChordIdx === idx;
          return (
            <button
              key={`${selectedKey}-chord-${chord.numeral}`}
              type="button"
              data-testid={`cof-chord-${chord.numeral}`}
              class={`lcd-btn${isActive ? ' active' : ''}`}
              style={{
                flexDirection: 'column',
                minHeight: '36px',
                padding: '3px 4px',
                gap: '1px',
                lineHeight: 1.15,
              }}
              onClick={() => handlePlayChord(idx)}
            >
              <span class="mono" style={{ fontSize: '9.5px', opacity: isActive ? 0.85 : 0.72 }}>
                {chord.numeral}
              </span>
              <span class="mono" style={{ fontSize: '12px', fontWeight: 800 }}>
                {chord.symbol}
              </span>
            </button>
          );
        })}
      </div>

      <div class="lcd-footer" style={{ fontSize: '10px' }}>
        <span>外圈大调 · 内圈小调 · 点击试听</span>
        <span class="mono tnum">
          {info.id} / {info.relativeMinor}
        </span>
      </div>
    </div>
  );
}
