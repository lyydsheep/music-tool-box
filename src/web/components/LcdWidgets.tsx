import { Letter, isBlackKeyMidi, pitchFromMidi } from '../../core/music/pitch';
import { ACCEPT_WINDOW_MS, PERFECT_WINDOW_MS } from '../../core/music/rhythm';

const LCD_INK = '#181A17';
const LCD_MID = '#4D5448';
const LCD_BG = '#CAD2C0';
const LCD_DIM = '#B8C2AD';

// ---------------------------------------------------------------------------
// a) RegisterMiniMap — 88-key (MIDI 21..108, 52 white keys) 1-bit register map
// ---------------------------------------------------------------------------

interface MiniPianoKey {
  midi: number;
  isBlack: boolean;
  x: number;
  w: number;
}

const MINI_WHITE_W = 6;
const MINI_BLACK_W = 3.6;
const MINI_VIEW_W = 52 * MINI_WHITE_W; // 312

const PIANO_88_KEYS: { whites: MiniPianoKey[]; blacks: MiniPianoKey[]; byMidi: Map<number, MiniPianoKey> } = (() => {
  const whites: MiniPianoKey[] = [];
  const blacks: MiniPianoKey[] = [];
  const byMidi = new Map<number, MiniPianoKey>();
  let whiteIdx = 0;

  for (let midi = 21; midi <= 108; midi++) {
    if (!isBlackKeyMidi(midi)) {
      const k: MiniPianoKey = {
        midi,
        isBlack: false,
        x: whiteIdx * MINI_WHITE_W,
        w: MINI_WHITE_W,
      };
      whites.push(k);
      byMidi.set(midi, k);
      whiteIdx++;
    } else {
      const k: MiniPianoKey = {
        midi,
        isBlack: true,
        x: whiteIdx * MINI_WHITE_W - MINI_BLACK_W / 2,
        w: MINI_BLACK_W,
      };
      blacks.push(k);
      byMidi.set(midi, k);
    }
  }
  return { whites, blacks, byMidi };
})();

const C4_KEY = PIANO_88_KEYS.byMidi.get(60)!;
const C4_CENTER_X = C4_KEY.x + C4_KEY.w / 2;

export interface RegisterMiniMapProps {
  rangeStartMidi: number;
  rangeEndMidi: number;
  activeMidis?: readonly number[];
  label?: string;
}

