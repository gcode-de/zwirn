import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { now, type Db } from './db.ts';

const derive = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number; maxmem: number }) => Promise<Buffer>;
const COST = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 2 ** 20 };

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(pw.normalize('NFKC'), salt, 32, COST)).toString('base64')}`;
}
export async function checkPassword(pw: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split('.').map((s) => Buffer.from(s, 'base64'));
  return timingSafeEqual(await derive(pw.normalize('NFKC'), salt, 32, COST), hash);
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const SESSION_DAYS = 90;
export const COOKIE = 'zwirn_session';

export interface User { id: string; name: string; must_change: number; settings: string; ai_key: string | null; admin: number }

export async function createUser(db: Db, name: string, password: string, mustChange = false): Promise<string> {
  const id = randomUUID();
  db.run('INSERT INTO users (id, name, password, must_change, created_at) VALUES (?, ?, ?, ?, ?)', id, name, await hashPassword(password), mustChange ? 1 : 0, now());
  return id;
}

/** First start: creates the owner. Without a given password a random one goes to the log. */
export async function bootstrap(db: Db, name: string, password: string | undefined, log: (msg: string) => void) {
  if (db.get('SELECT 1 FROM users')) return;
  const pw = password ?? randomBytes(9).toString('base64url');
  const id = await createUser(db, name, pw, !password);
  db.run('UPDATE users SET admin = 1 WHERE id = ?', id);
  if (!password) log(`Erster Start. Anmeldung mit Benutzer "${name}" und Einmalpasswort "${pw}". Danach vergibst du ein eigenes.`);
}

let decoy: string | undefined;
export async function login(db: Db, name: string, password: string): Promise<string | undefined> {
  const u = db.get<{ id: string; password: string }>('SELECT id, password FROM users WHERE name = ?', name);
  // Unknown names take as long as known ones
  decoy ??= await hashPassword('decoy');
  const ok = await checkPassword(password, u?.password ?? decoy);
  return u && ok ? startSession(db, u.id) : undefined;
}

export function startSession(db: Db, userId: string): string {
  const token = randomBytes(32).toString('base64url');
  db.run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
  db.run('INSERT INTO sessions VALUES (?, ?, ?)', sha256(token), userId, Date.now() + SESSION_DAYS * 864e5);
  return token;
}

export const userBySession = (db: Db, token: string) =>
  db.get<User>('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?', sha256(token), Date.now());

export function userByApiToken(db: Db, token: string) {
  const u = db.get<User & { token_id: string }>('SELECT u.*, t.id AS token_id FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?', sha256(token));
  if (u) db.run('UPDATE api_tokens SET last_used_at = ? WHERE id = ?', now(), u.token_id);
  return u;
}

/** Slows down password guessing: per address and over all addresses. */
export class LoginGuard {
  private fails: { ip: string; at: number }[] = [];
  blocked(ip: string): boolean {
    this.fails = this.fails.filter((f) => f.at > Date.now() - 15 * 60e3);
    return this.fails.length >= 60 || this.fails.filter((f) => f.ip === ip).length >= 8;
  }
  fail(ip: string) { this.fails.push({ ip, at: Date.now() }); }
  clear(ip: string) { this.fails = this.fails.filter((f) => f.ip !== ip); }
}
