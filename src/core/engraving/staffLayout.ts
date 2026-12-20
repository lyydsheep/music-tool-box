import { Accidental, Clef, Letter, Pitch, makePitch, staffOffsetFromMiddleLine } from '../music/pitch';
import { KEY_SIGNATURES, KeySignatureId, accidentalInKey } from '../music/keys';
import { CanvasPathTarget, GlyphId, drawGlyphOnCanvas } from './glyphs';

export type StaffMode = 'treble' | 'bass' | 'grand' | 'rhythm';
export type NoteDuration =
  | 'whole'
  | 'half'
  | 'quarter'
  | 'eighth'
  | 'dotted-half'
  | 'dotted-quarter';
export type NoteHighlight = 'default' | 'active' | 'correct' | 'wrong' | 'muted';

export interface StaffNoteInput {
  pitches: Pitch[];
  clef?: Clef;
  duration?: NoteDuration;
  isRest?: boolean;
  isPlaceholder?: boolean;
  forceAccidental?: 'sharp' | 'flat' | 'natural' | 'none';
  highlight?: NoteHighlight;
  beamGroup?: number;
  label?: string;
  beatOffset?: number;
}

export interface StaffLayoutInput {
  mode: StaffMode;
  notes: StaffNoteInput[];
  keySignature?: KeySignatureId;
  timeSignature?: [number, number];
  showAnchorGuides?: boolean;
  arcBetween?: { fromIndex: number; toIndex: number; label?: string };
  width?: number;
  height?: number;
  totalBeats?: number;
  playheadProgress?: number;
  theme?: 'lcd' | 'paper';
}

export type DrawOp =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; stroke: string; strokeWidth: number; dash?: readonly number[] }
  | { kind: 'rect'; x: number; y: number; width: number; height: number; fill: string; rx?: number }
  | { kind: 'circle'; cx: number; cy: number; r: number; fill: string }
  | { kind: 'ellipse'; cx: number; cy: number; rx: number; ry: number; rotate?: number; fill: string; stroke?: string; strokeWidth?: number }
  | { kind: 'glyph'; glyph: GlyphId; x: number; y: number; scale: number; fill: string }
  | { kind: 'arc'; x1: number; y1: number; cx: number; cy: number; x2: number; y2: number; stroke: string; strokeWidth: number }
  | { kind: 'text'; x: number; y: number; text: string; fill: string; fontSize: number; fontWeight?: number; anchor?: 'start' | 'middle' | 'end' };

export interface StaffScene {
  width: number;
  height: number;
  ops: DrawOp[];
  noteXs: number[];
  beatSpan?: { startX: number; width: number };
}

const SPACE = 12;
const HALF_SPACE = SPACE / 2;
const INK = '#181A17';
const STAFF_LINE = '#525A4D';
const ANCHOR_GUIDE = '#181A17';
const LCD_BG = '#CAD2C0';

const HIGHLIGHT_COLOR: Record<NoteHighlight, string> = {
  default: INK,
  active: '#181A17',
  correct: '#181A17',
  wrong: '#525A4D',
  muted: '#66705F',
};
const MUTED_NOTE_FILL = '#66705F';

const TREBLE_SHARP_OFFSETS: Record<Letter, number> = { F: 4, C: 1, G: 5, D: 2, A: -1, E: 3, B: 0 };
const TREBLE_FLAT_OFFSETS: Record<Letter, number> = { B: 0, E: 3, A: -1, D: 2, G: -2, C: 1, F: -3 };
const BASS_SHARP_OFFSETS: Record<Letter, number> = { F: 2, C: -1, G: 3, D: 0, A: -3, E: 1, B: -2 };
const BASS_FLAT_OFFSETS: Record<Letter, number> = { B: -2, E: 1, A: -3, D: 0, G: -4, C: -1, F: -5 };

function drawFiveLines(ops: DrawOp[], x1: number, x2: number, midY: number): void {
  for (let i = -2; i <= 2; i++) {
    const y = midY + i * SPACE;
    ops.push({ kind: 'line', x1, y1: y, x2, y2: y, stroke: STAFF_LINE, strokeWidth: 1.1 });
  }
}

