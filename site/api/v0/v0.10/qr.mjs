// A small QR code encoder (ISO/IEC 18004), self-contained, for plan item B6: the grant shown as a QR code for an agent
// to scan. Byte mode only, error correction level M only, versions 1 to 40 (the smallest that fits), the mask chosen by
// the standard's penalty rules. Nothing is loaded from another host.
//
//   qrEncode(textOrBytes) -> { version, size, mask, modules }   modules: an array of size rows, each an array of
//                                                                 0 (light) and 1 (dark), with no quiet zone
//   qrSvgPath(qr)         -> an SVG path ("M x y h1 v1 h-1 z ...") of the dark modules, for a viewBox of
//                            "-4 -4 size+8 size+8" (a four module quiet zone)
//   qrDecodeData(modules) -> bytes: reads a symbol made here back (format, unmask, de-interleave, Reed-Solomon check),
//                            for the tests; it corrects nothing and refuses any error.
//
// Version capacity at level M in byte mode: version 40 holds 2331 bytes. The construction follows the standard's
// steps; the code is written from the specification (the tables below are its Table 9 for level M).

// Error correction codewords per block and number of blocks, level M, versions 1 to 40 (index 0 unused).
const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
const LEVEL_M = 0; // the two format bits for level M
export const QR_MAX_BYTES = 2331;

// Data modules in a symbol of this version (everything but the function patterns and format and version areas).
function rawModules(v) {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) {
    const a = Math.floor(v / 7) + 2;
    n -= (25 * a - 10) * a - 55;
    if (v >= 7) n -= 36;
  }
  return n;
}
const dataCodewords = (v) => Math.floor(rawModules(v) / 8) - ECC_PER_BLOCK[v] * BLOCKS[v];
// The most bytes version v holds in byte mode.
export const qrCapacity = (v) => {
  const bits = dataCodewords(v) * 8 - 4 - (v < 10 ? 8 : 16);
  return Math.floor(bits / 8);
};

// Alignment pattern centres (the same list for rows and columns).
function alignment(v) {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2;
  const step = Math.floor((v * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
  const out = [6];
  for (let pos = v * 4 + 17 - 7; out.length < n; pos -= step) out.splice(1, 0, pos);
  return out;
}

// GF(256) with the polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d).
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);
// The generator polynomial of degree n, highest term first (its leading 1 dropped).
function generator(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= mul(g[j], EXP[i]); }
    g = next;
  }
  return g.slice(1);
}
function remainder(data, n) {
  const g = generator(n);
  const r = new Array(n).fill(0);
  for (const b of data) {
    const f = b ^ r.shift();
    r.push(0);
    for (let i = 0; i < n; i++) r[i] ^= mul(g[i], f);
  }
  return r;
}

