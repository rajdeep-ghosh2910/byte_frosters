/**
 * Pure TypeScript ISO/IEC 18004 QR Code Generator (Byte mode, EC Level M, Versions 1-10).
 * Used as a resilient client-side fallback when the backend QR service is unreachable
 * or when rendering local/offline demo tickets.
 */

const ALIGNMENT_PATTERNS: number[][] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

// [totalCount, dataCount] blocks per version (1..10) at EC Level M
const RS_BLOCKS_M: Array<Array<[number, number]>> = [
  [[26, 16]],
  [[44, 28]],
  [[70, 44]],
  [[50, 32], [50, 32]],
  [[67, 43], [67, 43]],
  [[43, 27], [43, 27], [43, 27], [43, 27]],
  [[49, 31], [49, 31], [49, 31], [49, 31]],
  [[60, 38], [60, 38], [61, 39], [61, 39]],
  [[58, 36], [58, 36], [58, 36], [59, 37], [59, 37]],
  [[69, 43], [69, 43], [69, 43], [69, 43], [70, 44]],
];

const EXP_TABLE = new Uint8Array(256);
const LOG_TABLE = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP_TABLE[i] = x;
    LOG_TABLE[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  EXP_TABLE[255] = EXP_TABLE[0];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP_TABLE[(LOG_TABLE[a] + LOG_TABLE[b]) % 255];
}

