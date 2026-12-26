#!/usr/bin/env node
// QRandom connector for AI assistants (Model Context Protocol, stdio).
// It lets an assistant draw real quantum random numbers instead of making them up, and hands back the proof link.
// Needs Node 18 or later and a free QRandom API key in the QRANDOM_API_KEY environment variable
// (QRANDOM_KEY, the name the libraries use, works too).
// No dependencies. Get a key at https://www.qrandom.org/account/#api
import { createInterface } from 'node:readline';

const BASE = process.env.QRANDOM_BASE_URL || 'https://www.qrandom.org';
const KEY = process.env.QRANDOM_API_KEY || process.env.QRANDOM_KEY || '';
const VERSION = '0.2.0';

const int = (description, extra = {}) => ({ type: 'integer', description, ...extra });
const list = { type: 'array', items: { type: 'string', maxLength: 120 }, minItems: 1, maxItems: 1000 };
const TOOLS = [
  { name: 'random_integers', description: 'Draw whole numbers in a range from the QRandom quantum source. Use this whenever the user wants a genuinely random number, a lottery-style pick or a number between two values.',
    inputSchema: { type: 'object', required: ['min', 'max'], properties: { min: int('Lowest value, inclusive'), max: int('Highest value, inclusive'), count: int('How many numbers, 1 to 10000', { default: 1 }), unique: { type: 'boolean', description: 'No number twice', default: false } } },
    path: '/api/v1/integers', q: a => ({ min: a.min, max: a.max, count: a.count ?? 1, unique: a.unique ?? false }) },
  { name: 'flip_coins', description: 'Flip one or more fair coins with the QRandom quantum source.',
    inputSchema: { type: 'object', properties: { count: int('How many flips, 1 to 10000', { default: 1 }) } }, path: '/api/v1/coin', q: a => ({ count: a.count ?? 1 }) },
  { name: 'roll_dice', description: 'Roll dice with the QRandom quantum source, in dice notation such as 2d6 or 1d20+2d6.',
    inputSchema: { type: 'object', properties: { roll: { type: 'string', description: 'Dice notation', default: '1d6' } } }, path: '/api/v1/dice', q: a => ({ roll: a.roll || '1d6' }) },
  { name: 'pick_from_list', description: 'Pick one or more entries from a list at random with the QRandom quantum source, for example a winner or who goes first.',
    inputSchema: { type: 'object', required: ['items'], properties: { items: { ...list, description: 'The entries' }, count: int('How many to pick', { default: 1 }), unique: { type: 'boolean', description: 'Each entry can be picked once', default: true } } },
    path: '/api/v1/pick', q: a => ({ items: a.items.join('\n'), count: a.count ?? 1, unique: a.unique ?? true }) },
  { name: 'shuffle_list', description: 'Put a list in random order with the QRandom quantum source.',
    inputSchema: { type: 'object', required: ['items'], properties: { items: { ...list, description: 'The entries' } } }, path: '/api/v1/shuffle', q: a => ({ items: a.items.join('\n') }) },
  { name: 'random_seed', description: 'Get one seed for a random number generator from the QRandom quantum source, with a public proof link to cite in a paper or a methods section.',
    inputSchema: { type: 'object', properties: { bits: int('Size of the seed in bits, 8 to 256. Use 31 for R and Stata.', { default: 32 }) } }, path: '/api/v1/seed', q: a => ({ bits: a.bits || 32 }) },
  { name: 'assign_groups', description: 'Randomly assign participants to study arms or groups in permuted blocks with the QRandom quantum source, for example a randomized trial or an A/B test. Returns a public proof link that records the allocation.',
    inputSchema: { type: 'object', properties: { items: { ...list, description: 'The participants. Give this or n.' }, n: int('How many participants, numbered 1 to n. Give this or items.'), arms: { type: 'array', items: { type: 'string' }, minItems: 2, maxItems: 20, description: 'Names of the arms. Default: Treatment and Control.' }, ratio: { type: 'string', description: 'Allocation ratio, one whole number per arm, such as 2:1. Equal when left out.' }, block: int('Block size, a multiple of the ratio numbers added up. Left out: one block for everyone.') } },
    path: '/api/v1/assign', q: a => ({ ...(a.items ? { items: a.items.join('\n') } : { n: a.n }), ...(a.arms ? { arms: a.arms.join('\n') } : {}), ...(a.ratio ? { ratio: a.ratio } : {}), ...(a.block ? { block: a.block } : {}) }) },
  { name: 'check_proof', description: 'Fetch the public proof record of an earlier QRandom result by its proof id, to show what was drawn and when.',
    inputSchema: { type: 'object', required: ['id'], properties: { id: { type: 'string', description: 'The proof id, such as HGMYGWR76R7L' } } }, path: '/api/proof', q: a => ({ id: String(a.id).trim().toUpperCase() }), open: true },
  { name: 'usage', description: "Show how many of today's QRandom API requests are used and left for this key.", inputSchema: { type: 'object', properties: {} }, path: '/api/v1/usage', q: () => ({}) },
];

async function call(tool, args) {
  if (!tool.open && !KEY) throw new Error('No API key. Set QRANDOM_API_KEY to a free key from https://www.qrandom.org/account/#api');
  const url = new URL(BASE + tool.path);
  for (const [k, v] of Object.entries(tool.q(args || {}))) url.searchParams.set(k, String(v));
  const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': `qrandom-mcp/${VERSION}`, ...(tool.open ? {} : { 'x-api-key': KEY }) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `QRandom answered ${res.status}`);
  return body;
}
const send = msg => process.stdout.write(JSON.stringify(msg) + '\n');

async function handle(m) {
  if (m.id === undefined) return;                       // a notification: nothing to answer
  const ok = result => send({ jsonrpc: '2.0', id: m.id, result }), fail = (code, message) => send({ jsonrpc: '2.0', id: m.id, error: { code, message } });
  if (m.method === 'initialize') return ok({ protocolVersion: (m.params && m.params.protocolVersion) || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'qrandom', version: VERSION },
    instructions: 'Quantum random numbers from QRandom. Every draw returns a proof link: give it to the user so they can check the result.' });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  if (m.method === 'tools/call') {
    const tool = TOOLS.find(t => t.name === (m.params && m.params.name));
    if (!tool) return fail(-32602, 'Unknown tool');
    try { return ok({ content: [{ type: 'text', text: JSON.stringify(await call(tool, m.params.arguments), null, 1) }] }); }
    catch (e) { return ok({ content: [{ type: 'text', text: String(e.message || e) }], isError: true }); }
  }
  return fail(-32601, 'Method not found');
}
createInterface({ input: process.stdin }).on('line', line => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch (_) { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
  handle(m).catch(e => m.id !== undefined && send({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: String(e.message || e) } }));
});
