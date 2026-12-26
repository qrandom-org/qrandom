// Secrets built on your own machine: passwords, tokens, framework keys and codes.
//
// Nothing made here is sent anywhere. One call fetches private quantum bytes (no proof, nothing kept),
// they are mixed with randomness from your own machine, and the secret is built locally from the mix.
// Neither source alone decides the result: it is as strong as the stronger of the two.

export const LOWER = 'abcdefghijklmnopqrstuvwxyz';
export const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const DIGITS = '0123456789';
export const SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?';
const DJANGO = 'abcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*(-_=+)';
const BASE62 = DIGITS + UPPER + LOWER;
const CODE_SETS = { safe: '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', alnum: UPPER + DIGITS, letters: UPPER, digits: DIGITS };

const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const b64 = b => btoa(String.fromCharCode(...b));
const b64url = b => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const hexBytes = h => Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16));

// kind: [environment variable, how it is built]
export const SECRET_KINDS = {
  jwt256: ['JWT_SECRET', async m => b64url(await m.read(32))],
  jwt384: ['JWT_SECRET', async m => b64url(await m.read(48))],
  jwt512: ['JWT_SECRET', async m => b64url(await m.read(64))],
  nextauth: ['AUTH_SECRET', async m => b64(await m.read(32))],
  django: ['SECRET_KEY', m => m.text(DJANGO, 50)],
  laravel: ['APP_KEY', async m => 'base64:' + b64(await m.read(32))],
  rails: ['SECRET_KEY_BASE', async m => hex(await m.read(64))],
  flask: ['SECRET_KEY', async m => hex(await m.read(32))],
  express: ['SESSION_SECRET', async m => b64url(await m.read(32))],
  symfony: ['APP_SECRET', async m => hex(await m.read(16))],
};

/** A byte stream keyed by local randomness and fed with quantum bytes: HMAC-SHA256(local, quantum + counter). */
export function mixer(quantum, local) {
  if (quantum.length < 32) throw new Error('need at least 32 quantum bytes');
  const ready = (async () => {
    const C = globalThis.crypto || (await import('node:crypto')).webcrypto;      // Node 18 has no global crypto
    return [C.subtle, await C.subtle.importKey('raw', local || C.getRandomValues(new Uint8Array(32)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])];
  })();
  let n = 0, buf = new Uint8Array(0);
  const m = {
    async read(len) {
      while (buf.length < len) {
        const msg = new Uint8Array(quantum.length + 8);
        msg.set(quantum);
        new DataView(msg.buffer).setBigUint64(quantum.length, BigInt(n++));
        const [subtle, key] = await ready;
        const block = new Uint8Array(await subtle.sign('HMAC', key, msg));
        const joined = new Uint8Array(buf.length + block.length);
        joined.set(buf);
        joined.set(block, buf.length);
        buf = joined;
      }
      const out = buf.slice(0, len);
      buf = buf.slice(len);
      return out;
    },
    /** A whole number from 0 to k - 1, every value equally likely (k up to 65,536). */
    async below(k) {
      if (!(k >= 1 && k <= 65536)) throw new Error('k must be 1 to 65,536');
      const size = k <= 256 ? 1 : 2, top = 256 ** size - (256 ** size) % k;
      for (;;) {
        const b = await m.read(size), v = size === 1 ? b[0] : b[0] * 256 + b[1];
        if (v < top) return v % k;
      }
    },
    async text(chars, length) {
      let s = '';
      for (let i = 0; i < length; i++) s += chars[await m.below(chars.length)];
      return s;
    },
  };
  return m;
}

export async function password(m, { length = 20, lower = true, upper = true, digits = true, symbols = true, exclude = '' } = {}) {
  const sets = [[lower, LOWER], [upper, UPPER], [digits, DIGITS], [symbols, SYMBOLS]].filter(([on]) => on)
    .map(([, s]) => [...s].filter(c => !exclude.includes(c)).join('')).filter(Boolean);
  if (!sets.length) throw new Error('switch on at least one kind of character');
  if (!(length >= sets.length && length <= 256)) throw new Error(`length must be ${sets.length} to 256`);
  const chars = sets.join('');
  for (;;) {                            // drawn again until every chosen kind is present: all such passwords stay equally likely
    const p = await m.text(chars, length);
    if (sets.every(s => [...p].some(c => s.includes(c)))) return p;
  }
}

export async function token(m, { bytes = 32, format = 'hex', prefix = '' } = {}) {
  if (!(bytes >= 16 && bytes <= 1024)) throw new Error('bytes must be 16 to 1,024');
  if (format === 'hex') return prefix + hex(await m.read(bytes));
  if (format === 'base64url') return prefix + b64url(await m.read(bytes));
  if (format === 'base62') return prefix + await m.text(BASE62, Math.ceil(bytes * 8 * 1000 / 5954));   // as many characters as hold the same number of bits
  throw new Error('format must be hex, base64url or base62');
}

export async function secretKey(m, kind = 'django') {
  if (!Object.hasOwn(SECRET_KINDS, kind)) throw new Error('kind must be one of: ' + Object.keys(SECRET_KINDS).join(', '));
  return SECRET_KINDS[kind][1](m);
}

export async function codes(m, { count = 10, length = 12, group = 4, chars = 'safe', prefix = '' } = {}) {
  chars = [...new Set(CODE_SETS[chars] || chars)].join('');
  if (chars.length < 2) throw new Error('chars must hold at least 2 different characters');
  if (!(count >= 1 && count <= 10000) || !(length >= 4 && length <= 64)) throw new Error('count must be 1 to 10,000 and length 4 to 64');
  if (chars.length ** length < count * 1000) throw new Error('these codes are too short for that many: a guess would hit one too often');
  const seen = new Set(), out = [];
  while (out.length < count) {
    const c = await m.text(chars, length);
    if (seen.has(c)) continue;
    seen.add(c);
    out.push(prefix + (group ? c.match(new RegExp(`.{1,${group}}`, 'g')).join('-') : c));
  }
  return out;
}
