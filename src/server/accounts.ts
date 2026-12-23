// Who may have an account: invitations, password links, and the list for the person in charge.
import { randomBytes, randomUUID } from 'node:crypto';
import type { Account, Invite } from '../shared.ts';
import { hashPassword, sha256, type User } from './auth.ts';
import { now, type Db } from './db.ts';
import { InputError } from './store.ts';

const INVITE_DAYS = 14, RESET_DAYS = 2;
interface Row { id: string; label: string; user_id: string | null; created_at: string; expires_at: number; name?: string | null }

export const cleanPassword = (v: unknown): string => {
  if (typeof v !== 'string' || v.length < 10 || v.length > 200) throw new InputError('Das Passwort braucht mindestens 10 Zeichen.');
  return v;
};
export function cleanName(v: unknown): string {
  const name = typeof v === 'string' ? v.normalize('NFC').trim() : '';
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,29}$/u.test(name)) throw new InputError('Der Name braucht 2 bis 30 Zeichen: Buchstaben, Zahlen, Punkt, Strich oder Leerzeichen.');
  return name;
}

/** A link that opens an account, or with `userId` one that sets a new password. The link itself is never stored. */
export function createLink(db: Db, by: User, label: string, userId?: string): string {
  const token = randomBytes(24).toString('base64url');
  // One valid password link per person is enough
  if (userId) db.run('DELETE FROM invites WHERE user_id = ?', userId);
  db.run('INSERT INTO invites (id, token_hash, created_by, label, user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    randomUUID(), sha256(token), by.id, label, userId ?? null, now(), Date.now() + (userId ? RESET_DAYS : INVITE_DAYS) * 864e5);
  return token;
}

export const findLink = (db: Db, token: unknown): Row | undefined => (typeof token !== 'string' || token.length > 100 ? undefined
  : db.get<Row>('SELECT i.*, u.name FROM invites i LEFT JOIN users u ON u.id = i.user_id WHERE i.token_hash = ? AND i.expires_at > ?', sha256(token), Date.now()));

/** Uses up the link and returns the account it opens. */
export async function redeem(db: Db, token: string, body: { name?: unknown; password?: unknown; settings?: string }): Promise<string> {
  const link = findLink(db, token);
  const gone = () => new InputError('Dieser Link gilt nicht mehr. Lass dir einen neuen schicken.');
  if (!link) throw gone();
  const name = link.user_id ? '' : cleanName(body.name), password = await hashPassword(cleanPassword(body.password));
  return db.tx(() => {
    // Hashing took a moment, somebody else may have been faster
    if (!db.run('DELETE FROM invites WHERE id = ?', link.id)) throw gone();
    if (link.user_id) {
      db.run('UPDATE users SET password = ?, must_change = 0 WHERE id = ?', password, link.user_id);
      db.run('DELETE FROM sessions WHERE user_id = ?', link.user_id);
      return link.user_id;
    }
    const wanted = name.toLocaleLowerCase('de');
    if (db.all<{ name: string }>('SELECT name FROM users').some((u) => u.name.toLocaleLowerCase('de') === wanted)) throw new InputError('Diesen Namen gibt es schon. Nimm einen anderen.');
    const id = randomUUID();
    db.run('INSERT INTO users (id, name, password, settings, created_at) VALUES (?, ?, ?, ?, ?)', id, name, password, body.settings ?? '{}', now());
    return id;
  });
}

export function accounts(db: Db): { users: Account[]; invites: Invite[] } {
  db.run('DELETE FROM invites WHERE expires_at < ?', Date.now());
  return {
    users: db.all<{ id: string; name: string; admin: number; created_at: string; items: number }>(
      'SELECT u.id, u.name, u.admin, u.created_at, (SELECT count(*) FROM items i WHERE i.user_id = u.id) AS items FROM users u ORDER BY u.created_at')
      .map((u) => ({ id: u.id, name: u.name, admin: !!u.admin, items: u.items, createdAt: u.created_at })),
    invites: db.all<Row>('SELECT i.*, u.name FROM invites i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.created_at DESC')
      .map((i) => ({ id: i.id, label: i.name ?? i.label, reset: !!i.user_id, expiresAt: new Date(i.expires_at).toISOString() })),
  };
}
