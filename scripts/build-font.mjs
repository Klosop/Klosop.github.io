import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import wawoff2 from 'wawoff2';
import { FONT_METRICS, GLYPHS, KERNING_PAIRS } from '../src/type/klosop-cell/glyphs.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/fonts');
fs.mkdirSync(OUT_DIR, { recursive: true });

const { unitsPerEm, cellSize, ascent, descent, sidebearing } = FONT_METRICS;
const LEFT_BEARING = Math.round((sidebearing * cellSize) / 2);

/**
 * Standard OpenType/SFNT table checksum (sum of big-endian uint32s, 4-byte padded).
 */
function sfntChecksum(buf) {
  let sum = 0;
  const paddedLen = (buf.length + 3) & ~3;
  for (let i = 0; i < paddedLen; i += 4) {
    const b0 = buf[i] ?? 0;
    const b1 = buf[i + 1] ?? 0;
    const b2 = buf[i + 2] ?? 0;
    const b3 = buf[i + 3] ?? 0;
    sum = (sum + (((b0 << 24) >>> 0) + (b1 << 16) + (b2 << 8) + b3)) >>> 0;
  }
  return sum >>> 0;
}

/**
 * Injects a standard TrueType 'kern' Format 0 table into an SFNT buffer.
 * pairs: Array of [leftGlyphIdx, rightGlyphIdx, kerningValue]
 */
function injectKernTable(ttfBuf, pairs) {
  if (!pairs.length) return ttfBuf;

  // Sort pairs by (left << 16 | right) ascending as required by Format 0
  const sorted = [...pairs].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const nPairs = sorted.length;
  const subtableLen = 14 + nPairs * 6;
  const kernBuf = Buffer.alloc(4 + subtableLen);

  // kern header: version 0, nTables 1
  kernBuf.writeUInt16BE(0, 0);
  kernBuf.writeUInt16BE(1, 2);

  // subtable header: version 0, length, coverage 0x0001 (horizontal kerning)
  kernBuf.writeUInt16BE(0, 4);
  kernBuf.writeUInt16BE(subtableLen, 6);
  kernBuf.writeUInt16BE(0x0001, 8);

  // Format 0 binary search params
  let entrySelector = 0;
  while ((1 << (entrySelector + 1)) <= nPairs) entrySelector++;
  const searchRange = (1 << entrySelector) * 6;
  const rangeShift = nPairs * 6 - searchRange;

  kernBuf.writeUInt16BE(nPairs, 10);
  kernBuf.writeUInt16BE(searchRange, 12);
  kernBuf.writeUInt16BE(entrySelector, 14);
  kernBuf.writeUInt16BE(rangeShift, 16);

  let off = 18;
  for (const [l, r, val] of sorted) {
    kernBuf.writeUInt16BE(l, off);
    kernBuf.writeUInt16BE(r, off + 2);
    kernBuf.writeInt16BE(val, off + 4);
    off += 6;
  }

  // Extract existing tables
  const sfntFlavor = ttfBuf.readUInt32BE(0);
  const oldNumTables = ttfBuf.readUInt16BE(4);
  const tables = [];
  for (let i = 0; i < oldNumTables; i++) {
    const recOff = 12 + i * 16;
    const tag = ttfBuf.subarray(recOff, recOff + 4).toString('ascii');
    if (tag === 'kern') continue;
    const offset = ttfBuf.readUInt32BE(recOff + 8);
    const length = ttfBuf.readUInt32BE(recOff + 12);
    tables.push({ tag, data: Buffer.from(ttfBuf.subarray(offset, offset + length)) });
  }
  tables.push({ tag: 'kern', data: kernBuf });
  tables.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));

  // Zero out head.checkSumAdjustment before computing checksums
  const headTable = tables.find((t) => t.tag === 'head');
  if (headTable) headTable.data.writeUInt32BE(0, 8);

  const numTables = tables.length;
  let tblSel = 0;
  while ((1 << (tblSel + 1)) <= numTables) tblSel++;
  const tblSearch = (1 << tblSel) * 16;
  const tblShift = numTables * 16 - tblSearch;

  const header = Buffer.alloc(12);
  header.writeUInt32BE(sfntFlavor, 0);
  header.writeUInt16BE(numTables, 4);
  header.writeUInt16BE(tblSearch, 6);
  header.writeUInt16BE(tblSel, 8);
  header.writeUInt16BE(tblShift, 10);

  const dir = Buffer.alloc(numTables * 16);
  let dataOffset = 12 + numTables * 16;
  let headOffset = -1;
  const bodyChunks = [];

  for (let i = 0; i < numTables; i++) {
    const t = tables[i];
    const recOff = i * 16;
    dir.write(t.tag, recOff, 4, 'ascii');
    dir.writeUInt32BE(sfntChecksum(t.data), recOff + 4);
    dir.writeUInt32BE(dataOffset, recOff + 8);
    dir.writeUInt32BE(t.data.length, recOff + 12);
    if (t.tag === 'head') headOffset = dataOffset;

    bodyChunks.push(t.data);
    const pad = (4 - (t.data.length % 4)) % 4;
    if (pad > 0) bodyChunks.push(Buffer.alloc(pad));
    dataOffset += t.data.length + pad;
  }

  const out = Buffer.concat([header, dir, ...bodyChunks]);
  if (headOffset >= 0) {
    const wholeSum = sfntChecksum(out);
    const adj = (0xb1b0afba - wholeSum) >>> 0;
    out.writeUInt32BE(adj, headOffset + 8);
  }
  return out;
}

