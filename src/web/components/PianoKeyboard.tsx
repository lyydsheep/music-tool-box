import { useEffect, useRef, useState } from 'preact/hooks';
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

function useCompactHeight(): boolean {
  const [isCompactH, setIsCompactH] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(max-height: 700px)').matches;
    }
    return false;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-height: 700px)');
    const onChange = (e: MediaQueryListEvent) => setIsCompactH(e.matches);
    setIsCompactH(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return isCompactH;
}

export function PianoKeyboard(props: PianoKeyboardProps) {
  const isCompactH = useCompactHeight();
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
  const viewH = geom.rows === 2 ? (isCompactH ? 168 : 198) : isCompactH ? 128 : 172;
  const sx = viewW / geom.width;
  const sy = viewH / geom.height;
  const isDualRow = geom.rows === 2;
  const showCOctave = whiteKeys.length > 8 || isDualRow;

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
          const rawLbl = formatPitchLabel(key.pitch, props.displayMode);
          const isOctaveC = key.pitch.letter === 'C' && showCOctave;
          const lbl = isOctaveC
            ? props.displayMode === 'solfege'
              ? { primary: rawLbl.primary, secondary: key.pitch.name }
              : { primary: key.pitch.name, secondary: rawLbl.secondary }
            : rawLbl;
          const finger = props.fingerLabels?.[key.midi];
          const showText = props.hintLevel === 'beginner';
          const showGuidedCOctave = props.hintLevel === 'guided' && isOctaveC;
          const hasOrangeDot =
            props.dotMidis?.includes(key.midi) ||
            props.highlightMidis?.includes(key.midi) ||
            (key.isMiddleC && props.hintLevel === 'guided' && !finger);
          const compact = isDualRow || whiteKeys.length > 8;
          const dotY = isDualRow
            ? y + h - (isCompactH ? 23.5 : 27.5)
            : y + h - (isCompactH ? 34 : 43);
          const dotR = isDualRow
            ? isCompactH
              ? '2.4'
              : '2.8'
            : isCompactH
              ? compact
                ? '2.9'
                : '3.2'
              : compact
                ? '3.4'
                : '4';
          const fingerCy = isDualRow
            ? y + h * (isCompactH ? 0.72 : 0.7)
            : y + h * 0.72;
          const fingerR = isDualRow
            ? isCompactH
              ? 5.8
              : 6.6
            : isCompactH
              ? compact
                ? 7.2
                : 8.0
              : compact
                ? 8.8
                : 9.8;
          const primaryY =
            y +
            h -
            (lbl.secondary
              ? isDualRow
                ? isCompactH
                  ? 11.8
                  : 13.8
                : isCompactH
                  ? 16.5
                  : 21
              : isDualRow
                ? isCompactH
                  ? 8.2
                  : 9.5
                : isCompactH
                  ? 10
                  : 12.5);
          const secondaryY =
            y + h - (isDualRow ? (isCompactH ? 4.2 : 5.2) : isCompactH ? 5.5 : 7.5);
          const primaryFontSize = isDualRow
            ? isCompactH
              ? '8.6'
              : '9.6'
            : isCompactH
              ? compact
                ? '9.6'
                : '11.4'
              : compact
                ? '10.6'
                : '12.8';
          const secondaryFontSize = isDualRow
            ? isCompactH
              ? '6.8'
              : '7.4'
            : isCompactH
              ? compact
                ? '7.4'
                : '8.0'
              : compact
                ? '8.2'
                : '9';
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
                <circle cx={cx} cy={dotY} r={dotR} fill="#E85222" />
              )}
              {finger && (
                <g>
                  <circle cx={cx} cy={fingerCy} r={fingerR} fill="#181A17" />
                  <text
                    x={cx}
                    y={fingerCy + (isDualRow ? (isCompactH ? 2.6 : 3.0) : isCompactH ? 3.0 : 3.6)}
                    font-size={
                      isDualRow
                        ? isCompactH
                          ? '7.8'
                          : '8.5'
                        : isCompactH
                          ? compact
                            ? '8.6'
                            : '9.4'
                          : compact
                            ? '9.5'
                            : '10.5'
                    }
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
                    y={primaryY}
                    font-size={primaryFontSize}
                    font-weight="800"
                    fill="#181A17"
                    text-anchor="middle"
                  >
                    {lbl.primary}
                  </text>
                  {lbl.secondary && (
                    <text
                      x={cx}
                      y={secondaryY}
                      font-size={secondaryFontSize}
                      font-weight="600"
                      fill="#5A5E56"
                      text-anchor="middle"
                    >
                      {lbl.secondary}
                    </text>
                  )}
                </g>
              )}
              {showGuidedCOctave && (
                <text
                  x={cx}
                  y={y + h - (isDualRow ? (isCompactH ? 5.5 : 7) : isCompactH ? 7.5 : 10)}
                  font-size={isDualRow ? (isCompactH ? '7.4' : '8.0') : isCompactH ? '8.4' : '9.2'}
                  font-weight="700"
                  fill="#4D5448"
                  opacity={labelOpacity}
                  text-anchor="middle"
                >
                  {key.pitch.name}
                </text>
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
          const compact = isDualRow || whiteKeys.length > 8;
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
                <circle
                  cx={cx}
                  cy={y + h - (isDualRow ? (isCompactH ? 15 : 18) : isCompactH ? 18 : 22)}
                  r={isDualRow ? (isCompactH ? '2.2' : '2.6') : isCompactH ? '2.6' : '3'}
                  fill="#E85222"
                />
              )}
              {finger && (
                <text
                  x={cx}
                  y={y + h - (isDualRow ? (isCompactH ? 5.5 : 7) : isCompactH ? 7 : 9)}
                  font-size={isDualRow ? (isCompactH ? '8.0' : '8.8') : compact ? '9.0' : '10'}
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
                  y={y + h - (isDualRow ? (isCompactH ? 5.5 : 7) : isCompactH ? 7 : 9)}
                  font-size={
                    isDualRow
                      ? isCompactH
                        ? '6.6'
                        : '7.2'
                      : isCompactH
                        ? compact
                          ? '7.2'
                          : '7.8'
                        : compact
                          ? '7.8'
                          : '8.6'
                  }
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