function drawClef(ops: DrawOp[], clef: Clef, x: number, midY: number): void {
  const scale = SPACE / 10;
  if (clef === 'treble') {
    ops.push({ kind: 'glyph', glyph: 'trebleClef', x, y: midY, scale: scale * 1.1, fill: INK });
  } else {
    ops.push({ kind: 'glyph', glyph: 'bassClef', x, y: midY - SPACE * 0.2, scale: scale * 0.95, fill: INK });
    ops.push({ kind: 'circle', cx: x + SPACE * 1.45, cy: midY - SPACE * 1.5, r: 2.1, fill: INK });
    ops.push({ kind: 'circle', cx: x + SPACE * 1.45, cy: midY - SPACE * 0.5, r: 2.1, fill: INK });
  }
}

function drawKeySignature(
  ops: DrawOp[],
  clef: Clef,
  keyId: KeySignatureId,
  startX: number,
  midY: number,
): number {
  const info = KEY_SIGNATURES[keyId];
  if (info.accidentals.length === 0) return startX;
  const scale = (SPACE / 10) * 0.85;
  let x = startX;
  for (const item of info.accidentals) {
    const table =
      clef === 'treble'
        ? item.accidental === 1
          ? TREBLE_SHARP_OFFSETS
          : TREBLE_FLAT_OFFSETS
        : item.accidental === 1
          ? BASS_SHARP_OFFSETS
          : BASS_FLAT_OFFSETS;
    const offset = table[item.letter];
    const y = midY - offset * HALF_SPACE;
    ops.push({
      kind: 'glyph',
      glyph: item.accidental === 1 ? 'sharp' : 'flat',
      x,
      y,
      scale,
      fill: INK,
    });
    x += 11;
  }
  return x + 6;
}

function drawTimeSignature(ops: DrawOp[], timeSig: [number, number], x: number, midY: number): number {
  ops.push({
    kind: 'text',
    x,
    y: midY - SPACE * 0.35,
    text: String(timeSig[0]),
    fill: INK,
    fontSize: 18,
    fontWeight: 700,
    anchor: 'middle',
  });
  ops.push({
    kind: 'text',
    x,
    y: midY + SPACE * 1.55,
    text: String(timeSig[1]),
    fill: INK,
    fontSize: 18,
    fontWeight: 700,
    anchor: 'middle',
  });
  return x + 20;
}

function drawAnchorBadge(ops: DrawOp[], x: number, y: number, label: string): void {
  ops.push({ kind: 'rect', x: x - 20, y: y - 7, width: 20, height: 13, fill: INK, rx: 2 });
  ops.push({ kind: 'text', x: x - 10, y: y + 3, text: label, fill: LCD_BG, fontSize: 9, fontWeight: 700, anchor: 'middle' });
}

function drawAnchorGuides(
  ops: DrawOp[],
  mode: StaffMode,
  x1: number,
  x2: number,
  trebleMidY: number,
  bassMidY: number,
): { c4Y?: number } {
  let c4Y: number | undefined;
  if (mode === 'treble' || mode === 'grand') {
    const g4Y = trebleMidY - staffOffsetFromMiddleLine(makePitch('G', 4), 'treble') * HALF_SPACE;
    ops.push({ kind: 'line', x1, y1: g4Y, x2: x2 - 22, y2: g4Y, stroke: ANCHOR_GUIDE, strokeWidth: 1.1, dash: [3, 3] });
    drawAnchorBadge(ops, x2 - 2, g4Y, 'G4');
    c4Y = trebleMidY - staffOffsetFromMiddleLine(makePitch('C', 4), 'treble') * HALF_SPACE;
    ops.push({ kind: 'line', x1, y1: c4Y, x2: x2 - 22, y2: c4Y, stroke: STAFF_LINE, strokeWidth: 0.9, dash: [2, 4] });
    drawAnchorBadge(ops, x2 - 2, c4Y, 'C4');
  }
  if (mode === 'bass' || mode === 'grand') {
    const f3Y = bassMidY - staffOffsetFromMiddleLine(makePitch('F', 3), 'bass') * HALF_SPACE;
    ops.push({ kind: 'line', x1, y1: f3Y, x2: x2 - 22, y2: f3Y, stroke: ANCHOR_GUIDE, strokeWidth: 1.1, dash: [3, 3] });
    drawAnchorBadge(ops, x2 - 2, f3Y, 'F3');
  }
  return { c4Y };
}

