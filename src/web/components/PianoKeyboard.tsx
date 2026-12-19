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

export function PianoKeyboard(props: PianoKeyboardProps) {
  const geom = buildKeyboardLayout({
    startMidi: props.startMidi ?? 60,
    whiteKeyCount: props.whiteKeyCount ?? 8,
    mode: props.mode ?? 'single-octave',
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

  // Match viewBox aspect ratio to rendered mobile proportions so circles and text stay undistorted.
  const viewW = 320;
  const viewH = geom.rows === 2 ? 236 : 148;
  const sx = viewW / geom.width;
  const sy = viewH / geom.height;

  const keyFill = (key: KeyRect): string => {
    const isPressed = pressedMidis.includes(key.midi);
    if (props.wrongMidis?.includes(key.midi)) return key.isBlack ? '#B91C1C' : '#FCA5A5';
    if (props.correctMidis?.includes(key.midi)) return key.isBlack ? '#15803D' : '#86EFAC';
    if (props.highlightMidis?.includes(key.midi)) return key.isBlack ? '#1D4ED8' : '#BFDBFE';
    if (isPressed) return key.isBlack ? '#374151' : '#E2E8F0';
    return key.isBlack ? '#1F242D' : '#FFFFFF';
  };

  return (
    <div class="piano-wrap">
      {props.showBlackGroupGuides && geom.rows === 1 && (
        <div
          class="row-between"
          data-testid="black-group-guides"
          style={{ marginBottom: '6px', gap: '6px' }}
        >
          <span
            style={{
              flex: '0 0 40%',
              textAlign: 'center',
              fontSize: '11px',
              fontWeight: 700,
              color: '#B45309',
              background: '#FEF3C7',
              border: '1px solid #F59E0B',
              borderRadius: '999px',
              padding: '3px 6px',
            }}
          >
            2 黑键（左找 C）
          </span>
          <span
            style={{
              flex: '1',
              textAlign: 'center',
              fontSize: '11px',
              fontWeight: 700,
              color: '#1D4ED8',
              background: '#E8F0FE',
              border: '1px solid #93C5FD',
              borderRadius: '999px',
              padding: '3px 6px',
            }}
          >
            3 黑键（左找 F）
          </span>
        </div>
      )}
      {geom.rows === 2 && (
        <div class="row-between" style={{ fontSize: '11px', color: 'var(--ink-secondary)', marginBottom: '4px' }}>
          <span>上排：右手高音区（C4 到 C5）</span>
          <span>下排：左手低音区（C3 到 C4）</span>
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
        {whiteKeys.map((key) => {
          const x = key.x * sx;
          const y = key.y * sy;
          const w = key.width * sx;
          const h = key.height * sy;
          const cx = x + w / 2;
          const lbl = formatPitchLabel(key.pitch, props.displayMode);
          const finger = props.fingerLabels?.[key.midi];
          const showText = props.hintLevel === 'beginner';
          const showMiddleDot = key.isMiddleC && props.hintLevel !== 'bare';
          const compact = geom.rows === 2 || whiteKeys.length > 8;
          return (
            <g key={`w-${key.row}-${key.midi}`} data-midi={key.midi} data-key-label={key.pitch.name}>
              <rect
                x={x + 1}
                y={y + 0.5}
                width={w - 2}
                height={h - 1.5}
                rx="5"
                fill={keyFill(key)}
                stroke="#CBD5E1"
                stroke-width="1.2"
              />
              {showMiddleDot && (
                <circle
                  cx={cx}
                  cy={y + h - (compact ? 29 : 36)}
                  r={compact ? '3' : '3.5'}
                  fill="#D97706"
                />
              )}
              {finger && (
                <g>
                  <circle cx={cx} cy={y + h * 0.68} r={compact ? '8.5' : '10'} fill="#2563EB" />
                  <text
                    x={cx}
                    y={y + h * 0.68 + 3.8}
                    font-size={compact ? '9.5' : '10.5'}
                    font-weight="700"
                    fill="#FFFFFF"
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
                    fill="#1F242D"
                    text-anchor="middle"
                  >
                    {lbl.primary}
                  </text>
                  {lbl.secondary && (
                    <text
                      x={cx}
                      y={y + h - 6.5}
                      font-size={compact ? '8.5' : '9.5'}
                      font-weight="500"
                      fill="#64748B"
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
          const finger = props.fingerLabels?.[key.midi];
          const compact = geom.rows === 2 || whiteKeys.length > 8;
          return (
            <g key={`b-${key.row}-${key.midi}`} data-midi={key.midi} data-key-label={key.pitch.name}>
              <rect
                x={x}
                y={y + 0.5}
                width={w}
                height={h}
                rx="3.5"
                fill={keyFill(key)}
                stroke="#0F172A"
                stroke-width="1"
              />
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
                  font-size={compact ? '7.5' : '8.5'}
                  font-weight="600"
                  fill="#CBD5E1"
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
