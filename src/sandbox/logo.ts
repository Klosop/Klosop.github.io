import { MAT } from './materials';

// Chunky 7-row industrial pixel font for "KLOSOP".
// Each glyph is 6 columns wide × 7 rows tall.
const GLYPHS: Record<string, readonly string[]> = {
  K: [
    '##..##',
    '##.##.',
    '####..',
    '###...',
    '####..',
    '##.##.',
    '##..##',
  ],
  L: [
    '##....',
    '##....',
    '##....',
    '##....',
    '##....',
    '##....',
    '######',
  ],
  O: [
    '.####.',
    '##..##',
    '##..##',
    '##..##',
    '##..##',
    '##..##',
    '.####.',
  ],
  S: [
    '.#####',
    '##....',
    '##....',
    '.####.',
    '....##',
    '....##',
    '#####.',
  ],
  P: [
    '#####.',
    '##..##',
    '##..##',
    '#####.',
    '##....',
    '##....',
    '##....',
  ],
};

export interface LogoLayout {
  home: Uint8Array;
  homeIndices: Int32Array;
  bounds: { x0: number; y0: number; x1: number; y1: number; barY: number };
}

/**
 * Stamps "KLOSOP" in WOOD with a conductive METAL underline & rivets onto the home map.
 * Scaled so the word spans ~52–58% of the canvas width.
 */
export function buildLogoLayout(width: number, height: number): LogoLayout {
  const home = new Uint8Array(width * height);
  const word = 'KLOSOP';
  const glyphW = 6;
  const glyphH = 7;
  const gap = 2;
  const totalCols = word.length * glyphW + (word.length - 1) * gap; // 46

  const scale = Math.max(2, Math.floor((width * 0.56) / totalCols));
  const logoW = totalCols * scale;
  const logoH = glyphH * scale;
  const x0 = Math.floor((width - logoW) / 2);
  const y0 = Math.floor(height * 0.34 - logoH / 2);

  // Stamp letters in WOOD
  for (let li = 0; li < word.length; li++) {
    const glyph = GLYPHS[word[li]];
    if (!glyph) continue;
    const gx0 = x0 + li * (glyphW + gap) * scale;
    for (let r = 0; r < glyphH; r++) {
      const row = glyph[r];
      for (let c = 0; c < glyphW; c++) {
        if (row[c] !== '#') continue;
        for (let sy = 0; sy < scale; sy++) {
          const y = y0 + r * scale + sy;
          if (y < 1 || y >= height - 2) continue;
          const rowOff = y * width;
          for (let sx = 0; sx < scale; sx++) {
            const x = gx0 + c * scale + sx;
            if (x < 1 || x >= width - 1) continue;
            home[rowOff + x] = MAT.WOOD;
          }
        }
      }
    }
  }

  // Conductive METAL underline bar directly beneath the letters (connected at letter bases so
  // lightning along the bar arcs into the wood and lights it up!)
  const barY = y0 + logoH + 1;
  const barThickness = Math.max(2, Math.floor(scale * 0.85));
  const barX0 = Math.max(4, x0 - scale);
  const barX1 = Math.min(width - 5, x0 + logoW + scale - 1);

  for (let y = barY; y < barY + barThickness && y < height - 4; y++) {
    const rowOff = y * width;
    for (let x = barX0; x <= barX1; x++) {
      home[rowOff + x] = MAT.METAL;
    }
  }

  // Small metal posts connecting the bar up into the base of each letter (1px bridge)
  for (let li = 0; li < word.length; li++) {
    const gx0 = x0 + li * (glyphW + gap) * scale;
    const glyph = GLYPHS[word[li]];
    if (!glyph) continue;
    const bottomRow = glyph[glyphH - 1];
    for (let c = 0; c < glyphW; c++) {
      if (bottomRow[c] !== '#') continue;
      const cx = gx0 + c * scale + Math.floor(scale / 2);
      if (barY - 1 >= 0 && barY - 1 < height && cx >= 0 && cx < width) {
        home[(barY - 1) * width + cx] = MAT.METAL;
      }
    }
  }

  // Collect all home indices for fast regrowth iteration
  let count = 0;
  for (let i = 0; i < home.length; i++) {
    if (home[i] !== MAT.EMPTY) count++;
  }
  const homeIndices = new Int32Array(count);
  let ptr = 0;
  for (let i = 0; i < home.length; i++) {
    if (home[i] !== MAT.EMPTY) homeIndices[ptr++] = i;
  }

  return {
    home,
    homeIndices,
    bounds: { x0, y0, x1: x0 + logoW, y1: barY + barThickness, barY },
  };
}
