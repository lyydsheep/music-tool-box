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
  labelsFaded?: boolean;
  showBlackGroupGuides?: boolean;
  highlightMidis?: readonly number[];
  correctMidis?: readonly number[];
  wrongMidis?: readonly number[];
  dotMidis?: readonly number[];
  fingerLabels?: Readonly<Record<number, string>>;
  deckLabel?: string;
  deckRightLabel?: string;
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
  const viewH = geom.rows === 2 ? 228 : 148;
  const sx = viewW / geom.width;
  const sy = viewH / geom.height;

  const keyFill = (key: KeyRect): string => {
    const isPressed = pressedMidis.includes(key.midi);
    if (props.wrongMidis?.includes(key.midi)) return key.isBlack ? '#8C231A' : '#F8CCC2';
    if (props.correctMidis?.includes(key.midi)) return key.isBlack ? '#156A3A' : '#CBEED7';
    if (props.highlightMidis?.includes(key.midi)) return key.isBlack ? '#B8421B' : '#FCE0D4';
    if (isPressed) return key.isBlack ? '#383C44' : '#DFDCD1';
    return key.isBlack ? 'url(#pk-ebony)' : 'url(#pk-ivory)';
  };

  const labelOpacity = props.labelsFaded ? 0.12 : 1;

  return (
    <div class="piano-wrap">
      {props.showBlackGroupGuides && geom.rows === 1 && (
        <div
          class="row-between mono"
          data-testid="black-group-guides"
          style={{ marginBottom: '5px', gap: '6px', fontSize: '10px', color: '#cbd2dc' }}
        >
          <span
            style={{
              flex: '0 0 38%',
              textAlign: 'center',
              borderBottom: '2px solid #e85222',
              paddingBottom: '2px',
            }}
          >
            2 黑键 · 左找 C
          </span>
          <span
            style={{
              flex: '1',
              textAlign: 'center',
              borderBottom: '2px solid #9ca3af',
              paddingBottom: '2px',
            }}
          >
            3 黑键 · 左找 F
          </span>
        </div>
      )}
      {geom.rows === 2 && (
        <div
          class="row-between mono"
          style={{ fontSize: '9.5px', color: '#9ba1a8', marginBottom: '4px' }}
        >
          <span>上排 RH C4-C5</span>
          <span>下排 LH C3-C4</span>
        </div>
      )}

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
            <stop offset="0%" stop-color="#F7F5EE" />
            <stop offset="86%" stop-color="#ECE9DE" />
            <stop offset="100%" stop-color="#D7D2C5" />
          </linearGradient>
          <linearGradient id="pk-ebony" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#353942" />
            <stop offset="80%" stop-color="#1E2025" />
            <stop offset="100%" stop-color="#111316" />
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
          const hasOrangeDot =
            props.dotMidis?.includes(key.midi) ||
            props.highlightMidis?.includes(key.midi) ||
            (key.isMiddleC && props.hintLevel === 'guided' && !finger);
          const compact = geom.rows === 2 || whiteKeys.length > 8;
          return (
            <g
              key={`w-${key.row}-${key.midi}`}
              data-midi={key.midi}
              data-key-label={key.pitch.name}
              transform={isPressed ? 'translate(0, 2)' : undefined}
            >
              <path
                d={bottomRoundedRectPath(x + 1, y, w - 2, h - 2.5, 4.5)}
                fill={keyFill(key)}
                stroke="#0F1114"
                stroke-width="1"
              />
              {hasOrangeDot && !finger && (
                <circle
                  cx={cx}
                  cy={y + h - (compact ? 29 : 36)}
                  r={compact ? '3.1' : '3.8'}
                  fill="#E85222"
                />
              )}
              {finger && (
                <g>
                  <circle cx={cx} cy={y + h * 0.67} r={compact ? '8.5' : '9.8'} fill="#181A17" />
                  <text
                    x={cx}
                    y={y + h * 0.67 + 3.6}
                    font-size={compact ? '9.5' : '10.5'}
                    font-weight="700"
                    fill="#F7F5EE"
                    text-anchor="middle"
                  >
                    {finger}
                  </text>
                </g>
              )}
              {showText && (
                <g opacity={labelOpacity}>
                  <text
                    x={cx}
                    y={y + h - (lbl.secondary ? (compact ? 16 : 19) : 10)}
                    font-size={compact ? '10.5' : '12.5'}
                    font-weight="800"
                    fill="#181A17"
                    text-anchor="middle"
                  >
                    {lbl.primary}
                  </text>
                  {lbl.secondary && (
                    <text
                      x={cx}
                      y={y + h - 6.5}
                      font-size={compact ? '8' : '8.8'}
                      font-weight="600"
                      fill="#5A5E56"
                      text-anchor="middle"
                    >
                      {lbl.secondary}
                    </text>
                  )}
                </g>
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
          const hasOrangeDot =
            props.dotMidis?.includes(key.midi) || props.highlightMidis?.includes(key.midi);
          const compact = geom.rows === 2 || whiteKeys.length > 8;
          return (
            <g
              key={`b-${key.row}-${key.midi}`}
              data-midi={key.midi}
              data-key-label={key.pitch.name}
              transform={isPressed ? 'translate(0, 2)' : undefined}
            >
              <path
                d={bottomRoundedRectPath(x, y, w, h, 3.2)}
                fill={keyFill(key)}
                stroke="#0A0B0D"
                stroke-width="1"
              />
              <line
                x1={x + 2.5}
                y1={y + 2}
                x2={x + 2.5}
                y2={y + h - 6}
                stroke="rgba(255,255,255,0.12)"
                stroke-width="1"
              />
              {hasOrangeDot && !finger && (
                <circle cx={cx} cy={y + h - 18} r="2.8" fill="#E85222" />
              )}
              {finger && (
                <text
                  x={cx}
                  y={y + h - 8}
                  font-size={compact ? '9' : '10'}
                  font-weight="700"
                  fill="#FDE047"
                  text-anchor="middle"
                >
                  {finger}
                </text>
              )}
              {props.hintLevel === 'beginner' && !finger && (
                <text
                  x={cx}
                  y={y + h - 8}
                  font-size={compact ? '7.5' : '8.2'}
                  font-weight="700"
                  fill="#C4C9D0"
                  opacity={labelOpacity}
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
  );
}
