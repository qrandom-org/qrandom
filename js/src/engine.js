// The QRandom mapping engine, version qr-engine/1.
//
// Turns a stream of random bytes into results. Every operation is deterministic given the bytes,
// so a proof (the request plus the bytes it used) can be re-run by anyone. This is the same code
// the QRandom service runs. Plain Numbers only: every value stays below 2^53.
//
// Rules
// - uint(bits): read ceil(bits/8) bytes big-endian, keep the low `bits` bits.
// - below(n): 0 if n == 1 (no bytes); else bits = bit length of n-1; repeat uint(bits) until the
//   value is < n (rejection sampling, no modulo bias).
// - ints: count x (lo + below(hi-lo+1)), or with unique a partial Fisher-Yates over lo..hi.
// - pick: weighted choice; r = below(sum of weights); the first index whose running total exceeds r.
// - dice: for each group [count, sides], count x (1 + below(sides)).
// - batch: run each item in order on the same byte stream.

export const ENGINE_VERSION = 'qr-engine/1';

export class ByteSource {
  constructor(bytes) { this.bytes = bytes; this.used = 0; }
  read(n) {
    if (this.used + n > this.bytes.length) throw new Error('random byte source exhausted');
    const b = this.bytes.slice(this.used, this.used + n);
    this.used += n;
    return b;
  }
  uint(bits) {
    let v = 0;
    for (const x of this.read(Math.ceil(bits / 8))) v = v * 256 + x;
    return v % 2 ** bits;
  }
  below(n) {
    if (n < 1) throw new Error('below(n) needs n >= 1');
    if (n === 1) return 0;
    let bits = 0;
    for (let x = n - 1; x > 0; x = Math.floor(x / 2)) bits++;
    for (;;) {
      const v = this.uint(bits);
      if (v < n) return v;
    }
  }
}

export function run(spec, src) {
  if (spec.op === 'ints') {
    const { lo, hi, count } = spec;
    const span = hi - lo + 1;
    const out = [];
    if (!spec.unique) {
      for (let i = 0; i < count; i++) out.push(lo + src.below(span));
      return out;
    }
    const swapped = new Map();
    for (let i = 0; i < count; i++) {
      const j = i + src.below(span - i);
      const vj = swapped.has(j) ? swapped.get(j) : j;
      const vi = swapped.has(i) ? swapped.get(i) : i;
      swapped.set(j, vi);
      swapped.set(i, vj);
      out.push(lo + vj);
    }
    return out;
  }
  if (spec.op === 'pick') {
    const r = src.below(spec.weights.reduce((a, b) => a + b, 0));
    let acc = 0;
    for (let i = 0; i < spec.weights.length; i++) {
      acc += spec.weights[i];
      if (r < acc) return i;
    }
    throw new Error('unreachable');
  }
  if (spec.op === 'dice') return spec.groups.map(([c, s]) => Array.from({ length: c }, () => 1 + src.below(s)));
  if (spec.op === 'batch') return spec.items.map(it => run(it, src));
  throw new Error(`unknown op: ${spec.op}`);
}

export function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

// Node 18 has Web Crypto but not as a global, so fall back to its module there.
let subtle = globalThis.crypto && globalThis.crypto.subtle;

export async function sha256Hex(bytes) {
  if (!subtle) subtle = (await import('node:crypto')).webcrypto.subtle;
  const d = await subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join('');
}
