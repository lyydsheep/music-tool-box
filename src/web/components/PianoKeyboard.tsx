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
  const topPad = props.showBlackGroupGuides ? 14 : 0;
  const viewH = geom.height + topPad;
  const aspectHeight = geom.rows === 2 ? '236px' : '156px';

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
      {geom.rows === 2 && (
        <div class="row-between" style={{ fontSize: '11px', color: 'var(--ink-secondary)', marginBottom: '4px' }}>
          <span>上排：右手高音区（C4 到 C5）</span>
          <span>下排：左手低音区（C3 到 C4）</span>
        </div>
      )}
      <svg
        ref={svgRef}
        class="piano-svg"
        viewBox={`0 0 ${geom.width} ${viewH}`}
        preserveAspectRatio="none"
        style={{ height: aspectHeight }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        role="group"
        aria-label="虚拟钢琴键盘"
      >
        {props.showBlackGroupGuides && geom.rows === 1 && (
          <g>
            <rect x="6.5" y="1" width="24" height="10" rx="4" fill="#FEF3C7" stroke="#F59E0B" stroke-width="0.4" />
            <text x="18.5" y="8" font-size="5.2" font-weight="700" fill="#B45309" text-anchor="middle">
              2 黑键（左找 C）
            </text>
            <rect x="44" y="1" width="37" height="10" rx="4" fill="#E8F0FE" stroke="#2563EB" stroke-width="0.4" />
            <text x="62.5" y="8" font-size="5.2" font-weight="700" fill="#1D4ED8" text-anchor="middle">
              3 黑键（左找 F）
            </text>
          </g>
        )}

        {whiteKeys.map((key) => {
          const y = key.y + topPad;
          const lbl = formatPitchLabel(key.pitch, props.displayMode);
          const finger = props.fingerLabels?.[key.midi];
          const showText = props.hintLevel === 'beginner';
          const showMiddleDot = key.isMiddleC && props.hintLevel !== 'bare';
          return (
            <g key={`w-${key.row}-${key.midi}`} data-midi={key.midi} data-key-label={key.pitch.name}>
              <rect
                x={key.x + 0.35}
                y={y}
                width={key.width - 0.7}
                height={key.height - 0.5}
                rx="2.2"
                fill={keyFill(key)}
                stroke="#CBD5E1"
                stroke-width="0.55"
              />
              {showMiddleDot && (
                <circle cx={key.x + key.width / 2} cy={y + key.height - 23} r="1.8" fill="#D97706" />
              )}
              {finger && (
                <g>
                  <circle cx={key.x + key.width / 2} cy={y + key.height * 0.68} r="4.2" fill="#2563EB" />
                  <text
                    x={key.x + key.width / 2}
                    y={y + key.height * 0.68 + 1.8}
                    font-size="5"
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
                    x={key.x + key.width / 2}
                    y={y + key.height - (lbl.secondary ? 11 : 7)}
                    font-size={geom.rows === 2 ? '4.8' : '5.6'}
                    font-weight="700"
                    fill="#1F242D"
                    text-anchor="middle"
                  >
                    {lbl.primary}
                  </text>
                  {lbl.secondary && (
                    <text
                      x={key.x + key.width / 2}
                      y={y + key.height - 4.2}
                      font-size={geom.rows === 2 ? '3.7' : '4.2'}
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
          const y = key.y + topPad;
          const finger = props.fingerLabels?.[key.midi];
          return (
            <g key={`b-${key.row}-${key.midi}`} data-midi={key.midi} data-key-label={key.pitch.name}>
              <rect
                x={key.x}
                y={y}
                width={key.width}
                height={key.height}
                rx="1.6"
                fill={keyFill(key)}
                stroke="#0F172A"
                stroke-width="0.4"
              />
              {finger && (
                <text
                  x={key.x + key.width / 2}
                  y={y + key.height - 5}
                  font-size="4.4"
                  font-weight="700"
                  fill="#FDE047"
                  text-anchor="middle"
                >
                  {finger}
                </text>
              )}
              {props.hintLevel === 'beginner' && !finger && (
                <text
                  x={key.x + key.width / 2}
                  y={y + key.height - 5}
                  font-size={geom.rows === 2 ? '3.2' : '3.6'}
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
