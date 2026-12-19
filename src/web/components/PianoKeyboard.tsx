import { useRef, useState } from 'preact/hooks';
import {
  KeyboardLayoutMode,
  KeyRect,
  buildKeyboardLayout,
  hitTestKey,
} from '../../core/engraving/keyboardLayout';
import { DisplayMode, HintLevel, formatPitchLabel } from '../../core/music/pitch';

export interface PianoKeyboardProps {
  startMidi?: number;
  whiteKeyCount?: number;
  mode?: KeyboardLayoutMode;
  preferFlat?: boolean;
  displayMode: DisplayMode;
  hintLevel: HintLevel;
  showBlackGroupGuides?: boolean;
  highlightMidis?: readonly number[];
  correctMidis?: readonly number[];
  wrongMidis?: readonly number[];
  fingerLabels?: Readonly<Record<number, string>>;
  onPress: (midi: number, key: KeyRect) => void;
  onRelease?: (midi: number) => void;
}

function bottomRoundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x} ${y} H${x + w} V${y + h - r} Q${x + w} ${y + h} ${x + w - r} ${y + h} H${x + r} Q${x} ${y + h} ${x} ${y + h - r} Z`;
}

export function PianoKeyboard(props: PianoKeyboardProps) {
  const geom = buildKeyboardLayout({
    startMidi: props.startMidi ?? 60,
    whiteKeyCount: props.whiteKeyCount ?? 8,
    mode: props.mode ?? 'single-octave',
    preferFlat: props.preferFlat,
  });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointerMapRef = useRef<Map<number, number>>(new Map());
  const [pressedMidis, setPressedMidis] = useState<number[]>([]);

  const syncPressed = () => {
    setPressedMidis(Array.from(new Set(pointerMapRef.current.values())));
  };

  const hitFromEvent = (e: PointerEvent): KeyRect | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const normX = ((e.clientX - rect.left) / rect.width) * geom.width;
    const normY = ((e.clientY - rect.top) / rect.height) * geom.height;
    return hitTestKey(geom.keys, normX, normY);
  };

  const handlePointerDown = (e: PointerEvent) => {
    e.preventDefault();
    const target = e.currentTarget as SVGSVGElement;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without capture support.
    }
    const hit = hitFromEvent(e);
    if (!hit) return;
    pointerMapRef.current.set(e.pointerId, hit.midi);
    syncPressed();
    props.onPress(hit.midi, hit);
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!pointerMapRef.current.has(e.pointerId)) return;
    const hit = hitFromEvent(e);
    const prev = pointerMapRef.current.get(e.pointerId);
    if (hit && hit.midi !== prev) {
      if (prev !== undefined) props.onRelease?.(prev);
      pointerMapRef.current.set(e.pointerId, hit.midi);
      syncPressed();
      props.onPress(hit.midi, hit);
    }
  };

  const handlePointerEnd = (e: PointerEvent) => {
    const prev = pointerMapRef.current.get(e.pointerId);
    if (prev !== undefined) {
      pointerMapRef.current.delete(e.pointerId);
      syncPressed();
      props.onRelease?.(prev);
    }
  };

  const whiteKeys = geom.keys.filter((k) => !k.isBlack);
  const blackKeys = geom.keys.filter((k) => k.isBlack);

  const viewW = 320;
  const viewH = geom.rows === 2 ? 236 : 152;
  const sx = viewW / geom.width;
  const sy = viewH / geom.height;

  const keyFill = (key: KeyRect): string => {
    const isPressed = pressedMidis.includes(key.midi);
    if (props.wrongMidis?.includes(key.midi)) return key.isBlack ? '#8C231A' : '#F3C7C2';
    if (props.correctMidis?.includes(key.midi)) return key.isBlack ? '#175436' : '#C3DFD0';
    if (props.highlightMidis?.includes(key.midi)) return key.isBlack ? '#9A5D18' : '#F1DFB6';
    if (isPressed) return key.isBlack ? '#34322E' : '#EAE5DA';
    return key.isBlack ? 'url(#pk-ebony)' : 'url(#pk-ivory)';
  };

  return (
    <div class="piano-wrap">
      {props.showBlackGroupGuides && geom.rows === 1 && (
        <div
          class="row-between"
          data-testid="black-group-guides"
          style={{ marginBottom: '8px', gap: '8px' }}
        >
          <span
            style={{
              flex: '0 0 38%',
              textAlign: 'center',
              fontSize: '11px',
              fontWeight: 600,
              color: 'var(--ink-2)',
              borderBottom: '1.5px solid var(--brass)',
              paddingBottom: '3px',
            }}
          >
            2 黑键 · 左找 C
          </span>
          <span
            style={{
              flex: '1',
              textAlign: 'center',
              fontSize: '11px',
              fontWeight: 600,
              color: 'var(--ink-2)',
              borderBottom: '1.5px solid var(--ink)',
              paddingBottom: '3px',
            }}
          >
            3 黑键 · 左找 F
          </span>
        </div>
      )}
      {geom.rows === 2 && (
        <div
          class="row-between mono"
          style={{ fontSize: '10px', color: 'var(--ink-3)', marginBottom: '6px', letterSpacing: '0.04em' }}
        >
          <span>RH 高音区 C4–C5</span>
          <span>LH 低音区 C3–C4</span>
        </div>
      )}
      <div
        style={{
          background: '#1C1B18',
          padding: '4px 3px 3px',
          borderRadius: '6px',
        }}
      >
        <svg
          ref={svgRef}
          class="piano-svg"
          viewBox={`0 0 ${viewW} ${viewH}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          role="group"
          aria-label="虚拟钢琴键盘"
        >
          <defs>
            <linearGradient id="pk-ivory" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#FDFCF9" />
              <stop offset="86%" stop-color="#F7F4EC" />
              <stop offset="100%" stop-color="#E7E1D3" />
            </linearGradient>
            <linearGradient id="pk-ebony" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#2D2B27" />
              <stop offset="80%" stop-color="#191815" />
              <stop offset="100%" stop-color="#0E0D0B" />
            </linearGradient>
          </defs>

          {whiteKeys.map((key) => {
            const x = key.x * sx;
            const y = key.y * sy;
            const w = key.width * sx;
            const h = key.height * sy;
            const cx = x + w / 2;
            const isPressed = pressedMidis.includes(key.midi);
            const lbl = formatPitchLabel(key.pitch, props.displayMode);
            const finger = props.fingerLabels?.[key.midi];
            const showText = props.hintLevel === 'beginner';
            const showMiddleDot = key.isMiddleC && props.hintLevel !== 'bare' && !finger;
            const compact = geom.rows === 2 || whiteKeys.length > 8;
            return (
              <g
                key={`w-${key.row}-${key.midi}`}
                data-midi={key.midi}
                data-key-label={key.pitch.name}
                transform={isPressed ? 'translate(0, 1.5)' : undefined}
              >
                <path
                  d={bottomRoundedRectPath(x + 0.8, y, w - 1.6, h - 1.5, 4)}
                  fill={keyFill(key)}
                  stroke="#CFC8B8"
                  stroke-width="0.9"
                />
                {showMiddleDot && (
                  <circle
                    cx={cx}
                    cy={y + h - (compact ? 29 : 36)}
                    r={compact ? '2.8' : '3.2'}
                    fill="#A6651B"
                  />
                )}
                {finger && (
                  <g>
                    <circle cx={cx} cy={y + h * 0.67} r={compact ? '8.5' : '10'} fill="#161513" />
                    <text
                      x={cx}
                      y={y + h * 0.67 + 3.6}
                      font-size={compact ? '9.5' : '10.5'}
                      font-weight="700"
                      fill="#FAF8F4"
                      text-anchor="middle"
                    >
                      {finger}
                    </text>
                  </g>
                )}
                {showText && (
                  <>
                    <text
                      x={cx}
                      y={y + h - (lbl.secondary ? (compact ? 16 : 19) : 10)}
                      font-size={compact ? '10.5' : '12.5'}
                      font-weight="700"
                      fill="#161513"
                      text-anchor="middle"
                    >
                      {lbl.primary}
                    </text>
                    {lbl.secondary && (
                      <text
                        x={cx}
                        y={y + h - 6.5}
                        font-size={compact ? '8' : '9'}
                        font-weight="500"
                        fill="#7A756B"
                        text-anchor="middle"
                      >
                        {lbl.secondary}
                      </text>
                    )}
                  </>
                )}
              </g>
            );
          })}

          {blackKeys.map((key) => {
            const x = key.x * sx;
            const y = key.y * sy;
            const w = key.width * sx;
            const h = key.height * sy;
            const cx = x + w / 2;
            const isPressed = pressedMidis.includes(key.midi);
            const finger = props.fingerLabels?.[key.midi];
            const compact = geom.rows === 2 || whiteKeys.length > 8;
            return (
              <g
                key={`b-${key.row}-${key.midi}`}
                data-midi={key.midi}
                data-key-label={key.pitch.name}
                transform={isPressed ? 'translate(0, 1.5)' : undefined}
              >
                <path
                  d={bottomRoundedRectPath(x, y, w, h, 3)}
                  fill={keyFill(key)}
                  stroke="#0C0B09"
                  stroke-width="0.9"
                />
                <line
                  x1={x + 2.5}
                  y1={y + 2}
                  x2={x + 2.5}
                  y2={y + h - 6}
                  stroke="rgba(255,255,255,0.12)"
                  stroke-width="1"
                />
                {finger && (
                  <text
                    x={cx}
                    y={y + h - 8}
                    font-size={compact ? '9' : '10'}
                    font-weight="700"
                    fill="#F3D08E"
                    text-anchor="middle"
                  >
                    {finger}
                  </text>
                )}
                {props.hintLevel === 'beginner' && !finger && (
                  <text
                    x={cx}
                    y={y + h - 8}
                    font-size={compact ? '7.5' : '8.5'}
                    font-weight="600"
                    fill="#B7B1A5"
                    text-anchor="middle"
                  >
                    {key.pitch.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