/**
 * Pure-JS WOFF 1.0 encoder from an SFNT (TTF/OTF) Buffer.
 */
function ttfToWoff(ttfBuf) {
  const numTables = ttfBuf.readUInt16BE(4);
  const sfntFlavor = ttfBuf.readUInt32BE(0);

  const tables = [];
  let totalOrigSize = 12 + numTables * 16;

  for (let i = 0; i < numTables; i++) {
    const recOff = 12 + i * 16;
    const tag = ttfBuf.subarray(recOff, recOff + 4);
    const checksum = ttfBuf.readUInt32BE(recOff + 4);
    const offset = ttfBuf.readUInt32BE(recOff + 8);
    const length = ttfBuf.readUInt32BE(recOff + 12);
    const raw = ttfBuf.subarray(offset, offset + length);
    const deflated = zlib.deflateSync(raw, { level: 9 });
    const compData = deflated.length < raw.length ? deflated : raw;
    tables.push({ tag, checksum, origLength: length, compData });
    totalOrigSize += (length + 3) & ~3;
  }

  const headerSize = 44;
  const dirSize = numTables * 20;
  let dataOffset = headerSize + dirSize;

  const chunks = [];
  const header = Buffer.alloc(headerSize);
  header.writeUInt32BE(0x774f4646, 0); // 'wOFF'
  header.writeUInt32BE(sfntFlavor, 4);
  // length filled after computing total
  header.writeUInt16BE(numTables, 12);
  header.writeUInt16BE(0, 14);
  header.writeUInt32BE(totalOrigSize, 16);
  header.writeUInt16BE(1, 20); // majorVersion
  header.writeUInt16BE(0, 22); // minorVersion
  header.writeUInt32BE(0, 24); // metaOffset
  header.writeUInt32BE(0, 28); // metaLength
  header.writeUInt32BE(0, 32); // metaOrigLength
  header.writeUInt32BE(0, 36); // privOffset
  header.writeUInt32BE(0, 40); // privLength
  chunks.push(header);

  const dir = Buffer.alloc(dirSize);
  for (let i = 0; i < tables.length; i++) {
    const t = tables[i];
    const off = i * 20;
    t.tag.copy(dir, off);
    dir.writeUInt32BE(dataOffset, off + 4);
    dir.writeUInt32BE(t.compData.length, off + 8);
    dir.writeUInt32BE(t.origLength, off + 12);
    dir.writeUInt32BE(t.checksum, off + 16);
    dataOffset += (t.compData.length + 3) & ~3;
  }
  chunks.push(dir);

  for (const t of tables) {
    chunks.push(t.compData);
    const pad = (4 - (t.compData.length % 4)) % 4;
    if (pad > 0) chunks.push(Buffer.alloc(pad));
  }

  const woff = Buffer.concat(chunks);
  woff.writeUInt32BE(woff.length, 8);
  return woff;
}

