import { GLYPHS, commandsToSvgPath } from '../../core/engraving/glyphs';
import { StaffLayoutInput, layoutStaff } from '../../core/engraving/staffLayout';

export interface StaffViewProps extends StaffLayoutInput {
  className?: string;
  ariaLabel?: string;
  maxHeight?: number | string;
}

export function StaffView(props: StaffViewProps) {
  const scene = layoutStaff(props);
  const resolvedMaxHeight =
    props.maxHeight !== undefined
      ? typeof props.maxHeight === 'number'
        ? `${props.maxHeight}px`
        : props.maxHeight
      : props.mode === 'grand'
        ? '205px'
        : '185px';
  return (
    <svg
      class={props.className}
      viewBox={`0 0 ${scene.width} ${scene.height}`}
      width="100%"
      role="img"
      aria-label={props.ariaLabel ?? '五线谱'}
      style={{ display: 'block', maxHeight: resolvedMaxHeight }}
    >
      {scene.ops.map((op, idx) => {
        switch (op.kind) {
          case 'line':
            return (
              <line
                key={idx}
                x1={op.x1}
                y1={op.y1}
                x2={op.x2}
                y2={op.y2}
                stroke={op.stroke}
                stroke-width={op.strokeWidth}
                stroke-dasharray={op.dash?.join(' ')}
                stroke-linecap="round"
              />
            );
          case 'rect':
            return (
              <rect
                key={idx}
                x={op.x}
                y={op.y}
                width={op.width}
                height={op.height}
                rx={op.rx}
                fill={op.fill}
              />
            );
          case 'circle':
            return <circle key={idx} cx={op.cx} cy={op.cy} r={op.r} fill={op.fill} />;
          case 'ellipse':
            return (
              <ellipse
                key={idx}
                cx={op.cx}
                cy={op.cy}
                rx={op.rx}
                ry={op.ry}
                fill={op.fill}
                stroke={op.stroke}
                stroke-width={op.strokeWidth}
                transform={op.rotate ? `rotate(${op.rotate} ${op.cx} ${op.cy})` : undefined}
              />
            );
          case 'glyph':
            return (
              <path
                key={idx}
                d={commandsToSvgPath(GLYPHS[op.glyph], op.x, op.y, op.scale)}
                fill={op.fill}
              />
            );
          case 'arc':
            return (
              <path
                key={idx}
                d={`M${op.x1} ${op.y1} Q${op.cx} ${op.cy} ${op.x2} ${op.y2}`}
                fill="none"
                stroke={op.stroke}
                stroke-width={op.strokeWidth}
              />
            );
          case 'text':
            return (
              <text
                key={idx}
                x={op.x}
                y={op.y}
                fill={op.fill}
                font-size={op.fontSize}
                font-weight={op.fontWeight ?? 500}
                text-anchor={op.anchor ?? 'start'}
              >
                {op.text}
              </text>
            );
        }
      })}
    </svg>
  );
}