// The data and error correction codewords, split into blocks and interleaved.
function codewords(bytes, v) {
  const bits = [];
  const put = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const capacity = dataCodewords(v) * 8;
  put(0, Math.min(4, capacity - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  const blocks = BLOCKS[v], ecc = ECC_PER_BLOCK[v];
  const total = Math.floor(rawModules(v) / 8);
  const shortBlocks = blocks - (total % blocks);
  const shortLen = Math.floor(total / blocks) - ecc; // data codewords in a short block
  const split = [];
  for (let i = 0, k = 0; i < blocks; i++) {
    const len = shortLen + (i < shortBlocks ? 0 : 1);
    const d = data.slice(k, k + len);
    k += len;
    split.push({ d, e: remainder(d, ecc) });
  }
  const out = [];
  for (let i = 0; i <= shortLen; i++) for (const b of split) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ecc; i++) for (const b of split) out.push(b.e[i]);
  return out;
}

// The 15 format bits for level M and a mask (BCH code, then the fixed XOR).
function formatBits(mask) {
  const data = (LEVEL_M << 3) | mask;
  let r = data;
  for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
  return ((data << 10) | r) ^ 0x5412;
}
function versionBits(v) {
  let r = v;
  for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
  return (v << 12) | r;
}
const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

// The symbol before data: function patterns drawn, and which modules they take.
function base(v) {
  const size = v * 4 + 17;
  const m = Array.from({ length: size }, () => new Array(size).fill(0));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (r, c, dark) => { m[r][c] = dark ? 1 : 0; fn[r][c] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (r0, c0) => {
    for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
      const r = r0 + dr, c = c0 + dc;
      if (r < 0 || c < 0 || r >= size || c >= size) continue;
      const d = Math.max(Math.abs(dr), Math.abs(dc));
      set(r, c, d !== 2 && d !== 4);
    }
  };
  finder(3, 3); finder(3, size - 4); finder(size - 4, 3);
  const al = alignment(v);
  for (const r of al) for (const c of al) {
    if ((r === 6 && c === 6) || (r === 6 && c === al[al.length - 1]) || (r === al[al.length - 1] && c === 6)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  drawFormat(m, fn, 0, size);
  if (v >= 7) {
    const bits = versionBits(v);
    for (let i = 0; i < 18; i++) {
      const dark = (bits >>> i) & 1;
      const a = size - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, dark); set(b, a, dark);
    }
  }
  return { size, m, fn };
}
function drawFormat(m, fn, mask, size) {
  const bits = formatBits(mask);
  const bit = (i) => (bits >>> i) & 1;
  const set = (r, c, dark) => { m[r][c] = dark; fn[r][c] = true; };
  for (let i = 0; i <= 5; i++) set(i, 8, bit(i));
  set(7, 8, bit(6)); set(8, 8, bit(7)); set(8, 7, bit(8));
  for (let i = 9; i < 15; i++) set(8, 14 - i, bit(i));
  for (let i = 0; i < 8; i++) set(8, size - 1 - i, bit(i));
  for (let i = 8; i < 15; i++) set(size - 15 + i, 8, bit(i));
  set(size - 8, 8, 1); // the dark module
}
// The data module positions in placement order: two-column strips from the right, up then down, skipping column 6.
function* positions(size, fn) {
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? size - 1 - vert : vert;
        if (!fn[r][c]) yield [r, c];
      }
    }
  }
}
// The standard's penalty score (rules N1 to N4: 3, 3, 40, 10).
function penalty(m) {
  const size = m.length;
  let score = 0;
  const line = (get) => {
    let s = 0, run = 1;
    const cells = [];
    for (let i = 0; i < size; i++) cells.push(get(i));
    for (let i = 1; i <= size; i++) {
      if (i < size && cells[i] === cells[i - 1]) { run++; continue; }
      if (run >= 5) s += 3 + (run - 5);
      run = 1;
    }
    // N3: 1:1:3:1:1 with four light modules on either side (the area outside the symbol counts as light).
    const at = (i) => (i < 0 || i >= size ? 0 : cells[i]);
    for (let i = -4; i < size; i++) {
      const core = at(i) === 1 && at(i + 1) === 0 && at(i + 2) === 1 && at(i + 3) === 1 && at(i + 4) === 1 && at(i + 5) === 0 && at(i + 6) === 1;
      if (!core) continue;
      const before = at(i - 1) === 0 && at(i - 2) === 0 && at(i - 3) === 0 && at(i - 4) === 0;
      const after = at(i + 7) === 0 && at(i + 8) === 0 && at(i + 9) === 0 && at(i + 10) === 0;
      if (before) s += 40;
      if (after) s += 40;
    }
    return s;
  };
  for (let r = 0; r < size; r++) score += line((i) => m[r][i]);
  for (let c = 0; c < size; c++) score += line((i) => m[i][c]);
  for (let r = 0; r < size - 1; r++) for (let c = 0; c < size - 1; c++) {
    const v = m[r][c];
    if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
  }
  let dark = 0;
  for (const row of m) for (const v of row) dark += v;
  const total = size * size;
  score += Math.floor(Math.abs(dark * 20 - total * 10) / total) * 10;
  return score;
}

const toBytes = (data) => {
  if (typeof data === 'string') return new TextEncoder().encode(data);
  if (data instanceof Uint8Array) return data;
  throw new TypeError('a QR code takes text or bytes');
};
// Encode text (as UTF-8) or bytes. mask: 0 to 7 to force one (tests); otherwise the lowest penalty.
export function qrEncode(data, { mask: forced } = {}) {
  const bytes = toBytes(data);
  let v = 1;
  while (v <= 40 && qrCapacity(v) < bytes.length) v++;
  if (v > 40) throw new RangeError(`a QR code at level M holds at most ${QR_MAX_BYTES} bytes`);
  const words = codewords(bytes, v);
  const { size, m, fn } = base(v);
  const bits = [];
  for (const w of words) for (let i = 7; i >= 0; i--) bits.push((w >>> i) & 1);
  let k = 0;
  for (const [r, c] of positions(size, fn)) m[r][c] = k < bits.length ? bits[k++] : 0;
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    if (forced !== undefined && mask !== forced) continue;
    const t = m.map((row) => [...row]);
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!fn[r][c] && MASKS[mask](r, c)) t[r][c] ^= 1;
    drawFormat(t, fn.map((row) => [...row]), mask, size);
    const p = penalty(t);
    if (!best || p < best.p) best = { p, mask, t };
  }
  return { version: v, size, mask: best.mask, modules: best.t };
}