function resolveDisplayedAccidental(
  pitch: Pitch,
  keySig: KeySignatureId | undefined,
  force?: StaffNoteInput['forceAccidental'],
): 'sharp' | 'flat' | 'natural' | null {
  if (force === 'none') return null;
  if (force) return force;
  const keyAcc: Accidental = keySig ? accidentalInKey(pitch.letter, keySig) : 0;
  if (pitch.accidental === keyAcc) return null;
  if (pitch.accidental === 1) return 'sharp';
  if (pitch.accidental === -1) return 'flat';
  return 'natural';
}

function drawActiveBrackets(ops: DrawOp[], x: number, by1: number, by2: number): void {
  const bx1 = x - 16;
  const bx2 = x + 16;
  const arm = 6;
  ops.push({ kind: 'line', x1: bx1, y1: by1, x2: bx1 + arm, y2: by1, stroke: INK, strokeWidth: 1.6 });
  ops.push({ kind: 'line', x1: bx1, y1: by1, x2: bx1, y2: by1 + arm, stroke: INK, strokeWidth: 1.6 });
  ops.push({ kind: 'line', x1: bx2 - arm, y1: by1, x2: bx2, y2: by1, stroke: INK, strokeWidth: 1.6 });
  ops.push({ kind: 'line', x1: bx2, y1: by1, x2: bx2, y2: by1 + arm, stroke: INK, strokeWidth: 1.6 });
  ops.push({ kind: 'line', x1: bx1, y1: by2, x2: bx1 + arm, y2: by2, stroke: INK, strokeWidth: 1.6 });
  ops.push({ kind: 'line', x1: bx1, y1: by2 - arm, x2: bx1, y2: by2, stroke: INK, strokeWidth: 1.6 });
  ops.push({ kind: 'line', x1: bx2 - arm, y1: by2, x2: bx2, y2: by2, stroke: INK, strokeWidth: 1.6 });
  ops.push({ kind: 'line', x1: bx2, y1: by2 - arm, x2: bx2, y2: by2, stroke: INK, strokeWidth: 1.6 });
}

