export const ENGINE_VERSION: string;

export interface Check { name: string; state: 'ok' | 'pending' | 'failed' | 'waiting'; detail: string; }

export class Report {
  proofId: string;
  checks: Check[];
  readonly ok: boolean;
  readonly pending: boolean;
  readonly failed: boolean;
  /** True when a check (the Bitcoin timestamp, or the link from the next batch) is listed but could not be confirmed yet. It is not counted. */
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
  /** false skips the check that the next batch carries the fingerprint of this batch's lock-in record. */
  chain?: boolean;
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

export type SecretKind = 'django' | 'flask' | 'rails' | 'laravel' | 'symfony' | 'express' | 'nextauth' | 'jwt256' | 'jwt384' | 'jwt512';
/** Links to pictures that carry a QR code to the page: the bare code, a wide picture (1200 x 630) and a tall one (1080 x 1920). */
export interface ScanPictures { qr: string; wide: string; tall: string; card?: string }

/** An entry form: a page where people add themselves until the closing time, when it becomes an announced draw. */
export interface EntryForm {
  id: string; url: string; status: 'open' | 'closed' | 'cancelled'; title: string; label: string; entry_count: number;
  closes_at: string; draw_at: string; winner_count: number; backup_count: number; prizes: string[]; mixed: boolean;
  entries_shown: boolean; listed: boolean; confirm_email: boolean; created: string; draw: { id: string; url: string } | null; note: string | null;
  pictures: ScanPictures; entries?: { key?: string; entry: string }[];
}

export interface AnnouncedDraw {
  id: string; url: string; status: 'scheduled' | 'drawn' | 'deleted'; title: string | null; entry_count: number; entries_sha256: string;
  winner_count: number; backup_count: number; created: string; draw_at: string; drawn_at: string | null; mixed: boolean; entries_shown: boolean; listed: boolean;
  winners: string[] | null; backups: string[] | null; winner_emails?: (string | null)[]; backup_emails?: (string | null)[]; prizes?: string[]; proof: { id: string; url: string; json: string } | null;
  certificate: string | null; pictures: ScanPictures; form?: string; replaced?: { place: number; at: string; reason: string | null }[];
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
  uuids(count?: number, options?: { version?: 4 | 7 }): Promise<Draw<string[]>>;
  decimals(options?: { count?: number; places?: number }): Promise<Draw<number[]>>;
  bytes(options?: { count?: number; format?: ByteFormat }): Promise<Draw<string>>;
  teams(items: Iterable<string>, options?: { teams?: number; size?: number }): Promise<Draw<{ teams: string[][] }>>;
  cards(options?: { count?: number; decks?: number; jokers?: boolean }): Promise<Draw<string[]>>;
  sets(min: number, max: number, pick: number, options?: { sets?: number; sort?: boolean }): Promise<Draw<number[][]>>;
  gaussian(options?: { count?: number; mean?: number; sd?: number; places?: number }): Promise<Draw<number[]>>;
  seed(bits?: number): Promise<Draw<{ seed: string; hex: string; bits: number }>>;
  assign(options: { items?: Iterable<string>; n?: number; arms?: Iterable<string>; ratio?: string | number[]; block?: number }): Promise<Draw<{ assignments: [string | number, string][]; counts: Record<string, number> }>>;
  createDraw(options: { title: string; entries: Iterable<string>; winners?: number; backups?: number; drawAt?: Date | string; prizes?: string[]; mix?: boolean; show?: boolean; tickets?: boolean; once?: boolean; listed?: boolean }): Promise<AnnouncedDraw>;
  getDraw(drawId: string): Promise<AnnouncedDraw>;
  draws(): Promise<AnnouncedDraw[]>;
  deleteDraw(drawId: string): Promise<AnnouncedDraw>;
  replaceWinner(drawId: string, options: { place?: number; reason: string }): Promise<AnnouncedDraw>;
  listDraw(drawId: string): Promise<AnnouncedDraw>;
  createForm(options: { title: string; closesAt: Date | string; winners?: number; backups?: number; drawAt?: Date | string; label?: string; prizes?: string[]; mix?: boolean; show?: boolean; listed?: boolean; confirmEmail?: boolean }): Promise<EntryForm>;
  getForm(formId: string): Promise<EntryForm>;
  forms(): Promise<EntryForm[]>;
  cancelForm(formId: string): Promise<EntryForm>;
  removeEntry(formId: string, key: string): Promise<EntryForm>;
  /** Built on this machine from private bytes mixed with local randomness. Never sent anywhere. */
  password(options?: { length?: number; lower?: boolean; upper?: boolean; digits?: boolean; symbols?: boolean; exclude?: string }): Promise<string>;
  token(options?: { bytes?: number; format?: 'hex' | 'base64url' | 'base62'; prefix?: string }): Promise<string>;
  secretKey(kind?: SecretKind): Promise<string>;
  codes(options?: { count?: number; length?: number; group?: number; chars?: string; prefix?: string }): Promise<string[]>;
  privateBytes(options?: { count?: number; format?: ByteFormat }): Promise<Draw<string>>;
  usage(): Promise<Usage>;
  proof(proofId: string): Promise<Proof>;
  verify(proof: string | Proof, expect?: unknown, options?: Pick<VerifyOptions, 'timestamp' | 'explorer' | 'chain'>): Promise<Report>;
}