/**
 * Extracts merged rectilinear contours (clockwise outer, CCW holes) from a bitmap.
 * Zero hairline seams, zero overlapping contours, minimal collinear-merged vertices.
 */
function buildMergedPath(rows, yOffsetCells) {
  const pathObj = new opentype.Path();
  const h = rows.length;
  const w = rows[0]?.length ?? 0;
  if (h === 0 || w === 0) return pathObj;

  // Grid helper in bottom-up cell coordinates: row 0 = bottom row of bitmap
  const filled = (x, y) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return false;
    const rowIdx = h - 1 - y;
    return rows[rowIdx][x] === '#';
  };

  // Collect directed unit boundary edges (clockwise around filled cells: interior on right)
  // Directions: 0 = Right (+x), 1 = Down (-y), 2 = Left (-x), 3 = Up (+y)
  const edgesFrom = new Map();
  const addEdge = (x0, y0, x1, y1, dir) => {
    const key = `${x0},${y0}`;
    let list = edgesFrom.get(key);
    if (!list) {
      list = [];
      edgesFrom.set(key, list);
    }
    list.push({ x0, y0, x1, y1, dir, used: false });
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!filled(x, y)) continue;
      // Top edge -> right
      if (!filled(x, y + 1)) addEdge(x, y + 1, x + 1, y + 1, 0);
      // Right edge -> down
      if (!filled(x + 1, y)) addEdge(x + 1, y + 1, x + 1, y, 1);
      // Bottom edge -> left
      if (!filled(x, y - 1)) addEdge(x + 1, y, x, y, 2);
      // Left edge -> up
      if (!filled(x - 1, y)) addEdge(x, y, x, y + 1, 3);
    }
  }

  // Chain edges into closed loops; at saddle vertices (2 choices), take the right-most turn
  const loops = [];
  for (const list of edgesFrom.values()) {
    for (const startEdge of list) {
      if (startEdge.used) continue;
      const pts = [];
      let cur = startEdge;
      while (cur && !cur.used) {
        cur.used = true;
        pts.push([cur.x0, cur.y0]);
        const nextList = edgesFrom.get(`${cur.x1},${cur.y1}`);
        if (!nextList) break;
        const avail = nextList.filter((e) => !e.used);
        if (avail.length === 0) break;
        if (avail.length === 1) {
          cur = avail[0];
        } else {
          // Prefer right turn ((cur.dir + 1) % 4) to avoid crossing at checkerboard corners
          const rightDir = (cur.dir + 1) & 3;
          cur = avail.find((e) => e.dir === rightDir) || avail[0];
        }
      }
      if (pts.length >= 4) loops.push(pts);
    }
  }

  // Simplify collinear points & emit path commands in font units
  for (const pts of loops) {
    const simplified = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const collinearX = prev[0] === curr[0] && curr[0] === next[0];
      const collinearY = prev[1] === curr[1] && curr[1] === next[1];
      if (!collinearX && !collinearY) {
        simplified.push(curr);
      }
    }
    if (simplified.length < 3) continue;

    for (let i = 0; i < simplified.length; i++) {
      const fx = LEFT_BEARING + simplified[i][0] * cellSize;
      const fy = (yOffsetCells + simplified[i][1]) * cellSize;
      if (i === 0) pathObj.moveTo(fx, fy);
      else pathObj.lineTo(fx, fy);
    }
    pathObj.close();
  }

  return pathObj;
}

/**
 * Emits every filled cell as an independent clockwise square inset by 6% per side (~12% gap).
 */
