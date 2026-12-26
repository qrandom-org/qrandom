export const ENGINE_VERSION: string;

export interface Check { name: string; state: 'ok' | 'pending' | 'failed' | 'waiting'; detail: string; }

export class Report {
  proofId: string;
  checks: Check[];
  readonly ok: boolean;
  readonly pending: boolean;
  readonly failed: boolean;
  /** True when a check (the Bitcoin timestamp) is listed but could not be confirmed yet. It is not counted. */
  readonly waiting: boolean;
  /** The checks that decide the state: every check that is not waiting. */
  readonly counted: Check[];
  readonly state: 'ok' | 'pending' | 'failed';
  toString(): string;
}

export interface Proof {
  id: string; v: number; engine: string; time: string; tool: string; source: string;
  spec: Record<string, unknown>; labels: string[] | null; ctx: Record<string, unknown> | null; result: unknown;
  bytes_hex: string; bytes_sha256: string;
  segments: { seq: number; offset: number; length: number; batch: string; block_sha256: string }[];
  keep_days?: number;
}

export interface FetchOptions { baseUrl?: string; fetch?: typeof fetch; }

export function fetchProof(proofId: string, options?: FetchOptions): Promise<Proof>;
export function shape(proof: Proof): unknown | null;
export interface VerifyOptions extends FetchOptions {
  expect?: unknown;
  /** false skips the Bitcoin timestamp check, the only one that contacts a server other than the site. */
  timestamp?: boolean;
  /** The Bitcoin block explorer to ask (an Esplora-style API). Default: https://mempool.space */
  explorer?: string;
}
export const EXPLORER: string;
export function readTimestamp(bytes: Uint8Array | ArrayBuffer): Promise<{ digest: string; bitcoin: { height: number; root: string }[]; pending: string[] }>;
export function verify(proof: string | Proof, options?: VerifyOptions): Promise<Report>;

export class QRandomError extends Error { status: number; constructor(status: number, message: string); }

export class Draw<T = unknown> {
  result: T;
  source: string;
  time: string;
  proofId: string | null;
  proofUrl: string | null;
  private: boolean;
  raw: Record<string, unknown>;
  proof(): Promise<Proof>;
  verify(): Promise<Report>;
}

export interface Usage { limit: number; used: number; left: number; day: string; resets: string; }
export type ByteFormat = 'hex' | 'base64';

export class QRandom {
  constructor(options?: { apiKey?: string; baseUrl?: string; fetch?: typeof fetch });
  apiKey: string;
  baseUrl: string;
  limit: number | null;
  remaining: number | null;
  integers(min: number, max: number, options?: { count?: number; unique?: boolean }): Promise<Draw<number[]>>;
  dice(roll?: string): Promise<Draw<{ rolls: number[][]; total: number }>>;
  coin(count?: number): Promise<Draw<('heads' | 'tails')[]>>;
  pick(items: Iterable<string>, options?: { count?: number; unique?: boolean }): Promise<Draw<string[]>>;
  shuffle(items: Iterable<string>): Promise<Draw<string[]>>;
  strings(options?: { length?: number; count?: number; chars?: string; digits?: boolean; upper?: boolean; lower?: boolean }): Promise<Draw<string[]>>;
  uuids(count?: number): Promise<Draw<string[]>>;
  decimals(options?: { count?: number; places?: number }): Promise<Draw<number[]>>;
  bytes(options?: { count?: number; format?: ByteFormat }): Promise<Draw<string>>;
  teams(items: Iterable<string>, options?: { teams?: number; size?: number }): Promise<Draw<{ teams: string[][] }>>;
  cards(options?: { count?: number; decks?: number; jokers?: boolean }): Promise<Draw<string[]>>;
  sets(min: number, max: number, pick: number, options?: { sets?: number; sort?: boolean }): Promise<Draw<number[][]>>;
  privateBytes(options?: { count?: number; format?: ByteFormat }): Promise<Draw<string>>;
  usage(): Promise<Usage>;
  proof(proofId: string): Promise<Proof>;
  verify(proof: string | Proof, expect?: unknown, options?: Pick<VerifyOptions, 'timestamp' | 'explorer'>): Promise<Report>;
}
