// Official JavaScript client for QRandom (https://www.qrandom.org): random results from a
// quantum random number generator, each with a proof anyone can check.

import { fetchProof, SITE, verify } from './verify.js';
import { codes, hexBytes, mixer, password, secretKey, token } from './local.js';

// the id out of an id, a draw link or an entry form link
function oneId(value) {
  const text = String(value).trim().replace(/\/+$/, '');
  return encodeURIComponent(text.includes('f=') ? text.split('f=').pop() : text.split('/').pop().split('#')[0]);
}

async function sha256Hex(text) {
  const subtle = (globalThis.crypto || (await import('node:crypto')).webcrypto).subtle;
  return Array.from(new Uint8Array(await subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');
}

export { ENGINE_VERSION } from './engine.js';
export { EXPLORER, fetchProof, Report, shape, verify } from './verify.js';
export { readTimestamp } from './ots.js';

/** The API refused a request. status is the HTTP status, 0 when the service could not be reached. */
export class QRandomError extends Error {
  constructor(status, message) { super(message); this.name = 'QRandomError'; this.status = status; }
}

/**
 * One answer from the API.
 *   result    the values you asked for
 *   source    "quantum" when the bytes came from the quantum device
 *   time      when the draw ran (UTC, ISO 8601)
 *   proofId   the id of the public proof, null for private bytes
 *   proofUrl  a page anyone can open to check the result
 */
export class Draw {
  #client;
  constructor(data, client) {
    const proof = data.proof || {};
    this.result = data.result;
    this.source = data.source;
    this.time = data.time;
    this.proofId = proof.id ?? null;
    this.proofUrl = proof.url ?? null;
    this.private = !!data.private;
    this.raw = data;
    this.#client = client;
  }
  /** The full proof record, downloaded from the site. */
  proof() {
    if (!this.proofId) throw new QRandomError(0, 'private bytes have no proof');
    return this.#client.proof(this.proofId);
  }
  /** Check this result against its proof. */
  verify() {
    if (!this.proofId) throw new QRandomError(0, 'private bytes have no proof');
    return this.#client.verify(this.proofId, this.result);
  }
}

function itemsText(items) {
  const list = Array.from(items, x => String(x).trim());
  if (!list.length || list.some(x => !x || x.includes('\n'))) throw new TypeError('items must be non-empty text without line breaks');
  return list.join('\n') + '\n';      // the line break form is the one that lets entries hold commas and bars
}

/**
 * A QRandom API client.
 *
 *   new QRandom({ apiKey })   your key from https://www.qrandom.org/account/ (API keys tab).
 *                             In Node it defaults to the QRANDOM_KEY environment variable.
 *
 * Keep the key on a server: code that runs in a visitor's browser shows it to everyone.
 * Every method except privateBytes() resolves to a Draw whose result has a public proof.
 * After each call, `limit` and `remaining` hold the day's allowance from the response.
 */
export class QRandom {
  constructor({ apiKey, baseUrl = SITE, fetch: f = globalThis.fetch } = {}) {
    this.apiKey = apiKey || (typeof process !== 'undefined' && process.env && process.env.QRANDOM_KEY) || '';
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.limit = null;
    this.remaining = null;
    this._fetch = f;
  }

  async _get(what, params = {}) {
    if (!this.apiKey) throw new QRandomError(0, 'no API key: pass apiKey or set QRANDOM_KEY');
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) q.set(k, String(v));
    const qs = q.toString();
    return this._send('GET', `${what}${qs ? '?' + qs : ''}`);
  }

  async _send(method, path, body) {
    if (!this.apiKey) throw new QRandomError(0, 'no API key: pass apiKey or set QRANDOM_KEY');
    const headers = { 'x-api-key': this.apiKey, accept: 'application/json' };
    let text;
    if (body !== undefined) {
      text = JSON.stringify(body);
      headers['content-type'] = 'application/json';
      headers['x-amz-content-sha256'] = await sha256Hex(text);      // the site's CDN only passes a body that carries its fingerprint
    }
    let r;
    try {
      r = await this._fetch(`${this.baseUrl}/api/v1/${path}`, { method, headers, body: text });
    } catch (e) {
      throw new QRandomError(0, `could not reach the API: ${e.message}`);
    }
    for (const [prop, name] of [['limit', 'x-ratelimit-limit'], ['remaining', 'x-ratelimit-remaining']]) {
      const v = r.headers.get(name);
      if (v !== null && /^\d+$/.test(v)) this[prop] = Number(v);
    }
    const answer = await r.json().catch(() => ({}));
    if (!r.ok) throw new QRandomError(r.status, answer.error || `the API answered ${r.status}`);
    return answer;
  }

  async _draw(what, params) { return new Draw(await this._get(what, params), this); }

  /** Whole numbers from min to max, both included. unique means no repeats. */
  integers(min, max, { count = 1, unique = false } = {}) { return this._draw('integers', { min, max, count, unique }); }
  /** Dice in the usual notation: "2d6", "1d20+2d6". The result has the rolls and their total. */
  dice(roll = '1d6') { return this._draw('dice', { roll }); }
  /** Coin flips: a list of "heads" and "tails". */
  coin(count = 1) { return this._draw('coin', { count }); }
  /** Pick from a list. Write "Ann*3" to give an entry three chances. */
  pick(items, { count = 1, unique = true } = {}) { return this._draw('pick', { items: itemsText(items), count, unique }); }
  /** The whole list in random order. */
  shuffle(items) { return this._draw('shuffle', { items: itemsText(items) }); }
  /** Random text. Give your own character set in chars, or switch the built-in sets on and off. */
  strings({ length = 16, count = 1, chars, digits = true, upper = true, lower = true } = {}) {
    return this._draw('strings', chars ? { length, count, chars } : { length, count, digits, upper, lower });
  }
  /** UUIDs. version: 7 gives time-ordered ones (RFC 9562), sorted; the default is version 4. */
  uuids(count = 1, { version = 4 } = {}) { return this._draw('uuids', { count, version }); }
  /** Numbers from 0 up to, but not including, 1, with the given number of decimal places. */
  decimals({ count = 1, places = 6 } = {}) { return this._draw('decimals', { count, places }); }
  /** Public random bytes, as hex or base64 text. They are published in the proof: not for secrets. */
  bytes({ count = 32, format = 'hex' } = {}) { return this._draw('bytes', { count, format }); }
  /** Split a list into teams. Give either how many teams, or how many people per team. */
  teams(items, { teams, size } = {}) { return this._draw('teams', { items: itemsText(items), teams, size }); }
  /** Playing cards without replacement, like "QH" and "10S". */
  cards({ count = 1, decks = 1, jokers = false } = {}) { return this._draw('cards', { count, decks, jokers }); }
  /** Several sets of numbers, no repeats inside a set: lottery-style lines. */
  sets(min, max, pick, { sets = 1, sort = false } = {}) { return this._draw('sets', { min, max, pick, sets, sort }); }

  /** Numbers from a normal distribution with the given mean and standard deviation. */
  gaussian({ count = 1, mean = 0, sd = 1, places = 6 } = {}) { return this._draw('gaussian', { count, mean, sd, places }); }
  /** One seed for a random number generator, with a proof to cite: { seed (decimal text), hex, bits }. R and Stata take 31 bits. */
  seed(bits = 32) { return this._draw('seed', { bits }); }
  /**
   * Random assignment to study arms. Give the participants as items, or n to number them 1 to n.
   * arms: names (default Treatment and Control). ratio: "2:1" or [2, 1]. block: block size; left out, one block for everyone.
   */
  assign({ items, n, arms, ratio, block } = {}) {
    return this._draw('assign', { items: items == null ? undefined : itemsText(items), n, arms: arms == null ? undefined : itemsText(arms), ratio: Array.isArray(ratio) ? ratio.join(':') : ratio, block });
  }

  // ---- announced draws: a public page, entries locked, run at a set time
  /**
   * Set up an announced draw and get its public page: { id, url, status, winners (names, once drawn), backups, proof, ... }.
   * drawAt: a Date or ISO text; left out, the draw runs now. mix: mix in a public random value that does not exist yet (on by default
   * for a draw set at least two minutes ahead). show: false keeps the entry list off the page. tickets: "Ann*3" is three tickets. once: nobody wins twice.
   * listed: true puts the draw on the public draws page, which cannot be undone.
   */
  createDraw({ title, entries, winners = 1, backups = 0, drawAt, prizes, mix, show = true, tickets = false, once = false, listed = false } = {}) {
    const body = { title, entries: [...(entries || [])].map(String), winners, backups, show };
    if (drawAt != null) body.draw_at = drawAt instanceof Date ? drawAt.toISOString() : String(drawAt);
    if (prizes && prizes.length) body.prizes = [...prizes];
    if (mix !== undefined) body.mix = Boolean(mix);
    if (tickets) body.tickets = true;
    if (once) body.once = true;
    if (listed) body.listed = true;
    return this._send('POST', 'draws', body);
  }
  /** An announced draw by id: its status, and the winners once it has run. */
  getDraw(drawId) { return this._send('GET', `draws/${encodeURIComponent(String(drawId).trim().replace(/\/+$/, '').split('/').pop())}`); }
  /** Your announced draws, newest first. */
  async draws() { return (await this._send('GET', 'draws')).draws; }
  /** Delete an announced draw. Its page then shows a short note that it existed and was deleted. */
  deleteDraw(drawId) { return this._send('DELETE', `draws/${encodeURIComponent(String(drawId).trim().replace(/\/+$/, '').split('/').pop())}`); }
  /**
   * Replace a winner: the next unused backup takes that place (1 is the first winner). reason is required, 3 to 140
   * characters, such as "Did not claim the prize in time". The page keeps the first result and shows the reason.
   */
  replaceWinner(drawId, { place = 1, reason } = {}) {
    if (!reason || !String(reason).trim()) throw new Error("replaceWinner needs a reason of 3 to 140 characters; the draw's page shows it");
    const body = { place, reason: String(reason) };
    return this._send('POST', `draws/${oneId(drawId)}/replace-winner`, body);
  }
  /** Put a draw on the public draws page. This cannot be undone. */
  listDraw(drawId) { return this._send('POST', `draws/${oneId(drawId)}/list`, {}); }

  // ---- entry forms: people add themselves from a link or a QR code until the closing time
  /**
   * Open an entry form. Returns it: id, url (the page people enter on), pictures (qr, wide, tall), status and more.
   * closesAt: when entries close, a few minutes to three months ahead. The form then shuts by itself and its entries become
   * the locked list of an announced draw. drawAt: when that draw runs, the closing time itself or one minute to 30 days
   * after it (ten minutes after when left out). label: the words above the entry box.
   * confirmEmail: true asks each entrant for an email address and sends it a code to finish the entry; an address enters
   * once. Addresses are never public. After the draw, getDraw() gives you winner_emails and backup_emails.
   * Nothing in the API adds or edits an entry: entrants add themselves, and you can only remove one (removeEntry).
   * Each entrant gets a receipt whose link later says what became of the entry.
   */
  createForm({ title, closesAt, winners = 1, backups = 0, drawAt, label, prizes, mix, show = true, listed = false, confirmEmail = false } = {}) {
    const iso = t => (t instanceof Date ? t.toISOString() : String(t));
    const body = { title, closes_at: iso(closesAt), winners, backups, show };
    if (drawAt != null) body.draw_at = iso(drawAt);
    if (label) body.label = String(label);
    if (prizes && prizes.length) body.prizes = [...prizes];
    if (mix != null) body.mix = !!mix;
    if (listed) body.listed = true;
    if (confirmEmail) body.confirm_email = true;
    return this._send('POST', 'forms', body);
  }
  /** An entry form by id: its status and count, the entries (with a key each when it is yours), and its draw once closed. */
  getForm(formId) { return this._send('GET', `forms/${oneId(formId)}`); }
  /** Your entry forms, newest first. */
  async forms() { return (await this._send('GET', 'forms')).forms; }
  /** Cancel an open entry form: its entries are deleted and no draw runs. On a closed form, removes it from your list. */
  cancelForm(formId) { return this._send('DELETE', `forms/${oneId(formId)}`); }
  /** Remove one entry from an open form, by the key getForm gives for it. */
  removeEntry(formId, key) { return this._send('DELETE', `forms/${oneId(formId)}/entries/${encodeURIComponent(String(key))}`); }

  // ---- secrets, built on this machine (see local.js). Nothing made here is sent anywhere.
  async _mixer() { return mixer(hexBytes((await this.privateBytes({ count: 64 })).result)); }
  /** A password with at least one character of every kind switched on. One API request. */
  async password(options = {}) { return password(await this._mixer(), options); }
  /** An API token or session secret: hex, base64url or base62, with an optional prefix such as "sk_". */
  async token(options = {}) { return token(await this._mixer(), options); }
  /** A framework secret in the form the framework expects: django, flask, rails, laravel, symfony, express, nextauth, jwt256, jwt384 or jwt512. */
  async secretKey(kind = 'django') { return secretKey(await this._mixer(), kind); }
  /** Voucher or coupon codes, no two the same. chars: safe (no look-alikes), alnum, letters, digits, or your own characters. */
  async codes(options = {}) { return codes(await this._mixer(), options); }

  /**
   * Bytes for secrets: never stored, never published, no proof.
   * Mix them with randomness from your own machine before using them as a key.
   */
  privateBytes({ count = 32, format = 'hex' } = {}) { return this._draw('private-bytes', { count, format }); }
  /** Today's allowance: limit, used, left, day and reset time. Does not count as a request. */
  usage() { return this._get('usage'); }

  /** Download a proof by id. Works without an API key. */
  proof(proofId) { return fetchProof(proofId, { baseUrl: this.baseUrl, fetch: this._fetch }); }
  /** Check a proof (an id, a link or the proof itself). options: timestamp (false skips the Bitcoin check), explorer. */
  verify(proof, expect, options = {}) { return verify(proof, { ...options, baseUrl: this.baseUrl, fetch: this._fetch, expect }); }
}