export function RegisterMiniMap(props: RegisterMiniMapProps) {
  const lo = Math.max(21, Math.min(108, Math.min(props.rangeStartMidi, props.rangeEndMidi)));
  const hi = Math.max(21, Math.min(108, Math.max(props.rangeStartMidi, props.rangeEndMidi)));
  const activeSet = new Set(props.activeMidis ?? []);

  let rangeX1 = MINI_VIEW_W;
  let rangeX2 = 0;
  for (let m = lo; m <= hi; m++) {
    const k = PIANO_88_KEYS.byMidi.get(m);
    if (!k) continue;
    if (k.x < rangeX1) rangeX1 = k.x;
    if (k.x + k.w > rangeX2) rangeX2 = k.x + k.w;
  }
  const hasRange = rangeX2 > rangeX1;
  const rangeLabel = `${pitchFromMidi(lo).name}-${pitchFromMidi(hi).name}`;

  return (
    <div
      class="lcd-widget-box"
      data-testid="register-mini-map"
      style={{ padding: '4px 6px', gap: '3px' }}
    >
      <div class="lcd-widget-head">
        <span>{props.label ?? '88键音域定位'}</span>
        <span class="tnum" style={{ color: LCD_MID }}>
          {rangeLabel} · ▲中央C
        </span>
      </div>
      <svg
        viewBox={`0 0 ${MINI_VIEW_W} 24`}
        width="100%"
        role="img"
        aria-label={`88键音域图 ${rangeLabel}`}
        style={{ display: 'block', height: '24px' }}
      >
        {PIANO_88_KEYS.whites.map((k) => {
          const inRange = k.midi >= lo && k.midi <= hi;
          const isActive = activeSet.has(k.midi);
          return (
            <rect
              key={`mw-${k.midi}`}
              x={k.x}
              y={3}
              width={k.w}
              height={16.5}
              fill={isActive ? LCD_INK : inRange ? LCD_DIM : LCD_BG}
              stroke={inRange || isActive ? LCD_INK : LCD_MID}
              stroke-width={inRange ? '0.65' : '0.45'}
            />
          );
        })}

        {PIANO_88_KEYS.blacks.map((k) => {
          const inRange = k.midi >= lo && k.midi <= hi;
          const isActive = activeSet.has(k.midi);
          return (
            <g key={`mb-${k.midi}`}>
              <rect
                x={k.x}
                y={3}
                width={k.w}
                height={10}
                fill={isActive || inRange ? LCD_INK : LCD_MID}
                stroke={isActive ? LCD_BG : undefined}
                stroke-width={isActive ? '0.6' : undefined}
              />
              {isActive && (
                <rect
                  x={k.x + 0.9}
                  y={8.5}
                  width={k.w - 1.8}
                  height={3}
                  fill={LCD_BG}
                />
              )}
            </g>
          );
        })}

        {hasRange && (
          <g>
            <rect x={rangeX1} y={0.5} width={rangeX2 - rangeX1} height={2} fill={LCD_INK} />
            <line x1={rangeX1} y1={0.5} x2={rangeX1} y2={20} stroke={LCD_INK} stroke-width="1.3" />
            <line x1={rangeX2} y1={0.5} x2={rangeX2} y2={20} stroke={LCD_INK} stroke-width="1.3" />
          </g>
        )}

        <polygon
          points={`${C4_CENTER_X},20 ${C4_CENTER_X - 3},24 ${C4_CENTER_X + 3},24`}
          fill={LCD_INK}
        />
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// b) BlackGroupDiagram — 1-octave 2-black / 3-black landmark diagram
// ---------------------------------------------------------------------------

export interface BlackGroupDiagramProps {
  highlightLetter?: Letter | null;
}

const OCTAVE_WHITES: readonly Letter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const OCTAVE_BLACK_AFTER_IDX: readonly number[] = [0, 1, 3, 4, 5]; // C#, D#, F#, G#, A#

export function BlackGroupDiagram(props: BlackGroupDiagramProps) {
  const viewW = 308;
  const viewH = 52;
  const keyW = 44; // 7 * 44 = 308
  const blackW = 24;
  const hi = props.highlightLetter ?? null;

  return (
    <div
      class="lcd-widget-box"
      data-testid="black-group-diagram"
      style={{ padding: '3px 5px', gap: '0' }}
    >
      <svg
        viewBox={`0 0 ${viewW} ${viewH}`}
        width="100%"
        role="img"
        aria-label="黑键分组图：2黑键 左找 C 与 3黑键 左找 F"
        style={{ display: 'block', maxHeight: '52px' }}
      >
        {/* 2-black group bracket (left anchor C: x = 2..126) */}
        <path d="M2 14 V10 H126 V14" fill="none" stroke={LCD_INK} stroke-width="1.3" />
        <rect x={24} y={1} width={80} height={11} fill={LCD_BG} />
        <text
          x={64}
          y={9.5}
          font-size="8.8"
          font-weight="800"
          fill={LCD_INK}
          text-anchor="middle"
        >
          2黑键 (左找 C)
        </text>

        {/* 3-black group bracket (left anchor F: x = 136..306) */}
        <path d="M136 14 V10 H306 V14" fill="none" stroke={LCD_INK} stroke-width="1.3" />
        <rect x={181} y={1} width={80} height={11} fill={LCD_BG} />
        <text
          x={221}
          y={9.5}
          font-size="8.8"
          font-weight="800"
          fill={LCD_INK}
          text-anchor="middle"
        >
          3黑键 (左找 F)
        </text>

        {/* 7 white keys — print only C/F landmarks by default; print highlightLetter inverted when set */}
        {OCTAVE_WHITES.map((letter, idx) => {
          const x = idx * keyW + 1;
          const isHighlighted = hi === letter;
          const isLandmark = letter === 'C' || letter === 'F';
          const showLetter = isHighlighted || isLandmark;
          return (
            <g key={letter} data-letter={letter}>
              <rect
                x={x}
                y={16}
                width={keyW - 2}
                height={35}
                rx={2}
                fill={isHighlighted ? LCD_INK : LCD_BG}
                stroke={LCD_INK}
                stroke-width="1.2"
              />
              {showLetter && (
                <text
                  x={x + (keyW - 2) / 2}
                  y={46.5}
                  font-size="11.5"
                  font-weight="800"
                  fill={isHighlighted ? LCD_BG : LCD_INK}
                  text-anchor="middle"
                >
                  {letter}
                </text>
              )}
            </g>
          );
        })}

        {/* 5 black keys */}
        {OCTAVE_BLACK_AFTER_IDX.map((afterIdx) => {
          const x = (afterIdx + 1) * keyW - blackW / 2;
          const leftLetter = OCTAVE_WHITES[afterIdx];
          const rightLetter = OCTAVE_WHITES[afterIdx + 1];
          const touchesHighlight = hi !== null && (hi === leftLetter || hi === rightLetter);
          return (
            <rect
              key={`bk-${afterIdx}`}
              x={x}
              y={16}
              width={blackW}
              height={19.5}
              rx={1.5}
              fill={LCD_INK}
              stroke={touchesHighlight ? LCD_BG : LCD_INK}
              stroke-width={touchesHighlight ? '1.1' : '0.8'}
            />
          );
        })}
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// c) RollingHitRail — 1-bit -140ms | 0 | +140ms rolling timing offset rail
// ---------------------------------------------------------------------------

export interface RollingHitRailProps {
  deltasMs: readonly number[];
  lastGrade?: 'perfect' | 'good' | 'miss' | null;
  lastLabel?: string;
}

function summarizeBias(deltas: readonly number[]): string | null {
  if (deltas.length < 3) return null;
  const sum = deltas.reduce((acc, v) => acc + v, 0);
  const avg = Math.round(sum / deltas.length);
  const signed = avg > 0 ? `+${avg}ms` : `${avg}ms`;
  const verdict = avg <= -12 ? '略抢拍' : avg >= 12 ? '略拖拍' : '很稳';
  return `均值 ${signed} · ${verdict}`;
}

export function RollingHitRail(props: RollingHitRailProps) {
  const recent = props.deltasMs.slice(-8);
  const biasSummary = summarizeBias(recent);
  const viewW = 300;
  const viewH = 32;
  const axisX1 = 18;
  const axisX2 = 282;
  const centerX = (axisX1 + axisX2) / 2; // 150
  const halfSpan = (axisX2 - axisX1) / 2; // 132 (1.1px per ms)
  const axisY = 15;

  const deltaToX = (ms: number): number => {
    const clamped = Math.max(-ACCEPT_WINDOW_MS, Math.min(ACCEPT_WINDOW_MS, ms));
    return centerX + (clamped / ACCEPT_WINDOW_MS) * halfSpan;
  };

  const gradeTag =
    props.lastLabel ??
    (props.lastGrade === 'perfect'
      ? '精准'
      : props.lastGrade === 'good'
        ? '合拍'
        : props.lastGrade === 'miss'
          ? '偏移'
          : null);

  return (
    <div
      class="lcd-widget-box"
      data-testid="rolling-hit-rail"
      style={{ padding: '4px 6px', gap: '2px' }}
    >
      <div class="lcd-widget-head">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <span>节拍偏差轨</span>
          {gradeTag && (
            <span
              class={props.lastGrade === 'miss' ? undefined : 'lcd-inv-tag'}
              style={
                props.lastGrade === 'miss'
                  ? {
                      border: `1px solid ${LCD_INK}`,
                      borderRadius: '2px',
                      padding: '0 4px',
                      fontSize: '9px',
                      fontWeight: 800,
                    }
                  : { padding: '0 4px', fontSize: '9px' }
              }
            >
              {gradeTag}
            </span>
          )}
        </span>
        <span class="tnum" style={{ color: biasSummary ? LCD_INK : LCD_MID }}>
          {biasSummary ?? (recent.length > 0 ? `样本 ${recent.length}/8` : '对齐 0ms 中心')}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${viewW} ${viewH}`}
        width="100%"
        role="img"
        aria-label={`节奏时值偏差轨 -${ACCEPT_WINDOW_MS}ms 到 +${ACCEPT_WINDOW_MS}ms`}
        style={{ display: 'block', maxHeight: '34px' }}
      >
        {/* Shaded ±PERFECT_WINDOW_MS (±65ms) target band */}
        <rect
          x={deltaToX(-PERFECT_WINDOW_MS)}
          y={9}
          width={deltaToX(PERFECT_WINDOW_MS) - deltaToX(-PERFECT_WINDOW_MS)}
          height={12}
          fill={LCD_DIM}
        />

        {/* Axis line & scale ticks */}
        <line x1={axisX1} y1={axisY} x2={axisX2} y2={axisY} stroke={LCD_MID} stroke-width="1.1" />
        {[-ACCEPT_WINDOW_MS, -PERFECT_WINDOW_MS, PERFECT_WINDOW_MS, ACCEPT_WINDOW_MS].map((ms) => {
          const tx = deltaToX(ms);
          return (
            <line
              key={ms}
              x1={tx}
              y1={axisY - 3.5}
              x2={tx}
              y2={axisY + 3.5}
              stroke={LCD_MID}
              stroke-width="1"
            />
          );
        })}

        {/* Center 0 diamond */}
        <polygon
          points={`${centerX},${axisY - 5} ${centerX + 4.2},${axisY} ${centerX},${axisY + 5} ${centerX - 4.2},${axisY}`}
          fill={LCD_BG}
          stroke={LCD_INK}
          stroke-width="1.4"
        />

        {/* Up to 8 rolling tap deltas */}
        {recent.map((ms, idx) => {
          const x = deltaToX(ms);
          const isLatest = idx === recent.length - 1;
          const age = recent.length - 1 - idx;
          if (isLatest) {
            return (
              <g key={`hit-${idx}`}>
                <line x1={x} y1={4} x2={x} y2={24} stroke={LCD_INK} stroke-width="2.6" stroke-linecap="round" />
                <circle cx={x} cy={4} r="2.2" fill={LCD_INK} />
              </g>
            );
          }
          const halfH = Math.max(3.2, 8.2 - age * 0.75);
          return (
            <line
              key={`hit-${idx}`}
              x1={x}
              y1={axisY - halfH}
              x2={x}
              y2={axisY + halfH}
              stroke={LCD_MID}
              stroke-width={age <= 2 ? '1.6' : '1.1'}
              stroke-linecap="round"
            />
          );
        })}

        {/* Axis end & center labels */}
        <text x={axisX1} y={30.5} font-size="8.2" font-weight="700" fill={LCD_MID} text-anchor="start">
          抢拍 -{ACCEPT_WINDOW_MS}ms
        </text>
        <text x={centerX} y={30.5} font-size="8.2" font-weight="800" fill={LCD_INK} text-anchor="middle">
          0 正拍
        </text>
        <text x={axisX2} y={30.5} font-size="8.2" font-weight="700" fill={LCD_MID} text-anchor="end">
          +{ACCEPT_WINDOW_MS}ms 拖拍
        </text>
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// d) IntervalDistanceViz — 1.5-octave compact 1-bit interval keyboard span
// ---------------------------------------------------------------------------

export interface IntervalDistanceVizProps {
  fromMidi?: number;
  toMidi?: number;
  /** Legacy aliases kept optional so existing callers compile cleanly until updated */
  lowMidi?: number;
  highMidi?: number;
  extraTargetMidis?: readonly number[];
  guessMidi?: number | null;
  title: string;
  subtitle?: string;
}

interface SpanKey {
  midi: number;
  isBlack: boolean;
  x: number;
  w: number;
  cx: number;
  label: string;
}

function buildCompactSpan(
  points: readonly number[],
): { whites: SpanKey[]; blacks: SpanKey[]; byMidi: Map<number, SpanKey> } {
  const safePoints = points.length > 0 ? points : [60];
  const minMidi = Math.min(...safePoints);
  const maxMidi = Math.max(...safePoints);

  // Find white key at or below minMidi
  let startMidi = minMidi;
  while (isBlackKeyMidi(startMidi)) startMidi--;

  // Add 1 white key of left padding if span still fits within 11 white keys
  let candidateStart = startMidi - 1;
  while (isBlackKeyMidi(candidateStart)) candidateStart--;
  let whiteCountFromCandidate = 0;
  for (let m = candidateStart; m <= maxMidi; m++) {
    if (!isBlackKeyMidi(m)) whiteCountFromCandidate++;
  }
  if (whiteCountFromCandidate <= 10 && candidateStart >= 21) {
    startMidi = candidateStart;
  }

  // Collect at least 11 white keys (1.5 octaves) and ensure maxMidi is included
  const rawWhites: number[] = [];
  const rawBlacks: Array<{ midi: number; afterWhiteIdx: number }> = [];
  let cursor = startMidi;
  while (rawWhites.length < 11 || cursor <= maxMidi) {
    if (!isBlackKeyMidi(cursor)) {
      rawWhites.push(cursor);
    } else if (rawWhites.length > 0) {
      rawBlacks.push({ midi: cursor, afterWhiteIdx: rawWhites.length - 1 });
    }
    cursor++;
    if (rawWhites.length >= 15) break;
  }
  // If maxMidi landed on a black key right after the last white key, include the white key after it
  if (isBlackKeyMidi(maxMidi) && maxMidi >= rawWhites[rawWhites.length - 1]!) {
    let nextW = maxMidi + 1;
    while (isBlackKeyMidi(nextW)) nextW++;
    rawWhites.push(nextW);
    if (!rawBlacks.some((b) => b.midi === maxMidi)) {
      rawBlacks.push({ midi: maxMidi, afterWhiteIdx: rawWhites.length - 2 });
    }
  }

  const viewW = 308;
  const whiteW = viewW / rawWhites.length;
  const blackW = whiteW * 0.62;
  const byMidi = new Map<number, SpanKey>();

  const whites: SpanKey[] = rawWhites.map((midi, idx) => {
    const x = idx * whiteW;
    const key: SpanKey = {
      midi,
      isBlack: false,
      x,
      w: whiteW,
      cx: x + whiteW / 2,
      label: pitchFromMidi(midi).letter,
    };
    byMidi.set(midi, key);
    return key;
  });

  const blacks: SpanKey[] = rawBlacks
    .filter((b) => b.afterWhiteIdx >= 0 && b.afterWhiteIdx < rawWhites.length - 1)
    .map((b) => {
      const x = (b.afterWhiteIdx + 1) * whiteW - blackW / 2;
      const key: SpanKey = {
        midi: b.midi,
        isBlack: true,
        x,
        w: blackW,
        cx: x + blackW / 2,
        label: pitchFromMidi(b.midi).label,
      };
      byMidi.set(b.midi, key);
      return key;
    });

  return { whites, blacks, byMidi };
}

export function IntervalDistanceViz(props: IntervalDistanceVizProps) {
  const startMidi = props.fromMidi ?? props.lowMidi ?? 60;
  const endMidi = props.toMidi ?? props.highMidi ?? 60;
  const extraTargets = props.extraTargetMidis ?? [];
  const delta = endMidi - startMidi;
  const showGuess =
    props.guessMidi !== undefined &&
    props.guessMidi !== null &&
    props.guessMidi !== endMidi;

  const targetSet = new Set<number>([startMidi, endMidi, ...extraTargets]);
  const spanPoints = [startMidi, endMidi, ...extraTargets];
  if (showGuess && props.guessMidi != null) spanPoints.push(props.guessMidi);

  const span = buildCompactSpan(spanPoints);
  const startKey = span.byMidi.get(startMidi);
  const endKey = span.byMidi.get(endMidi);
  const guessKey = showGuess && props.guessMidi != null ? span.byMidi.get(props.guessMidi) : undefined;

  const viewW = 308;
  const viewH = 48;
  const keyTop = 16;
  const whiteH = 31;
  const blackH = 18.5;

  const fromName = pitchFromMidi(startMidi).name;
  const toName = pitchFromMidi(endMidi).name;
  const spanBadge = delta === 0 ? '0 半音' : delta > 0 ? `+${delta} 半音` : `${delta} 半音`;

  const labelRectW = 56;
  const rawMidX = startKey && endKey ? (startKey.cx + endKey.cx) / 2 : viewW / 2;
  const labelRectX = Math.max(2, Math.min(viewW - 58, rawMidX - labelRectW / 2));
  const labelTextX = labelRectX + labelRectW / 2;

  return (
    <div
      class="lcd-widget-box"
      data-testid="interval-distance-viz"
      style={{ padding: '4px 6px', gap: '3px' }}
    >
      <div class="lcd-widget-head">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
          <span>{props.title}</span>
          {props.subtitle && (
            <span style={{ color: LCD_MID, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {props.subtitle}
            </span>
          )}
        </span>
        <span class="lcd-inv-tag tnum" style={{ padding: '1px 5px', fontSize: '9.5px' }}>
          {spanBadge}
        </span>
      </div>

      {showGuess && (
        <div
          class="mono"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '8.5px',
            fontWeight: 700,
            color: LCD_MID,
            lineHeight: 1.15,
          }}
        >
          <span>实心=正解 · 虚线=你选</span>
          {guessKey && <span>你选 {pitchFromMidi(guessKey.midi).name}</span>}
        </div>
      )}

      <svg
        viewBox={`0 0 ${viewW} ${viewH}`}
        width="100%"
        role="img"
        aria-label={`${props.title} ${fromName} 到 ${toName} ${spanBadge}`}
        style={{ display: 'block', maxHeight: '48px' }}
      >
        {/* Directed interval span bracket between startMidi and endMidi */}
        {startKey && endKey && (
          <g>
            {startKey.midi === endKey.midi ? (
              <line
                x1={startKey.cx}
                y1={8}
                x2={startKey.cx}
                y2={keyTop - 1}
                stroke={LCD_INK}
                stroke-width="1.5"
              />
            ) : (
              <path
                d={`M${startKey.cx} ${keyTop - 1} V9 H${endKey.cx} V${keyTop - 1}`}
                fill="none"
                stroke={LCD_INK}
                stroke-width="1.5"
              />
            )}
            <rect
              x={labelRectX}
              y={1}
              width={labelRectW}
              height={11}
              fill={LCD_BG}
            />
            <text
              x={labelTextX}
              y={9.5}
              font-size="8.8"
              font-weight="800"
              fill={LCD_INK}
              text-anchor="middle"
            >
              {fromName}→{toName}
            </text>
          </g>
        )}

        {/* White keys */}
        {span.whites.map((k) => {
          const isTarget = targetSet.has(k.midi);
          const isGuess = showGuess && k.midi === props.guessMidi;
          return (
            <g key={`iv-w-${k.midi}`}>
              <rect
                x={k.x + 0.5}
                y={keyTop}
                width={k.w - 1}
                height={whiteH}
                rx={1.5}
                fill={isTarget ? LCD_INK : isGuess ? LCD_DIM : LCD_BG}
                stroke={LCD_INK}
                stroke-width={isTarget ? '1.2' : '0.9'}
              />
              {isGuess && !isTarget && (
                <>
                  <rect
                    x={k.x + 2.2}
                    y={keyTop + 2}
                    width={k.w - 4.4}
                    height={whiteH - 4}
                    rx={1}
                    fill="none"
                    stroke={LCD_INK}
                    stroke-width="1.2"
                    stroke-dasharray="2.5 1.8"
                  />
                  <circle
                    cx={k.cx}
                    cy={keyTop + 11}
                    r="2.2"
                    fill={LCD_BG}
                    stroke={LCD_INK}
                    stroke-width="1.3"
                  />
                  <text
                    x={k.cx}
                    y={keyTop + whiteH - 4.8}
                    font-size="8.5"
                    font-weight="800"
                    fill={LCD_INK}
                    text-anchor="middle"
                  >
                    {k.label}
                  </text>
                </>
              )}
              {isTarget && (
                <text
                  x={k.cx}
                  y={keyTop + whiteH - 5.5}
                  font-size="9"
                  font-weight="800"
                  fill={LCD_BG}
                  text-anchor="middle"
                >
                  {k.label}
                </text>
              )}
              {!isTarget && !isGuess && k.label === 'C' && (
                <text
                  x={k.cx}
                  y={keyTop + whiteH - 5}
                  font-size="7.8"
                  font-weight="700"
                  fill={LCD_MID}
                  text-anchor="middle"
                >
                  C
                </text>
              )}
            </g>
          );
        })}

        {/* Black keys */}
        {span.blacks.map((k) => {
          const isTarget = targetSet.has(k.midi);
          const isGuess = showGuess && k.midi === props.guessMidi;
          const canShowBlackLabel = k.w >= 11.5;
          const blackFontSize = k.w >= 15 ? '7.0' : '6.2';
          return (
            <g key={`iv-b-${k.midi}`}>
              <rect
                x={k.x}
                y={keyTop}
                width={k.w}
                height={blackH}
                rx={1.2}
                fill={isTarget ? LCD_INK : isGuess ? LCD_BG : LCD_MID}
                stroke={isTarget ? LCD_BG : LCD_INK}
                stroke-width={isGuess ? '1.3' : '0.8'}
                stroke-dasharray={isGuess && !isTarget ? '2 1.5' : undefined}
              />
              {isTarget &&
                (canShowBlackLabel ? (
                  <text
                    x={k.cx}
                    y={keyTop + blackH - 4.5}
                    font-size={blackFontSize}
                    font-weight="800"
                    fill={LCD_BG}
                    text-anchor="middle"
                  >
                    {k.label}
                  </text>
                ) : (
                  <circle cx={k.cx} cy={keyTop + blackH - 5.5} r="2.4" fill={LCD_BG} />
                ))}
              {isGuess && !isTarget && (
                <>
                  <circle
                    cx={k.cx}
                    cy={keyTop + 5.2}
                    r="2"
                    fill={LCD_BG}
                    stroke={LCD_INK}
                    stroke-width="1.1"
                  />
                  {canShowBlackLabel && (
                    <text
                      x={k.cx}
                      y={keyTop + blackH - 3.2}
                      font-size={blackFontSize}
                      font-weight="800"
                      fill={LCD_INK}
                      text-anchor="middle"
                    >
                      {k.label}
                    </text>
                  )}
                </>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------------------
// e) PixelProgressBar — crisp 7px-tall 1-bit segmented progress bar
// ---------------------------------------------------------------------------

export interface PixelProgressBarProps {
  current: number;
  total: number;
  ariaLabel?: string;
}

export function PixelProgressBar(props: PixelProgressBarProps) {
  const total = Math.max(1, Math.round(props.total));
  const current = Math.max(0, Math.min(total, Math.round(props.current)));
  return (
    <div
      class="lcd-xp-bar"
      role="progressbar"
      aria-label={props.ariaLabel ?? `进度 ${current} / ${total}`}
      aria-valuenow={current}
      aria-valuemin={0}
      aria-valuemax={total}
    >
      {Array.from({ length: total }).map((_, idx) => (
        <span key={idx} class={`lcd-xp-cell ${idx < current ? 'filled' : ''}`} />
      ))}
    </div>
  );
}
