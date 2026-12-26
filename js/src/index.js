// Official JavaScript client for QRandom (https://www.qrandom.org): random results from a
// quantum random number generator, each with a proof anyone can check.

import { fetchProof, SITE, verify } from './verify.js';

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
    let r;
    try {
      r = await this._fetch(`${this.baseUrl}/api/v1/${what}${qs ? '?' + qs : ''}`, { headers: { 'x-api-key': this.apiKey, accept: 'application/json' } });
    } catch (e) {
      throw new QRandomError(0, `could not reach the API: ${e.message}`);
    }
    for (const [prop, name] of [['limit', 'x-ratelimit-limit'], ['remaining', 'x-ratelimit-remaining']]) {
      const v = r.headers.get(name);
      if (v !== null && /^\d+$/.test(v)) this[prop] = Number(v);
    }
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new QRandomError(r.status, body.error || `the API answered ${r.status}`);
    return body;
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
  /** Version 4 UUIDs. */
  uuids(count = 1) { return this._draw('uuids', { count }); }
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