function buildGridPath(rows, yOffsetCells, inset = 6) {
  const pathObj = new opentype.Path();
  const h = rows.length;
  const w = rows[0]?.length ?? 0;

  for (let rowIdx = 0; rowIdx < h; rowIdx++) {
    const row = rows[rowIdx];
    const cy = h - 1 - rowIdx;
    const y0 = (yOffsetCells + cy) * cellSize + inset;
    const y1 = (yOffsetCells + cy + 1) * cellSize - inset;

    for (let cx = 0; cx < w; cx++) {
      if (row[cx] !== '#') continue;
      const x0 = LEFT_BEARING + cx * cellSize + inset;
      const x1 = LEFT_BEARING + (cx + 1) * cellSize - inset;
      // Clockwise square (Y-up)
      pathObj.moveTo(x0, y1);
      pathObj.lineTo(x1, y1);
      pathObj.lineTo(x1, y0);
      pathObj.lineTo(x0, y0);
      pathObj.close();
    }
  }

  return pathObj;
}

function createFont(familyName, styleMode) {
  const notdefPath = new opentype.Path();
  // Hollow industrial box for .notdef
  notdefPath.moveTo(50, 700);
  notdefPath.lineTo(550, 700);
  notdefPath.lineTo(550, 0);
  notdefPath.lineTo(50, 0);
  notdefPath.close();
  notdefPath.moveTo(150, 100);
  notdefPath.lineTo(450, 100);
  notdefPath.lineTo(450, 600);
  notdefPath.lineTo(150, 600);
  notdefPath.close();

  const glyphs = [
    new opentype.Glyph({
      name: '.notdef',
      unicode: 0,
      advanceWidth: 600,
      path: notdefPath,
    }),
  ];

  const charToIndex = new Map();

  for (const [ch, def] of Object.entries(GLYPHS)) {
    const w = def.rows[0]?.length ?? 0;
    const yOffset = def.yOffset ?? 0;
    const advanceCells = def.advance ?? w + sidebearing;
    const glyphPath =
      ch === ' '
        ? new opentype.Path()
        : styleMode === 'grid'
          ? buildGridPath(def.rows, yOffset, 6)
          : buildMergedPath(def.rows, yOffset);

    const gIndex = glyphs.length;
    charToIndex.set(ch, gIndex);

    glyphs.push(
      new opentype.Glyph({
        name: ch === ' ' ? 'space' : `u${def.code.toString(16).toUpperCase().padStart(4, '0')}`,
        unicode: def.code,
        advanceWidth: advanceCells * cellSize,
        path: glyphPath,
      })
    );
  }

  const font = new opentype.Font({
    familyName,
    styleName: 'Regular',
    unitsPerEm,
    ascender: ascent,
    descender: descent,
    glyphs,
  });

  const kernPairs = [];
  for (const [left, right, val] of KERNING_PAIRS) {
    const li = charToIndex.get(left);
    const ri = charToIndex.get(right);
    if (li !== undefined && ri !== undefined) {
      kernPairs.push([li, ri, val]);
    }
  }

  return { font, kernPairs };
}

async function emitVariant(familyName, slug, styleMode) {
  const { font, kernPairs } = createFont(familyName, styleMode);
  const arrayBuf = font.toArrayBuffer();
  const ttfBuf = injectKernTable(Buffer.from(arrayBuf), kernPairs);

  const woff2Bytes = await wawoff2.compress(ttfBuf);
  const woffBuf = ttfToWoff(ttfBuf);

  const woff2Path = path.join(OUT_DIR, `${slug}.woff2`);
  const woffPath = path.join(OUT_DIR, `${slug}.woff`);

  fs.writeFileSync(woff2Path, Buffer.from(woff2Bytes));
  fs.writeFileSync(woffPath, woffBuf);

  const kb = (n) => `${(n / 1024).toFixed(2)} KB`;
  console.log(
    `${familyName.padEnd(18)} | TTF ${kb(ttfBuf.length)} -> WOFF2 ${kb(woff2Bytes.length)} | WOFF ${kb(woffBuf.length)}`
  );
}

await emitVariant('Klosop Cell', 'klosop-cell-solid', 'solid');
await emitVariant('Klosop Cell Grid', 'klosop-cell-grid', 'grid');
console.log(`Wrote fonts to ${OUT_DIR} (${Object.keys(GLYPHS).length} glyphs each)`);