export function layoutStaff(input: StaffLayoutInput): StaffScene {
  const width = input.width ?? 340;
  const isGrand = input.mode === 'grand';
  const isRhythm = input.mode === 'rhythm';
  const hasAnyLabels = input.notes.some((n) => Boolean(n.label));
  const defaultSingleHeight = hasAnyLabels ? 168 : 154;
  const height = isGrand
    ? (input.height ?? 200)
    : isRhythm
      ? (input.height ?? 96)
      : (input.height ?? defaultSingleHeight);
  const ops: DrawOp[] = [];

  const leftPad = isGrand ? 22 : 14;
  const rightPad = width - 14;
  const trebleMidY = isGrand
    ? Math.round((height * 58) / 200)
    : isRhythm
      ? Math.round(height * 0.52)
      : input.height !== undefined
        ? Math.round(66 + (height - defaultSingleHeight) * 0.45)
        : 66;
  const bassMidY = isGrand ? Math.round((height * 138) / 200) : trebleMidY;
  const braceScale = isGrand
    ? Number((1.24 * ((bassMidY - trebleMidY + 4 * SPACE) / 128)).toFixed(3))
    : 1.24;

  if (isRhythm) {
    ops.push({ kind: 'line', x1: leftPad, y1: trebleMidY, x2: rightPad, y2: trebleMidY, stroke: STAFF_LINE, strokeWidth: 1.4 });
    ops.push({ kind: 'line', x1: leftPad, y1: trebleMidY - 12, x2: leftPad, y2: trebleMidY + 12, stroke: INK, strokeWidth: 1.6 });
    ops.push({ kind: 'line', x1: rightPad, y1: trebleMidY - 12, x2: rightPad, y2: trebleMidY + 12, stroke: INK, strokeWidth: 2 });
  } else if (isGrand) {
    drawFiveLines(ops, leftPad, rightPad, trebleMidY);
    drawFiveLines(ops, leftPad, rightPad, bassMidY);
    ops.push({
      kind: 'line',
      x1: leftPad,
      y1: trebleMidY - 2 * SPACE,
      x2: leftPad,
      y2: bassMidY + 2 * SPACE,
      stroke: INK,
      strokeWidth: 1.6,
    });
    ops.push({
      kind: 'line',
      x1: rightPad,
      y1: trebleMidY - 2 * SPACE,
      x2: rightPad,
      y2: bassMidY + 2 * SPACE,
      stroke: INK,
      strokeWidth: 1.6,
    });
    ops.push({
      kind: 'glyph',
      glyph: 'brace',
      x: leftPad - 8,
      y: (trebleMidY + bassMidY) / 2,
      scale: braceScale,
      fill: INK,
    });
    drawClef(ops, 'treble', leftPad + 18, trebleMidY);
    drawClef(ops, 'bass', leftPad + 18, bassMidY);
  } else {
    drawFiveLines(ops, leftPad, rightPad, trebleMidY);
    ops.push({
      kind: 'line',
      x1: leftPad,
      y1: trebleMidY - 2 * SPACE,
      x2: leftPad,
      y2: trebleMidY + 2 * SPACE,
      stroke: INK,
      strokeWidth: 1.4,
    });
    ops.push({
      kind: 'line',
      x1: rightPad,
      y1: trebleMidY - 2 * SPACE,
      x2: rightPad,
      y2: trebleMidY + 2 * SPACE,
      stroke: INK,
      strokeWidth: 1.4,
    });
    drawClef(ops, input.mode === 'bass' ? 'bass' : 'treble', leftPad + 18, trebleMidY);
  }

  let contentStartX = isRhythm ? leftPad + 16 : leftPad + 44;
  if (!isRhythm && input.keySignature && input.keySignature !== 'C') {
    if (isGrand) {
      const endT = drawKeySignature(ops, 'treble', input.keySignature, contentStartX, trebleMidY);
      const endB = drawKeySignature(ops, 'bass', input.keySignature, contentStartX, bassMidY);
      contentStartX = Math.max(endT, endB);
    } else {
      contentStartX = drawKeySignature(
        ops,
        input.mode === 'bass' ? 'bass' : 'treble',
        input.keySignature,
        contentStartX,
        trebleMidY,
      );
    }
  }

  if (input.timeSignature) {
    if (isRhythm) {
      ops.push({
        kind: 'text',
        x: contentStartX + 4,
        y: trebleMidY - 6,
        text: String(input.timeSignature[0]),
        fill: INK,
        fontSize: 15,
        fontWeight: 700,
        anchor: 'middle',
      });
      ops.push({
        kind: 'text',
        x: contentStartX + 4,
        y: trebleMidY + 14,
        text: String(input.timeSignature[1]),
        fill: INK,
        fontSize: 15,
        fontWeight: 700,
        anchor: 'middle',
      });
      contentStartX += 24;
    } else if (isGrand) {
      const endX = drawTimeSignature(ops, input.timeSignature, contentStartX + 6, trebleMidY);
      drawTimeSignature(ops, input.timeSignature, contentStartX + 6, bassMidY);
      contentStartX = endX;
    } else {
      contentStartX = drawTimeSignature(ops, input.timeSignature, contentStartX + 6, trebleMidY);
    }
  }

  let c4GuideY: number | undefined;
  if (input.showAnchorGuides && !isRhythm) {
    c4GuideY = drawAnchorGuides(ops, input.mode, contentStartX - 6, rightPad, trebleMidY, bassMidY).c4Y;
  }

  const count = input.notes.length;
  const anchorReserve = input.showAnchorGuides && !isRhythm ? 28 : 0;
  const usableWidth = Math.max(40, rightPad - 18 - anchorReserve - contentStartX);
  const useBeatLayout =
    input.totalBeats !== undefined &&
    input.totalBeats > 0 &&
    input.notes.some((n) => n.beatOffset !== undefined);
  const spanStart = contentStartX + 16;
  const spanWidth = Math.max(32, usableWidth - 20);
  const noteXs: number[] = [];

  for (let i = 0; i < count; i++) {
    const item = input.notes[i]!;
    if (useBeatLayout && item.beatOffset !== undefined && input.totalBeats) {
      noteXs.push(spanStart + (item.beatOffset / input.totalBeats) * spanWidth);
    } else if (count === 1) {
      noteXs.push(contentStartX + usableWidth * 0.45);
    } else {
      noteXs.push(contentStartX + 16 + ((usableWidth - 32) * i) / (count - 1));
    }
  }

  const beamEntries: Map<number, Array<{ x: number; stemTipY: number; stemUp: boolean; color: string }>> = new Map();
  const noteAnchors: Array<{ x: number; y: number }> = [];

  for (let i = 0; i < count; i++) {
    const item = input.notes[i]!;
    const x = noteXs[i]!;
    const duration = item.duration ?? 'quarter';
    const color = HIGHLIGHT_COLOR[item.highlight ?? 'default'];
    const clef: Clef = item.clef ?? (input.mode === 'bass' ? 'bass' : 'treble');
    const midY = isGrand ? (clef === 'treble' ? trebleMidY : bassMidY) : trebleMidY;

    if (item.isPlaceholder) {
      let activeBracketBottomY = 0;
      if (item.highlight === 'active') {
        const by1 = Math.max(6, midY - (isRhythm ? 22 : 26));
        const by2 = Math.min(height - 20, midY + (isRhythm ? 22 : 26));
        activeBracketBottomY = by2;
        drawActiveBrackets(ops, x, by1, by2);
      }
      const half = 9;
      const px1 = x - half;
      const px2 = x + half;
      const py1 = midY - half;
      const py2 = midY + half;
      const boxStrokeW = item.highlight === 'active' ? 1.5 : 1.2;
      ops.push({
        kind: 'rect',
        x: px1 + 0.5,
        y: py1 + 0.5,
        width: half * 2 - 1,
        height: half * 2 - 1,
        fill: LCD_BG,
        rx: 1.5,
      });
      ops.push({ kind: 'line', x1: px1, y1: py1, x2: px2, y2: py1, stroke: color, strokeWidth: boxStrokeW, dash: [3, 2] });
      ops.push({ kind: 'line', x1: px2, y1: py1, x2: px2, y2: py2, stroke: color, strokeWidth: boxStrokeW, dash: [3, 2] });
      ops.push({ kind: 'line', x1: px2, y1: py2, x2: px1, y2: py2, stroke: color, strokeWidth: boxStrokeW, dash: [3, 2] });
      ops.push({ kind: 'line', x1: px1, y1: py2, x2: px1, y2: py1, stroke: color, strokeWidth: boxStrokeW, dash: [3, 2] });
      if (item.highlight === 'active') {
        ops.push({
          kind: 'text',
          x,
          y: midY + 4.5,
          text: '?',
          fill: INK,
          fontSize: 12,
          fontWeight: 800,
          anchor: 'middle',
        });
      } else {
        ops.push({
          kind: 'circle',
          cx: x,
          cy: midY,
          r: 2,
          fill: color,
        });
      }
      noteAnchors.push({ x, y: midY });
      if (item.label) {
        const bracketClearY = activeBracketBottomY > 0 ? activeBracketBottomY + 13 : 0;
        const labelY = Math.min(height - 6, Math.max(midY + (isRhythm ? 28 : 44), bracketClearY));
        ops.push({
          kind: 'text',
          x,
          y: labelY,
          text: item.label,
          fill: color,
          fontSize: 11,
          fontWeight: 600,
          anchor: 'middle',
        });
      }
      continue;
    }

    if (item.isRest) {
      let activeBracketBottomY = 0;
      if (item.highlight === 'active') {
        const by1 = Math.max(6, midY - (isRhythm ? 22 : 26));
        const by2 = Math.min(height - 20, midY + (isRhythm ? 22 : 26));
        activeBracketBottomY = by2;
        drawActiveBrackets(ops, x, by1, by2);
      }
      if (duration === 'whole') {
        ops.push({ kind: 'rect', x: x - 6, y: midY - (isRhythm ? 0 : SPACE), width: 12, height: 5, fill: color });
      } else if (duration === 'half' || duration === 'dotted-half') {
        ops.push({ kind: 'rect', x: x - 6, y: midY - 5, width: 12, height: 5, fill: color });
      } else if (duration === 'eighth') {
        ops.push({ kind: 'glyph', glyph: 'restEighth', x, y: midY, scale: 1.05, fill: color });
      } else {
        ops.push({ kind: 'glyph', glyph: 'restQuarter', x, y: midY, scale: 1.05, fill: color });
      }
      noteAnchors.push({ x, y: midY });
      if (item.label) {
        const bracketClearY = activeBracketBottomY > 0 ? activeBracketBottomY + 13 : 0;
        const labelY = Math.min(height - 6, Math.max(midY + (isRhythm ? 28 : 44), bracketClearY));
        ops.push({
          kind: 'text',
          x,
          y: labelY,
          text: item.label,
          fill: color,
          fontSize: 11,
          fontWeight: 600,
          anchor: 'middle',
        });
      }
      continue;
    }

    const sortedPitches = isRhythm
      ? [makePitch('B', 4)]
      : [...item.pitches].sort((a, b) => a.diatonicStep - b.diatonicStep);

    const offsets = sortedPitches.map((p) => (isRhythm ? 0 : staffOffsetFromMiddleLine(p, clef)));
    const avgOffset = offsets.reduce((a, b) => a + b, 0) / Math.max(1, offsets.length);
    const stemUp = isRhythm ? true : avgOffset < 0;

    const ys = offsets.map((o) => midY - o * HALF_SPACE);
    noteAnchors.push({ x, y: ys[0] ?? midY });

    let activeBracketBottomY = 0;
    if (item.highlight === 'active') {
      const minNoteY = ys.length > 0 ? Math.min(...ys) : midY;
      const maxNoteY = ys.length > 0 ? Math.max(...ys) : midY;
      const by1 = isRhythm
        ? Math.max(6, midY - 22)
        : Math.max(6, Math.min(midY - 26, minNoteY - 16));
      const by2 = isRhythm
        ? Math.min(height - 20, midY + 22)
        : Math.min(height - 20, Math.max(midY + 26, maxNoteY + 14));
      activeBracketBottomY = by2;
      drawActiveBrackets(ops, x, by1, by2);
    }

    const isHollow = duration === 'whole' || duration === 'half' || duration === 'dotted-half';
    const isDotted = duration === 'dotted-half' || duration === 'dotted-quarter';

    let accOffsetX = 0;
    for (let j = 0; j < sortedPitches.length; j++) {
      const pitch = sortedPitches[j]!;
      const offset = offsets[j]!;
      const y = ys[j]!;
      const prevOffset = j > 0 ? offsets[j - 1]! : -99;
      const headShiftX = j > 0 && offset - prevOffset === 1 ? (stemUp ? 12 : -12) : 0;
      const headX = x + headShiftX;

      if (!isRhythm) {
        if (offset >= 6) {
          for (let l = 6; l <= offset; l += 2) {
            const ly = midY - l * HALF_SPACE;
            ops.push({ kind: 'line', x1: headX - 12, y1: ly, x2: headX + 12, y2: ly, stroke: STAFF_LINE, strokeWidth: 1.2 });
          }
        } else if (offset <= -6) {
          for (let l = -6; l >= offset; l -= 2) {
            const ly = midY - l * HALF_SPACE;
            ops.push({ kind: 'line', x1: headX - 12, y1: ly, x2: headX + 12, y2: ly, stroke: STAFF_LINE, strokeWidth: 1.2 });
          }
        }
      }

      const isMuted = item.highlight === 'muted';
      const isWrong = item.highlight === 'wrong';
      const headFill = isHollow || isWrong ? LCD_BG : isMuted ? MUTED_NOTE_FILL : color;
      const headStroke = isMuted ? color : isHollow || isWrong ? INK : undefined;
      const headStrokeWidth = isMuted ? (isHollow ? 1.8 : 1.0) : isHollow || isWrong ? 2.1 : undefined;

      ops.push({
        kind: 'ellipse',
        cx: headX,
        cy: y,
        rx: duration === 'whole' ? 7.6 : 6.8,
        ry: 5.1,
        rotate: duration === 'whole' ? 0 : -18,
        fill: headFill,
        stroke: headStroke,
        strokeWidth: headStrokeWidth,
      });

      if (isDotted) {
        const dotY = Math.abs(offset) % 2 === 0 ? y - 3.5 : y;
        ops.push({ kind: 'circle', cx: headX + 11.5, cy: dotY, r: 2, fill: color });
      }

      if (!isRhythm) {
        const acc = resolveDisplayedAccidental(pitch, input.keySignature, item.forceAccidental);
        if (acc) {
          ops.push({
            kind: 'glyph',
            glyph: acc,
            x: x - 15 - accOffsetX,
            y,
            scale: 0.95,
            fill: color,
          });
          accOffsetX += 11;
        }
      }
    }

    let downwardStemTipY = -Infinity;
    if (duration !== 'whole') {
      const topY = Math.min(...ys);
      const botY = Math.max(...ys);
      const stemX = stemUp ? x + 6 : x - 6;
      const stemStartY = stemUp ? botY : topY;
      const stemTipY = stemUp ? topY - 32 : botY + 32;
      if (!stemUp) downwardStemTipY = stemTipY;
      ops.push({ kind: 'line', x1: stemX, y1: stemStartY, x2: stemX, y2: stemTipY, stroke: color, strokeWidth: 1.6 });

      if (duration === 'eighth') {
        if (item.beamGroup !== undefined) {
          const list = beamEntries.get(item.beamGroup) ?? [];
          list.push({ x: stemX, stemTipY, stemUp, color });
          beamEntries.set(item.beamGroup, list);
        } else {
          ops.push({
            kind: 'glyph',
            glyph: stemUp ? 'flagUp' : 'flagDown',
            x: stemX,
            y: stemTipY,
            scale: 0.85,
            fill: color,
          });
        }
      }
    }

    if (item.label) {
      const lowestNoteY = Math.max(...ys, midY);
      const guideClearY = c4GuideY !== undefined && !isGrand ? c4GuideY + 18 : 0;
      const stemClearY = downwardStemTipY > 0 ? downwardStemTipY + 15 : 0;
      const bracketClearY = activeBracketBottomY > 0 ? activeBracketBottomY + 13 : 0;
      const labelY = Math.min(
        height - 6,
        Math.max(midY + (isRhythm ? 28 : 44), lowestNoteY + 19, stemClearY, guideClearY, bracketClearY),
      );
      ops.push({
        kind: 'text',
        x,
        y: labelY,
        text: item.label,
        fill: color,
        fontSize: 11,
        fontWeight: 600,
        anchor: 'middle',
      });
    }
  }

  for (const entries of beamEntries.values()) {
    if (entries.length < 2) continue;
    const first = entries[0]!;
    const last = entries[entries.length - 1]!;
    const targetY = first.stemUp
      ? Math.min(...entries.map((e) => e.stemTipY))
      : Math.max(...entries.map((e) => e.stemTipY));
    for (const e of entries) {
      if (e.stemTipY !== targetY) {
        ops.push({ kind: 'line', x1: e.x, y1: e.stemTipY, x2: e.x, y2: targetY, stroke: e.color, strokeWidth: 1.6 });
      }
    }
    ops.push({
      kind: 'line',
      x1: first.x - 0.5,
      y1: targetY,
      x2: last.x + 0.5,
      y2: targetY,
      stroke: first.color,
      strokeWidth: 4.2,
    });
  }

  if (input.arcBetween) {
    const a = noteAnchors[input.arcBetween.fromIndex];
    const b = noteAnchors[input.arcBetween.toIndex];
    if (a && b) {
      const topY = Math.min(a.y, b.y) - 22;
      ops.push({
        kind: 'arc',
        x1: a.x,
        y1: topY + 10,
        cx: (a.x + b.x) / 2,
        cy: topY - 8,
        x2: b.x,
        y2: topY + 10,
        stroke: INK,
        strokeWidth: 1.4,
      });
      if (input.arcBetween.label) {
        ops.push({
          kind: 'text',
          x: (a.x + b.x) / 2,
          y: topY - 4,
          text: input.arcBetween.label,
          fill: INK,
          fontSize: 11,
          fontWeight: 700,
          anchor: 'middle',
        });
      }
    }
  }

  if (input.playheadProgress !== undefined && input.playheadProgress >= 0 && input.playheadProgress <= 1) {
    const px = useBeatLayout
      ? spanStart + input.playheadProgress * spanWidth
      : contentStartX + input.playheadProgress * usableWidth;
    ops.push({
      kind: 'line',
      x1: px,
      y1: trebleMidY - 26,
      x2: px,
      y2: trebleMidY + 26,
      stroke: INK,
      strokeWidth: 2,
    });
  }

  return {
    width,
    height,
    ops,
    noteXs,
    beatSpan: useBeatLayout ? { startX: spanStart, width: spanWidth } : undefined,
  };
}

