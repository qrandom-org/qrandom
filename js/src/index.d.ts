export const ENGINE_VERSION: string;

export interface Check { name: string; state: 'ok' | 'pending' | 'failed'; detail: string; }

export class Report {
  proofId: string;
  checks: Check[];
  readonly ok: boolean;
  readonly pending: boolean;
  readonly failed: boolean;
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
export function verify(proof: string | Proof, options?: FetchOptions & { expect?: unknown }): Promise<Report>;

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
  verify(proof: string | Proof, expect?: unknown): Promise<Report>;
}
