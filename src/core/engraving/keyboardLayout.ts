import { Pitch, isBlackKeyMidi, pitchFromMidi } from '../music/pitch';

export type KeyboardLayoutMode = 'single-octave' | 'dual-row';

export interface KeyRect {
  midi: number;
  pitch: Pitch;
  isBlack: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  row: 0 | 1;
  isMiddleC: boolean;
}

export interface KeyboardGeometry {
  keys: KeyRect[];
  rows: 1 | 2;
  width: number;
  height: number;
}

function buildRowKeys(
  startMidi: number,
  whiteKeyCount: number,
  row: 0 | 1,
  yOffset: number,
  rowHeight: number,
  totalWidth: number,
  preferFlat: boolean,
): KeyRect[] {
  const whiteW = totalWidth / whiteKeyCount;
  const blackW = whiteW * 0.62;
  const blackH = rowHeight * 0.62;
  const keys: KeyRect[] = [];

  let midi = startMidi;
  let whiteIdx = 0;
  while (whiteIdx < whiteKeyCount) {
    if (!isBlackKeyMidi(midi)) {
      const pitch = pitchFromMidi(midi, false);
      const x = whiteIdx * whiteW;
      keys.push({
        midi,
        pitch,
        isBlack: false,
        x,
        y: yOffset,
        width: whiteW,
        height: rowHeight,
        row,
        isMiddleC: midi === 60,
      });

      const nextMidi = midi + 1;
      if (whiteIdx < whiteKeyCount - 1 && isBlackKeyMidi(nextMidi)) {
        keys.push({
          midi: nextMidi,
          pitch: pitchFromMidi(nextMidi, preferFlat),
          isBlack: true,
          x: x + whiteW - blackW / 2,
          y: yOffset,
          width: blackW,
          height: blackH,
          row,
          isMiddleC: false,
        });
      }
      whiteIdx++;
    }
    midi++;
  }
  return keys;
}

export function buildKeyboardLayout(options: {
  startMidi?: number;
  whiteKeyCount?: number;
  mode?: KeyboardLayoutMode;
  preferFlat?: boolean;
}): KeyboardGeometry {
  const mode = options.mode ?? 'single-octave';
  const preferFlat = options.preferFlat ?? false;
  const totalWidth = 100;

  if (mode === 'dual-row') {
    const gap = 8;
    const rowH = 46;
    const topKeys = buildRowKeys(60, 8, 0, 0, rowH, totalWidth, preferFlat);
    const botKeys = buildRowKeys(48, 8, 1, rowH + gap, rowH, totalWidth, preferFlat);
    return {
      keys: [...topKeys, ...botKeys],
      rows: 2,
      width: totalWidth,
      height: rowH * 2 + gap,
    };
  }

  const startMidi = options.startMidi ?? 60;
  const whiteKeyCount = options.whiteKeyCount ?? 8;
  const rowH = 100;
  return {
    keys: buildRowKeys(startMidi, whiteKeyCount, 0, 0, rowH, totalWidth, preferFlat),
    rows: 1,
    width: totalWidth,
    height: rowH,
  };
}

export function hitTestKey(keys: readonly KeyRect[], normX: number, normY: number): KeyRect | null {
  for (const key of keys) {
    if (
      key.isBlack &&
      normX >= key.x &&
      normX <= key.x + key.width &&
      normY >= key.y &&
      normY <= key.y + key.height
    ) {
      return key;
    }
  }
  for (const key of keys) {
    if (
      !key.isBlack &&
      normX >= key.x &&
      normX <= key.x + key.width &&
      normY >= key.y &&
      normY <= key.y + key.height
    ) {
      return key;
    }
  }
  return null;
}