export interface Canvas2DLike extends CanvasPathTarget {
  strokeStyle: string;
  fillStyle: string;
  lineWidth: number;
  lineCap: string;
  font: string;
  textAlign: string;
  save(): void;
  restore(): void;
  stroke(): void;
  setLineDash(segments: number[]): void;
  arc(x: number, y: number, r: number, startAngle: number, endAngle: number): void;
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
  ): void;
  fillText(text: string, x: number, y: number): void;
}

export function renderStaffOnCanvas(ctx: Canvas2DLike, scene: StaffScene): void {
  for (const op of scene.ops) {
    ctx.save();
    switch (op.kind) {
      case 'line':
        ctx.strokeStyle = op.stroke;
        ctx.lineWidth = op.strokeWidth;
        ctx.lineCap = 'round';
        ctx.setLineDash(op.dash ? [...op.dash] : []);
        ctx.beginPath();
        ctx.moveTo(op.x1, op.y1);
        ctx.lineTo(op.x2, op.y2);
        ctx.stroke();
        break;
      case 'rect': {
        const r = Math.min(op.rx ?? 0, op.width / 2, op.height / 2);
        ctx.fillStyle = op.fill;
        ctx.beginPath();
        ctx.moveTo(op.x + r, op.y);
        ctx.lineTo(op.x + op.width - r, op.y);
        ctx.quadraticCurveTo(op.x + op.width, op.y, op.x + op.width, op.y + r);
        ctx.lineTo(op.x + op.width, op.y + op.height - r);
        ctx.quadraticCurveTo(op.x + op.width, op.y + op.height, op.x + op.width - r, op.y + op.height);
        ctx.lineTo(op.x + r, op.y + op.height);
        ctx.quadraticCurveTo(op.x, op.y + op.height, op.x, op.y + op.height - r);
        ctx.lineTo(op.x, op.y + r);
        ctx.quadraticCurveTo(op.x, op.y, op.x + r, op.y);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'circle':
        ctx.fillStyle = op.fill;
        ctx.beginPath();
        ctx.arc(op.cx, op.cy, op.r, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'ellipse':
        ctx.fillStyle = op.fill;
        ctx.beginPath();
        ctx.ellipse(op.cx, op.cy, op.rx, op.ry, ((op.rotate ?? 0) * Math.PI) / 180, 0, Math.PI * 2);
        ctx.fill();
        if (op.stroke && op.strokeWidth && op.strokeWidth > 0) {
          ctx.strokeStyle = op.stroke;
          ctx.lineWidth = op.strokeWidth;
          ctx.stroke();
        }
        break;
      case 'glyph':
        ctx.fillStyle = op.fill;
        drawGlyphOnCanvas(ctx, op.glyph, op.x, op.y, op.scale);
        break;
      case 'arc':
        ctx.strokeStyle = op.stroke;
        ctx.lineWidth = op.strokeWidth;
        ctx.beginPath();
        ctx.moveTo(op.x1, op.y1);
        ctx.quadraticCurveTo(op.cx, op.cy, op.x2, op.y2);
        ctx.stroke();
        break;
      case 'text':
        ctx.fillStyle = op.fill;
        ctx.font = `${op.fontWeight ?? 500} ${op.fontSize}px sans-serif`;
        ctx.textAlign = op.anchor === 'middle' ? 'center' : (op.anchor ?? 'start');
        ctx.fillText(op.text, op.x, op.y);
        break;
    }
    ctx.restore();
  }
}
