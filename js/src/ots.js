// Reads an OpenTimestamps proof file.
//
// A proof is a chain of small steps (add bytes in front, add bytes behind, hash) that starts at a
// file's SHA-256 fingerprint. A finished proof ends in "Bitcoin block <height>": the value reached
// at that point is the Merkle root that the block's own header carries. A proof that has not
// reached Bitcoin yet ends in the address of a calendar server instead.

const HEAD = [0x00, 0x4f, 0x70, 0x65, 0x6e, 0x54, 0x69, 0x6d, 0x65, 0x73, 0x74, 0x61, 0x6d, 0x70, 0x73, 0x00, 0x00, 0x50, 0x72, 0x6f, 0x6f, 0x66, 0x00, 0xbf, 0x89, 0xe2, 0xe8, 0x84, 0xe8, 0x92, 0x94, 0x01, 0x08];
const BITCOIN = '0588960d73d71901';
const PENDING = '83dfe30d2ef90c8e';
const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
let subtle = globalThis.crypto && globalThis.crypto.subtle;

async function sha(b) {
  if (!subtle) subtle = (await import('node:crypto')).webcrypto.subtle;
  return new Uint8Array(await subtle.digest('SHA-256', b));
}
function cat(a, b) { const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; }
function varuint(b, i) {
  let n = 0, shift = 0;
  for (;;) {
    if (i >= b.length) throw new Error('the timestamp proof is cut short');
    const c = b[i++];
    n += (c & 0x7f) * 2 ** shift;
    shift += 7;
    if (!(c & 0x80)) return [n, i];
  }
}
function varbytes(b, i) {
  const [n, j] = varuint(b, i);
  if (n > 4096 || j + n > b.length) throw new Error('the timestamp proof has a bad length');
  return [b.subarray(j, j + n), j + n];
}

/**
 * Read a proof. Resolves to { digest, bitcoin: [{ height, root }], pending: [url] }.
 * digest is the SHA-256 fingerprint the proof starts from (hex). root is the Merkle root the
 * proof ends in, written the way Bitcoin tools show it.
 */
export async function readTimestamp(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < HEAD.length + 33 || !HEAD.every((v, k) => b[k] === v)) throw new Error('not an OpenTimestamps proof of a SHA-256 fingerprint');
  const digest = b.slice(HEAD.length, HEAD.length + 32);
  const out = { digest: hex(digest), bitcoin: [], pending: [] };
  async function node(msg, i, depth) {
    if (depth > 64) throw new Error('the timestamp proof is nested too deeply');
    for (;;) {
      if (i >= b.length) throw new Error('the timestamp proof is cut short');
      const op = b[i++];
      if (op === 0xff) { i = await node(msg, i, depth + 1); continue; }
      if (op === 0x00) {
        if (i + 8 > b.length) throw new Error('the timestamp proof is cut short');
        const tag = hex(b.subarray(i, i + 8));
        const [payload, j] = varbytes(b, i + 8);
        if (tag === BITCOIN) out.bitcoin.push({ height: varuint(payload, 0)[0], root: hex(msg.slice().reverse()) });
        else if (tag === PENDING) { try { out.pending.push(new TextDecoder().decode(varbytes(payload, 0)[0])); } catch (_) { /* unreadable address */ } }
        return j;
      }
      if (op === 0x08) msg = await sha(msg);
      else if (op === 0xf0 || op === 0xf1) {
        const [arg, j] = varbytes(b, i);
        i = j;
        msg = op === 0xf0 ? cat(msg, arg) : cat(arg, msg);
      } else throw new Error('the timestamp proof uses a step this library does not know');
    }
  }
  const end = await node(digest, HEAD.length + 32, 0);
  if (end !== b.length) throw new Error('the timestamp proof has extra bytes at the end');
  out.bitcoin.sort((x, y) => x.height - y.height);
  return out;
}
