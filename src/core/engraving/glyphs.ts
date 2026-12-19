export type PathCmd =
  | readonly ['M', number, number]
  | readonly ['L', number, number]
  | readonly ['C', number, number, number, number, number, number]
  | readonly ['Q', number, number, number, number]
  | readonly ['Z'];

export type GlyphId =
  | 'trebleClef'
  | 'bassClef'
  | 'brace'
  | 'sharp'
  | 'flat'
  | 'natural'
  | 'flagUp'
  | 'flagDown'
  | 'restQuarter'
  | 'restEighth';

/**
 * Pre-parsed numeric path tuples normalized to 1 staff-space = 10 units.
 * Works identically for Web SVG path serialization and WeChat Canvas 2D moveTo/bezierCurveTo.
 */
export const GLYPHS: Record<GlyphId, readonly PathCmd[]> = {
  trebleClef: [
    ['M', 2, 17],
    ['C', 8, 17, 11, 12, 10, 7],
    ['C', 9, 2, 3, 0, -1, 3],
    ['C', -5, 6, -4, 12, 1, 13],
    ['C', 5, 14, 7, 11, 6, 8],
    ['C', 5, 6, 2, 6, 1, 8],
    ['C', 0, 10, 2, 12, 3, 12],
    ['C', -1, 11, -1, 6, 3, 4],
    ['C', 6, 3, 8, 7, 7, 11],
    ['C', 6, 15, 0, 16, -4, 12],
    ['C', -8, 8, -7, 0, -1, -7],
    ['C', 5, -14, 7, -21, 5, -27],
    ['C', 3, -31, 0, -30, -1, -25],
    ['C', -2, -19, 1, -7, 3, 9],
    ['C', 4, 17, 3, 24, 0, 26],
    ['C', -3, 28, -7, 26, -7, 23],
    ['C', -7, 20, -4, 19, -3, 21],
    ['C', -2, 23, -4, 24, -4, 24],
    ['C', -2, 26, 1, 25, 2, 22],
    ['C', 3, 18, 2, 11, 1, 3],
    ['C', -1, -11, -3, -20, -2, -26],
    ['C', -1, -33, 5, -34, 7, -27],
    ['C', 10, -19, 6, -11, 0, -4],
    ['C', -6, 3, -6, 10, -2, 14],
    ['C', 0, 16, 1, 17, 2, 17],
    ['Z'],
  ],
  bassClef: [
    ['M', -7, -6],
    ['C', -7, -11, -3, -15, 2, -15],
    ['C', 8, -15, 12, -10, 12, -4],
    ['C', 12, 4, 5, 11, -6, 16],
    ['L', -7, 14],
    ['C', 2, 9, 7, 3, 7, -4],
    ['C', 7, -9, 4, -12, 1, -12],
    ['C', -2, -12, -4, -10, -4, -7],
    ['C', -2, -8, 0, -7, 0, -5],
    ['C', 0, -3, -2, -1, -4, -1],
    ['C', -6, -1, -7, -3, -7, -6],
    ['Z'],
  ],
  brace: [
    ['M', 4, -50],
    ['C', -2, -46, -4, -36, -2, -22],
    ['C', 0, -10, -1, -3, -6, 0],
    ['C', -1, 3, 0, 10, -2, 22],
    ['C', -4, 36, -2, 46, 4, 50],
    ['C', 0, 44, 0, 34, 2, 20],
    ['C', 4, 9, 2, 3, -2, 0],
    ['C', 2, -3, 4, -9, 2, -20],
    ['C', 0, -34, 0, -44, 4, -50],
    ['Z'],
  ],
  sharp: [
    ['M', -3.2, -11],
    ['L', -1.8, -11],
    ['L', -1.8, 11],
    ['L', -3.2, 11],
    ['Z'],
    ['M', 1.8, -12],
    ['L', 3.2, -12],
    ['L', 3.2, 10],
    ['L', 1.8, 10],
    ['Z'],
    ['M', -5.5, -2.5],
    ['L', 5.5, -5.2],
    ['L', 5.5, -2.8],
    ['L', -5.5, -0.1],
    ['Z'],
    ['M', -5.5, 4.5],
    ['L', 5.5, 1.8],
    ['L', 5.5, 4.2],
    ['L', -5.5, 6.9],
    ['Z'],
  ],
  flat: [
    ['M', -3.5, -15],
    ['L', -2, -15],
    ['L', -2, -1],
    ['C', 0.5, -3.5, 4.8, -3, 4.8, 0.5],
    ['C', 4.8, 4.2, 0.8, 7.2, -3.5, 9.2],
    ['Z'],
    ['M', -2, 0.5],
    ['L', -2, 6.5],
    ['C', 0.6, 5, 2.6, 3, 2.6, 0.8],
    ['C', 2.6, -0.9, 0.4, -1.2, -2, 0.5],
    ['Z'],
  ],
  natural: [
    ['M', -3.2, -13],
    ['L', -1.8, -13],
    ['L', -1.8, 4.5],
    ['L', -3.2, 4.5],
    ['Z'],
    ['M', 1.8, -4.5],
    ['L', 3.2, -4.5],
    ['L', 3.2, 13],
    ['L', 1.8, 13],
    ['Z'],
    ['M', -3.2, -4.2],
    ['L', 3.2, -6],
    ['L', 3.2, -3.6],
    ['L', -3.2, -1.8],
    ['Z'],
    ['M', -3.2, 3.6],
    ['L', 3.2, 1.8],
    ['L', 3.2, 4.2],
    ['L', -3.2, 6],
    ['Z'],
  ],
  flagUp: [
    ['M', 0, 0],
    ['C', 1, 7, 9, 10, 9, 18],
    ['C', 9, 22, 7, 25, 5, 27],
    ['C', 6.5, 23, 7, 19.5, 5.5, 16],
    ['C', 4, 12.5, 1, 10, 0, 8],
    ['Z'],
  ],
  flagDown: [
    ['M', 0, 0],
    ['C', 1, -7, 9, -10, 9, -18],
    ['C', 9, -22, 7, -25, 5, -27],
    ['C', 6.5, -23, 7, -19.5, 5.5, -16],
    ['C', 4, -12.5, 1, -10, 0, -8],
    ['Z'],
  ],
  restQuarter: [
    ['M', -2, -12],
    ['L', 4, -4],
    ['C', 0, -1, -3, 2, 2, 6],
    ['C', -1, 5, -5, 7, -3, 12],
    ['C', -6, 9, -5, 4, -1, 3],
    ['L', -4, -1],
    ['C', 0, -4, 1, -7, -2, -12],
    ['Z'],
  ],
  restEighth: [
    ['M', -3, -6],
    ['C', -1, -8, 2, -6, 1, -3],
    ['C', 3, -3, 5, -5, 6, -7],
    ['L', 0, 11],
    ['L', -2, 11],
    ['L', 3.2, -3.5],
    ['C', 1, -1, -3, -1, -4, -3.5],
    ['C', -4.5, -4.8, -4, -5.5, -3, -6],
    ['Z'],
  ],
};

