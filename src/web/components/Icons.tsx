export interface IconProps {
  size?: number;
  className?: string;
}

const BASE_STROKE_PROPS = {
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': '1.8',
  'stroke-linecap': 'round' as const,
  'stroke-linejoin': 'round' as const,
};

/** Open book glyph for 原理 */
export function IconBook({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      class={className}
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
      {...BASE_STROKE_PROPS}
    >
      <path d="M2 3.2h4a2 2 0 0 1 2 2v8a1.6 1.6 0 0 0-1.6-1.6H2z" />
      <path d="M14 3.2h-4a2 2 0 0 0-2 2v8a1.6 1.6 0 0 1 1.6-1.6H14z" />
    </svg>
  );
}

/** Speaker with sound arcs for 声音 / 听示范 / 听提示音 */
export function IconVolumeOn({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      class={className}
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
      {...BASE_STROKE_PROPS}
    >
      <path d="M2 6h2.6L8.2 3v10L4.6 10H2z" />
      <path d="M10.8 5.6a3.4 3.4 0 0 1 0 4.8" />
      <path d="M12.9 3.8a5.8 5.8 0 0 1 0 8.4" />
    </svg>
  );
}

/** Speaker with slash for 已静音 */
export function IconVolumeOff({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      class={className}
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
      {...BASE_STROKE_PROPS}
    >
      <path d="M2 6h2.6L8.2 3v10L4.6 10H2z" />
      <path d="M2.2 2.2l11.6 11.6" />
    </svg>
  );
}

/** Crisp 6-tooth settings gear for 偏好 / 设置 */
export function IconGear({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      class={className}
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
      {...BASE_STROKE_PROPS}
    >
      <circle cx="8" cy="8" r="2.2" />
      <circle cx="8" cy="8" r="4.5" />
      <path d="M8 1.5v1.6" />
      <path d="M8 12.9v1.6" />
      <path d="M2.4 4.75l1.4.8" />
      <path d="M12.2 10.45l1.4.8" />
      <path d="M13.6 4.75l-1.4.8" />
      <path d="M3.8 10.45l-1.4.8" />
    </svg>
  );
}

/** Solid triangle play icon */
export function IconPlay({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      class={className}
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <polygon points="4,2.6 13.4,8 4,13.4" fill="currentColor" />
    </svg>
  );
}

/** Solid square stop icon */
export function IconStop({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      class={className}
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <rect x="3.5" y="3.5" width="9" height="9" rx="1.4" fill="currentColor" />
    </svg>
  );
}

/** Solid circle record icon */
export function IconRecord({ size = 14, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      class={className}
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <circle cx="8" cy="8" r="4.6" fill="currentColor" />
    </svg>
  );
}