function getGeneratorPoly(ecCount: number): number[] {
  let poly = [1];
  for (let i = 0; i < ecCount; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = EXP_TABLE[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function computeEcBytes(data: number[], ecCount: number): number[] {
  const gen = getGeneratorPoly(ecCount);
  const res = new Array(data.length + ecCount).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i];
  for (let i = 0; i < data.length; i++) {
    const factor = res[i];
    if (factor === 0) continue;
    for (let j = 0; j < gen.length; j++) {
      res[i + j] ^= gfMul(gen[j], factor);
    }
  }
  return res.slice(data.length);
}

function bchDigit(data: number): number {
  let d = 0;
  let n = data;
  while (n !== 0) {
    d++;
    n >>>= 1;
  }
  return d;
}

function getFormatBits(mask: number): number {
  // EC Level M = 0b00
  const data = mask & 0x7;
  let d = data << 10;
  const g15 = 0x537;
  while (bchDigit(d) - bchDigit(g15) >= 0) {
    d ^= g15 << (bchDigit(d) - bchDigit(g15));
  }
  return ((data << 10) | d) ^ 0x5412;
}

function getVersionBits(version: number): number {
  let d = version << 12;
  const g18 = 0x1f25;
  while (bchDigit(d) - bchDigit(g18) >= 0) {
    d ^= g18 << (bchDigit(d) - bchDigit(g18));
  }
  return (version << 12) | d;
}

function encodePayloadBits(bytes: Uint8Array, version: number): number[] {
  const blocks = RS_BLOCKS_M[version - 1];
  const totalDataBytes = blocks.reduce((acc, [, d]) => acc + d, 0);
  const totalBits = totalDataBytes * 8;
  const bits: number[] = [];

  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode: Byte (0100)
  pushBits(0b0100, 4);
  const countLen = version <= 9 ? 8 : 16;
  pushBits(bytes.length, countLen);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  const terminatorLen = Math.min(4, totalBits - bits.length);
  for (let i = 0; i < terminatorLen; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataBytes.push(b);
  }

  let padToggle = 0;
  while (dataBytes.length < totalDataBytes) {
    dataBytes.push(padToggle === 0 ? 0xec : 0x11);
    padToggle ^= 1;
  }

  // Split into RS blocks and interleave
  const dataChunks: number[][] = [];
  const ecChunks: number[][] = [];
  let offset = 0;
  let maxDataLen = 0;
  let maxEcLen = 0;

  for (const [totalCount, dataCount] of blocks) {
    const chunk = dataBytes.slice(offset, offset + dataCount);
    offset += dataCount;
    const ecCount = totalCount - dataCount;
    const ec = computeEcBytes(chunk, ecCount);
    dataChunks.push(chunk);
    ecChunks.push(ec);
    maxDataLen = Math.max(maxDataLen, dataCount);
    maxEcLen = Math.max(maxEcLen, ecCount);
  }

  const finalBytes: number[] = [];
  for (let i = 0; i < maxDataLen; i++) {
    for (const chunk of dataChunks) {
      if (i < chunk.length) finalBytes.push(chunk[i]);
    }
  }
  for (let i = 0; i < maxEcLen; i++) {
    for (const ec of ecChunks) {
      if (i < ec.length) finalBytes.push(ec[i]);
    }
  }

  const finalBits: number[] = [];
  for (const b of finalBytes) {
    for (let i = 7; i >= 0; i--) finalBits.push((b >>> i) & 1);
  }
  return finalBits;
}

function chooseVersion(byteLen: number): number {
  for (let v = 1; v <= 10; v++) {
    const totalDataBytes = RS_BLOCKS_M[v - 1].reduce((acc, [, d]) => acc + d, 0);
    const headerBits = 4 + (v <= 9 ? 8 : 16);
    if (headerBits + byteLen * 8 <= totalDataBytes * 8) {
      return v;
    }
  }
  throw new Error('QR payload exceeds supported length (max ~213 bytes).');
}

function placeFinder(grid: (boolean | null)[][], row: number, col: number) {
  const size = grid.length;
  for (let r = -1; r <= 7; r++) {
    for (let c = -1; c <= 7; c++) {
      const rr = row + r;
      const cc = col + c;
      if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
      const inOuter = r >= 0 && r <= 6 && (c === 0 || c === 6) || c >= 0 && c <= 6 && (r === 0 || r === 6);
      const inInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      grid[rr][cc] = inOuter || inInner;
    }
  }
}

function placeAlignment(grid: (boolean | null)[][], row: number, col: number) {
  for (let r = -2; r <= 2; r++) {
    for (let c = -2; c <= 2; c++) {
      grid[row + r][col + c] =
        Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
    }
  }
}

function evaluatePenalty(matrix: boolean[][]): number {
  const n = matrix.length;
  let penalty = 0;

  for (let r = 0; r < n; r++) {
    let runColor = matrix[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c++) {
      if (matrix[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = matrix[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let c = 0; c < n; c++) {
    let runColor = matrix[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r++) {
      if (matrix[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = matrix[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = matrix[r][c];
      if (v === matrix[r][c + 1] && v === matrix[r + 1][c] && v === matrix[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  let darkCount = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) darkCount++;
    }
  }
  const pct = (darkCount * 100) / (n * n);
  penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return penalty;
}

export function buildQrMatrix(payload: string): boolean[][] {
  const bytes = new TextEncoder().encode(payload);
  const version = chooseVersion(bytes.length);
  const size = version * 4 + 17;
  const dataBits = encodePayloadBits(bytes, version);

  const template: (boolean | null)[][] = Array.from({ length: size }, () =>
    new Array<boolean | null>(size).fill(null)
  );

  placeFinder(template, 0, 0);
  placeFinder(template, size - 7, 0);
  placeFinder(template, 0, size - 7);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    template[6][i] = i % 2 === 0;
    template[i][6] = i % 2 === 0;
  }

  // Alignment patterns
  const pos = ALIGNMENT_PATTERNS[version - 1];
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      const r = pos[i];
      const c = pos[j];
      if (template[r][c] !== null) continue;
      placeAlignment(template, r, c);
    }
  }

  // Dark module
  template[size - 8][8] = true;

  // Reserve format info cells (mark false as placeholder)
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      if (template[8][i] === null) template[8][i] = false;
      if (template[i][8] === null) template[i][8] = false;
    }
  }
  for (let i = 0; i < 8; i++) {
    if (template[8][size - 1 - i] === null) template[8][size - 1 - i] = false;
    if (i < 7 && template[size - 1 - i][8] === null) template[size - 1 - i][8] = false;
  }

  // Version info for versions >= 7
  if (version >= 7) {
    const vBits = getVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const mod = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      template[a][b] = mod;
      template[b][a] = mod;
    }
  }

  // Record which modules are data modules
  const isData: boolean[][] = template.map((row) => row.map((cell) => cell === null));

  // Place data bits in zigzag order
  let bitIdx = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const row = up ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (isData[row][c]) {
          template[row][c] = bitIdx < dataBits.length ? dataBits[bitIdx] === 1 : false;
          bitIdx++;
        }
      }
    }
    up = !up;
  }

  let bestMatrix: boolean[][] | null = null;
  let bestPenalty = Infinity;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = template.map((row, r) =>
      row.map((cell, c) => {
        const base = Boolean(cell);
        if (!isData[r][c]) return base;
        let flip = false;
        switch (mask) {
          case 0: flip = (r + c) % 2 === 0; break;
          case 1: flip = r % 2 === 0; break;
          case 2: flip = c % 3 === 0; break;
          case 3: flip = (r + c) % 3 === 0; break;
          case 4: flip = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
          case 5: flip = ((r * c) % 2) + ((r * c) % 3) === 0; break;
          case 6: flip = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0; break;
          case 7: flip = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0; break;
        }
        return flip ? !base : base;
      })
    );

    const fmt = getFormatBits(mask);
    for (let i = 0; i < 15; i++) {
      const mod = ((fmt >>> i) & 1) === 1;
      if (i < 6) candidate[i][8] = mod;
      else if (i < 8) candidate[i + 1][8] = mod;
      else candidate[size - 15 + i][8] = mod;

      if (i < 8) candidate[8][size - 1 - i] = mod;
      else if (i < 9) candidate[8][15 - i] = mod;
      else candidate[8][14 - i] = mod;
    }

    const penalty = evaluatePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMatrix = candidate;
    }
  }

  return bestMatrix!;
}

/**
 * Generates a crisp PNG (or SVG fallback) data URL for any QR payload completely client-side.
 */
export function generateClientQrDataUrl(payload: string, moduleSize = 8, quietZone = 3): string {
  const matrix = buildQrMatrix(payload);
  const n = matrix.length;
  const totalPx = (n + quietZone * 2) * moduleSize;

  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = totalPx;
      canvas.height = totalPx;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, totalPx, totalPx);
        ctx.fillStyle = '#000000';
        for (let r = 0; r < n; r++) {
          for (let c = 0; c < n; c++) {
            if (matrix[r][c]) {
              ctx.fillRect(
                (c + quietZone) * moduleSize,
                (r + quietZone) * moduleSize,
                moduleSize,
                moduleSize
              );
            }
          }
        }
        return canvas.toDataURL('image/png');
      }
    } catch {
      // Fall through to SVG data URL if canvas is unavailable
    }
  }

  const rects: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        rects.push(`<rect x="${c + quietZone}" y="${r + quietZone}" width="1" height="1"/>`);
      }
    }
  }
  const dim = n + quietZone * 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><g fill="#000000">${rects.join('')}</g></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