export function commandsToSvgPath(
  cmds: readonly PathCmd[],
  x: number,
  y: number,
  scale = 1,
): string {
  const f = (n: number) => Math.round(n * 100) / 100;
  return cmds
    .map((cmd) => {
      switch (cmd[0]) {
        case 'M':
          return `M${f(x + cmd[1] * scale)} ${f(y + cmd[2] * scale)}`;
        case 'L':
          return `L${f(x + cmd[1] * scale)} ${f(y + cmd[2] * scale)}`;
        case 'Q':
          return `Q${f(x + cmd[1] * scale)} ${f(y + cmd[2] * scale)} ${f(x + cmd[3] * scale)} ${f(y + cmd[4] * scale)}`;
        case 'C':
          return `C${f(x + cmd[1] * scale)} ${f(y + cmd[2] * scale)} ${f(x + cmd[3] * scale)} ${f(y + cmd[4] * scale)} ${f(x + cmd[5] * scale)} ${f(y + cmd[6] * scale)}`;
        case 'Z':
          return 'Z';
      }
    })
    .join(' ');
}

export interface CanvasPathTarget {
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  closePath(): void;
  fill(): void;
}

export function drawGlyphOnCanvas(
  ctx: CanvasPathTarget,
  glyph: GlyphId,
  x: number,
  y: number,
  scale = 1,
): void {
  const cmds = GLYPHS[glyph];
  ctx.beginPath();
  for (const cmd of cmds) {
    switch (cmd[0]) {
      case 'M':
        ctx.moveTo(x + cmd[1] * scale, y + cmd[2] * scale);
        break;
      case 'L':
        ctx.lineTo(x + cmd[1] * scale, y + cmd[2] * scale);
        break;
      case 'Q':
        ctx.quadraticCurveTo(
          x + cmd[1] * scale,
          y + cmd[2] * scale,
          x + cmd[3] * scale,
          y + cmd[4] * scale,
        );
        break;
      case 'C':
        ctx.bezierCurveTo(
          x + cmd[1] * scale,
          y + cmd[2] * scale,
          x + cmd[3] * scale,
          y + cmd[4] * scale,
          x + cmd[5] * scale,
          y + cmd[6] * scale,
        );
        break;
      case 'Z':
        ctx.closePath();
        break;
    }
  }
  ctx.fill();
}