// The dark modules as one SVG path, for viewBox "-4 -4 size+8 size+8".
export function qrSvgPath({ modules }) {
  let d = '';
  modules.forEach((row, r) => row.forEach((v, c) => { if (v) d += `M${c} ${r}h1v1h-1z`; }));
  return d;
}

// Read back a symbol this module made: the format bits (exact, no correction), unmask, the codewords, each block's
// Reed-Solomon syndromes (all must be zero), then the byte-mode data. For the tests. Throws on anything else.
export function qrDecodeData(modules) {
  const size = modules.length;
  const v = (size - 17) / 4;
  if (!Number.isInteger(v) || v < 1 || v > 40) throw new Error('not a QR size');
  const { fn } = base(v);
  let f1 = 0, f2 = 0;
  const g = (r, c) => modules[r][c];
  for (let i = 0; i <= 5; i++) f1 |= g(i, 8) << i;
  f1 |= g(7, 8) << 6; f1 |= g(8, 8) << 7; f1 |= g(8, 7) << 8;
  for (let i = 9; i < 15; i++) f1 |= g(8, 14 - i) << i;
  for (let i = 0; i < 8; i++) f2 |= g(8, size - 1 - i) << i;
  for (let i = 8; i < 15; i++) f2 |= g(size - 15 + i, 8) << i;
  const mask = [0, 1, 2, 3, 4, 5, 6, 7].find((k) => formatBits(k) === f1);
  if (mask === undefined || f1 !== f2) throw new Error('format bits not level M or not matching');
  if (v >= 7) {
    let a = 0, b = 0;
    for (let i = 0; i < 18; i++) { a |= g(size - 11 + (i % 3), Math.floor(i / 3)) << i; b |= g(Math.floor(i / 3), size - 11 + (i % 3)) << i; }
    if (a !== versionBits(v) || b !== versionBits(v)) throw new Error('version bits');
  }
  const bits = [];
  for (const [r, c] of positions(size, fn)) bits.push(g(r, c) ^ (MASKS[mask](r, c) ? 1 : 0));
  const total = Math.floor(rawModules(v) / 8);
  const words = [];
  for (let i = 0; i < total; i++) words.push(bits.slice(i * 8, i * 8 + 8).reduce((x, y) => (x << 1) | y, 0));
  const blocks = BLOCKS[v], ecc = ECC_PER_BLOCK[v];
  const shortBlocks = blocks - (total % blocks);
  const shortLen = Math.floor(total / blocks) - ecc;
  const split = Array.from({ length: blocks }, (_, i) => ({ d: [], e: [], len: shortLen + (i < shortBlocks ? 0 : 1) }));
  let k = 0;
  for (let i = 0; i <= shortLen; i++) for (const b of split) if (i < b.len) b.d.push(words[k++]);
  for (let i = 0; i < ecc; i++) for (const b of split) b.e.push(words[k++]);
  for (const b of split) {
    const all = [...b.d, ...b.e];
    for (let i = 0; i < ecc; i++) {
      let s = 0;
      for (const w of all) s = mul(s, EXP[i]) ^ w;
      if (s !== 0) throw new Error('Reed-Solomon check failed');
    }
  }
  const data = split.flatMap((b) => b.d);
  const db = [];
  for (const w of data) for (let i = 7; i >= 0; i--) db.push((w >>> i) & 1);
  let p = 0;
  const take = (n) => { let x = 0; for (let i = 0; i < n; i++) x = (x << 1) | db[p++]; return x; };
  if (take(4) !== 0b0100) throw new Error('not byte mode');
  const n = take(v < 10 ? 8 : 16);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = take(8);
  return out;
}
// The parts the tests check against the standard's published values (Reed-Solomon, format and version bits,
// alignment positions).
export const qrInternals = Object.freeze({ reedSolomon: remainder, formatBits, versionBits, alignment, dataCodewords });
