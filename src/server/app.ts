import { createReadStream, existsSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { cleanIds, cleanTrip, DEFAULT_SETTINGS, patchSettings, type ImageUse, type InviteInfo, type Settings, type State } from '../shared.ts';
import { accounts, createLink, findLink, redeem } from './accounts.ts';
import { AiError } from './ai.ts';
import { checkPassword, COOKIE, hashPassword, login, LoginGuard, SESSION_DAYS, sha256, startSession, userByApiToken, userBySession, type User } from './auth.ts';
import { config } from './config.ts';
import { now, type Db } from './db.ts';
import { fetchImage, FetchError } from './fetch-safe.ts';
import { handleMcp } from './mcp.ts';
import { InputError, type Store } from './store.ts';
import { findPlaces, forecast } from './weather.ts';

declare module 'fastify' {
  interface FastifyRequest { user: User; viaToken: boolean }
}

const MAX_FILE = 25 * 2 ** 20;
const isUserError = (e: unknown): boolean => e instanceof InputError || e instanceof FetchError || e instanceof AiError;

export async function buildApp(db: Db, store: Store, opts: { webDir?: string; logger?: boolean } = {}) {
  // Runs behind Caddy, which sets the forwarded headers
  const app = fastify({ trustProxy: true, bodyLimit: 40 * 2 ** 20, logger: opts.logger ? { level: 'warn' } : false });
  const guard = new LoginGuard();
  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, { limits: { fileSize: MAX_FILE, files: 40, fields: 5 } });

  app.addHook('onSend', async (_req, reply) => {
    reply.headers({
      'content-security-policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
    });
  });
  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, _req, reply) => {
    if (isUserError(err)) return reply.code(422).send({ error: err.message });
    if (err.code === 'FST_REQ_FILE_TOO_LARGE') return reply.code(413).send({ error: 'Ein Foto darf höchstens 25 MB groß sein.' });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: 'Die Anfrage war nicht gültig.' });
    console.error(err);
    return reply.code(500).send({ error: 'Da ist etwas schiefgelaufen. Versuch es noch einmal.' });
  });

  app.get('/healthz', async () => { db.get('SELECT 1'); return { ok: true, revision: config.revision }; });

  // ---------- Sign-in ----------

  app.decorateRequest('user', null as unknown as User);
  app.decorateRequest('viaToken', false);
  const deny = (reply: FastifyReply) => reply.code(401).send({ error: 'Bitte melde dich an.' });
  // A custom header cannot be sent from other sites without a preflight, which this server never grants
  const sameSite = (req: FastifyRequest) => req.method === 'GET' || req.headers['x-zwirn'] === '1';

  const setCookie = (req: FastifyRequest, reply: FastifyReply, token: string) =>
    reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: req.protocol === 'https', maxAge: SESSION_DAYS * 86400 });

  app.post<{ Body: { name?: unknown; password?: unknown } }>('/api/login', async (req, reply) => {
    if (!sameSite(req)) return deny(reply);
    if (guard.blocked(req.ip)) return reply.code(429).send({ error: 'Zu viele Versuche. Warte eine Viertelstunde.' });
    const { name, password } = req.body ?? {};
    const token = typeof name === 'string' && typeof password === 'string' && password.length <= 200 ? await login(db, name.trim(), password) : undefined;
    if (!token) {
      guard.fail(req.ip);
      return reply.code(401).send({ error: 'Benutzer oder Passwort stimmt nicht.' });
    }
    guard.clear(req.ip);
    setCookie(req, reply, token);
    return { ok: true };
  });

  // ---------- Links for new accounts and new passwords ----------

  app.post<{ Body: { token?: unknown } }>('/api/invite', async (req, reply) => {
    if (!sameSite(req)) return deny(reply);
    if (guard.blocked(req.ip)) return reply.code(429).send({ error: 'Zu viele Versuche. Warte eine Viertelstunde.' });
    const link = findLink(db, req.body?.token);
    if (!link) { guard.fail(req.ip); return reply.code(404).send({ error: 'Dieser Link gilt nicht mehr. Lass dir einen neuen schicken.' }); }
    const host = db.get<{ name: string }>('SELECT name FROM users WHERE id = (SELECT created_by FROM invites WHERE id = ?)', link.id)!.name;
    return { ...(link.name && { name: link.name }), host, sharedAi: !!config.ai.key } satisfies InviteInfo;
  });
  app.post<{ Body: { token?: unknown; name?: unknown; password?: unknown; fashion?: unknown } }>('/api/join', async (req, reply) => {
    if (!sameSite(req)) return deny(reply);
    if (guard.blocked(req.ip)) return reply.code(429).send({ error: 'Zu viele Versuche. Warte eine Viertelstunde.' });
    const { token, name, password, fashion } = req.body ?? {};
    if (!findLink(db, token)) guard.fail(req.ip);
    setCookie(req, reply, startSession(db, await redeem(db, String(token), { name, password, settings: JSON.stringify({ fashion: patchSettings(DEFAULT_SETTINGS, { fashion }).fashion }) })));
    return { ok: true };
  });

  await app.register(async (api) => {
    api.addHook('onRequest', async (req, reply) => {
      const bearer = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
      if (bearer) {
        const u = userByApiToken(db, bearer);
        // Tokens may add and read clothes, but never touch the account
        if (!u || !(req.url.startsWith('/mcp') || (req.method === 'POST' && /^\/api\/items(\/link)?(\?|$)/.test(req.url)))) return deny(reply);
        [req.user, req.viaToken] = [u, true];
        return;
      }
      const cookie = req.cookies[COOKIE];
      const u = cookie ? userBySession(db, cookie) : undefined;
      if (!u || !sameSite(req)) return deny(reply);
      req.user = u;
      if (u.must_change && !['/api/state', '/api/password', '/api/logout'].includes(req.url.split('?')[0])) return reply.code(403).send({ error: 'Vergib zuerst ein eigenes Passwort.' });
    });

    const settingsOf = (u: User): Settings => ({ ...DEFAULT_SETTINGS, ...JSON.parse(u.settings) });
    const ratingsOf = (id: string) => db.all<{ outfit_key: string; value: 1 | -1 }>('SELECT outfit_key, value FROM ratings WHERE user_id = ? ORDER BY updated_at', id).map((r) => ({ ids: r.outfit_key.split('+'), value: r.value }));
    const own = (userId: string, ids: string[]) => { const mine = new Set(store.list(userId).map((i) => i.id)); return ids.filter((id) => mine.has(id)); };
    const notFound = (reply: FastifyReply) => reply.code(404).send({ error: 'Das gibt es nicht mehr.' });

    api.get('/api/state', async (req): Promise<State> => {
      const u = req.user;
      return {
        user: { name: u.name, mustChange: !!u.must_change, admin: !!u.admin }, settings: settingsOf(u), ai: { ready: !!(u.ai_key ?? config.ai.key), own: !!u.ai_key },
        items: store.list(u.id), ratings: ratingsOf(u.id), revision: config.revision,
        outfits: db.all<{ id: string; name: string; item_ids: string; created_at: string }>('SELECT * FROM outfits WHERE user_id = ? ORDER BY created_at DESC', u.id).map((o) => ({ id: o.id, name: o.name, itemIds: JSON.parse(o.item_ids), createdAt: o.created_at })),
        wears: db.all<{ date: string; item_ids: string }>('SELECT date, item_ids FROM wears WHERE user_id = ? ORDER BY date DESC LIMIT 400', u.id).map((w) => ({ date: w.date, itemIds: JSON.parse(w.item_ids) })),
        trips: db.all<{ id: string; data: string }>('SELECT id, data FROM trips WHERE user_id = ? ORDER BY created_at DESC', u.id).map((t) => ({ id: t.id, data: JSON.parse(t.data) })),
        tokens: db.all<{ id: string; label: string; created_at: string; last_used_at: string | null }>('SELECT * FROM api_tokens WHERE user_id = ? ORDER BY created_at', u.id).map((t) => ({ id: t.id, label: t.label, createdAt: t.created_at, ...(t.last_used_at && { lastUsedAt: t.last_used_at }) })),
      };
    });

    // ---------- Account ----------

    api.post('/api/logout', async (req, reply) => {
      db.run('DELETE FROM sessions WHERE token_hash = ?', sha256(req.cookies[COOKIE] ?? ''));
      reply.clearCookie(COOKIE, { path: '/' });
      return { ok: true };
    });
    api.post<{ Body: { old?: unknown; next?: unknown } }>('/api/password', async (req, reply) => {
      const { old, next } = req.body ?? {};
      if (typeof next !== 'string' || next.length < 10 || next.length > 200) return reply.code(422).send({ error: 'Das neue Passwort braucht mindestens 10 Zeichen.' });
      const { password } = db.get<{ password: string }>('SELECT password FROM users WHERE id = ?', req.user.id)!;
      if (guard.blocked(req.ip)) return reply.code(429).send({ error: 'Zu viele Versuche. Warte eine Viertelstunde.' });
      if (typeof old !== 'string' || old.length > 200 || !(await checkPassword(old, password))) { guard.fail(req.ip); return reply.code(422).send({ error: 'Das bisherige Passwort stimmt nicht.' }); }
      db.run('UPDATE users SET password = ?, must_change = 0 WHERE id = ?', await hashPassword(next), req.user.id);
      // Everyone else is signed out
      db.run('DELETE FROM sessions WHERE user_id = ?', req.user.id);
      setCookie(req, reply, startSession(db, req.user.id));
      return { ok: true };
    });
    api.delete<{ Body: { password?: unknown } }>('/api/account', async (req, reply) => {
      if (req.user.admin) throw new InputError('Dein Konto verwaltet diese App und lässt sich hier nicht löschen.');
      if (guard.blocked(req.ip)) return reply.code(429).send({ error: 'Zu viele Versuche. Warte eine Viertelstunde.' });
      const { password } = db.get<{ password: string }>('SELECT password FROM users WHERE id = ?', req.user.id)!;
      if (typeof req.body?.password !== 'string' || req.body.password.length > 200 || !(await checkPassword(req.body.password, password))) { guard.fail(req.ip); throw new InputError('Das Passwort stimmt nicht.'); }
      await store.removeUser(req.user.id);
      reply.clearCookie(COOKIE, { path: '/' });
      return { ok: true };
    });

    // ---------- For the person in charge ----------

    await api.register(async (admin) => {
      admin.addHook('onRequest', async (req, reply) => { if (!req.user.admin) return notFound(reply); });
      admin.get('/api/admin', async () => accounts(db));
      admin.post<{ Body: { label?: unknown } }>('/api/admin/invites', async (req) => {
        if (accounts(db).invites.length >= 50) throw new InputError('Es sind schon 50 Links offen. Lösch zuerst alte.');
        return { token: createLink(db, req.user, String(req.body?.label ?? '').trim().slice(0, 60) || 'Einladung') };
      });
      admin.delete<Id>('/api/admin/invites/:id', async (req) => { db.run('DELETE FROM invites WHERE id = ?', req.params.id); return { ok: true }; });
      admin.post<Id>('/api/admin/users/:id/reset', async (req, reply) => {
        if (!db.get('SELECT 1 FROM users WHERE id = ?', req.params.id)) return notFound(reply);
        return { token: createLink(db, req.user, 'Neues Passwort', req.params.id) };
      });
      admin.delete<Id>('/api/admin/users/:id', async (req, reply) => {
        const u = db.get<{ admin: number }>('SELECT admin FROM users WHERE id = ?', req.params.id);
        if (!u) return notFound(reply);
        if (u.admin) throw new InputError('Dieses Konto verwaltet die App und lässt sich hier nicht löschen.');
        await store.removeUser(req.params.id);
        return { ok: true };
      });
    });

    api.patch('/api/settings', async (req) => {
      const s = patchSettings(settingsOf(req.user), req.body);
      db.run('UPDATE users SET settings = ? WHERE id = ?', JSON.stringify(s), req.user.id);
      return s;
    });
    api.put<{ Body: { key?: unknown } }>('/api/ai-key', async (req, reply) => {
      const key = req.body?.key;
      if (key !== null && (typeof key !== 'string' || !/^[\x21-\x7e]{10,300}$/.test(key.trim()))) return reply.code(422).send({ error: 'Das sieht nicht wie ein Schlüssel aus.' });
      db.run('UPDATE users SET ai_key = ? WHERE id = ?', key === null ? null : (key as string).trim(), req.user.id);
      return { ok: true };
    });
    api.post<{ Body: { label?: unknown } }>('/api/tokens', async (req) => {
      const token = `zwirn_${randomBytes(24).toString('base64url')}`;
      db.run('INSERT INTO api_tokens (id, user_id, label, token_hash, created_at) VALUES (?, ?, ?, ?, ?)', randomUUID(), req.user.id, String(req.body?.label ?? '').trim().slice(0, 60) || 'Zugang', sha256(token), now());
      return { token };
    });
    api.delete<{ Params: { id: string } }>('/api/tokens/:id', async (req) => { db.run('DELETE FROM api_tokens WHERE id = ? AND user_id = ?', req.params.id, req.user.id); return { ok: true }; });

    // ---------- Clothes ----------

    api.get('/api/items', async (req) => store.list(req.user.id));
    api.post('/api/items', async (req) => {
      const added = [];
      // One after the other keeps memory flat when 30 photos arrive at once
      for await (const part of req.files()) added.push(await store.add(req.user.id, await part.toBuffer()));
      if (!added.length) throw new InputError('Es kam kein Foto an.');
      return added;
    });
    api.post<{ Body: { url?: unknown } }>('/api/items/link', async (req) => {
      const { image, title } = await fetchImage(String(req.body?.url ?? ''));
      return store.add(req.user.id, image, title);
    });
    type Id = { Params: { id: string } };
    api.patch<Id & { Body: { attrs?: unknown; status?: unknown } }>('/api/items/:id', async (req, reply) => store.update(req.user.id, req.params.id, req.body ?? {}) ?? notFound(reply));
    api.delete<Id>('/api/items/:id', async (req, reply) => {
      const { id } = req.params;
      if (!(await store.remove(req.user.id, id))) return notFound(reply);
      for (const o of db.all<{ id: string; item_ids: string }>('SELECT id, item_ids FROM outfits WHERE user_id = ?', req.user.id)) {
        const rest = (JSON.parse(o.item_ids) as string[]).filter((x) => x !== id);
        if (rest.length < 2) db.run('DELETE FROM outfits WHERE id = ?', o.id);
        else db.run('UPDATE outfits SET item_ids = ? WHERE id = ?', JSON.stringify(rest), o.id);
      }
      return { ok: true };
    });
    api.post<Id>('/api/items/:id/studio', async (req, reply) => {
      const item = store.get(req.user.id, req.params.id);
      if (!item || item.status === 'processing') return notFound(reply);
      if (!(req.user.ai_key ?? config.ai.key)) throw new InputError('Hinterleg zuerst einen KI-Schlüssel in den Einstellungen.');
      store.enqueue(req.user.id, item.id, 'studio');
      return store.get(req.user.id, item.id);
    });
    api.post<{ Body: { ids?: unknown } }>('/api/studio', async (req) => {
      if (!(req.user.ai_key ?? config.ai.key)) throw new InputError('Hinterleg zuerst einen KI-Schlüssel in den Einstellungen.');
      for (const id of cleanIds(req.body?.ids, 300)) if (store.get(req.user.id, id)?.images.original) store.enqueue(req.user.id, id, 'studio');
      return store.list(req.user.id);
    });
    api.delete('/api/studio', async (req) => { store.cancelStudio(req.user.id); return store.list(req.user.id); });
    api.post<Id & { Body: { url?: unknown } }>('/api/items/:id/image-link', async (req, reply) => {
      const item = store.get(req.user.id, req.params.id);
      if (!item || item.status === 'processing') return notFound(reply);
      const { image } = await fetchImage(String(req.body?.url ?? ''));
      return (await store.replaceImage(req.user.id, item.id, image)) ?? notFound(reply);
    });
    api.post<Id & { Body: { use?: unknown } }>('/api/items/:id/use', async (req, reply) => {
      const use = req.body?.use as ImageUse;
      if (!['original', 'cutout', 'studio'].includes(use)) throw new InputError('Dieses Bild gibt es nicht.');
      return (await store.use(req.user.id, req.params.id, use)) ?? notFound(reply);
    });
    api.post<Id & { Body: { degrees?: unknown } }>('/api/items/:id/rotate', async (req, reply) => {
      const d = Number(req.body?.degrees);
      if (!Number.isFinite(d) || Math.abs(d) > 360) throw new InputError('Dieser Winkel geht nicht.');
      return (await store.rotate(req.user.id, req.params.id, d)) ?? notFound(reply);
    });
    api.post<Id>('/api/items/:id/image', async (req, reply) => {
      const part = await req.file();
      if (!part) throw new InputError('Es kam kein Foto an.');
      return (await store.replaceImage(req.user.id, req.params.id, await part.toBuffer())) ?? notFound(reply);
    });
    api.get<{ Params: { id: string; file: string } }>('/img/:id/:file', async (req, reply) => {
      const item = store.get(req.user.id, req.params.id);
      const path = item && store.file(req.user.id, item, req.params.file);
      if (!path || !existsSync(path)) return notFound(reply);
      return reply.type(path.endsWith('.jpg') ? 'image/jpeg' : 'image/webp').header('cache-control', 'private, max-age=31536000, immutable').send(createReadStream(path));
    });

    // ---------- Outfits, wears, trips ----------

    api.post<{ Body: { name?: unknown; itemIds?: unknown } }>('/api/outfits', async (req) => {
      const ids = own(req.user.id, cleanIds(req.body?.itemIds, 12));
      if (ids.length < 2) throw new InputError('Ein Outfit braucht mindestens zwei Teile.');
      const o = { id: randomUUID(), name: String(req.body?.name ?? '').trim().slice(0, 80) || 'Outfit', itemIds: ids, createdAt: now() };
      db.run('INSERT INTO outfits VALUES (?, ?, ?, ?, ?)', o.id, req.user.id, o.name, JSON.stringify(ids), o.createdAt);
      return o;
    });
    api.patch<Id & { Body: { name?: unknown } }>('/api/outfits/:id', async (req, reply) => {
      const name = String(req.body?.name ?? '').trim().slice(0, 80);
      if (!name) throw new InputError('Der Name fehlt.');
      return db.run('UPDATE outfits SET name = ? WHERE id = ? AND user_id = ?', name, req.params.id, req.user.id) ? { ok: true } : notFound(reply);
    });
    api.delete<Id>('/api/outfits/:id', async (req) => { db.run('DELETE FROM outfits WHERE id = ? AND user_id = ?', req.params.id, req.user.id); return { ok: true }; });
    api.put<{ Body: { itemIds?: unknown; value?: unknown } }>('/api/ratings', async (req) => {
      const ids = own(req.user.id, cleanIds(req.body?.itemIds, 12)).sort();
      const v = req.body?.value;
      if (ids.length < 2) throw new InputError('Dieses Outfit gibt es nicht mehr.');
      if (v === 1 || v === -1) db.run('INSERT INTO ratings VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', req.user.id, ids.join('+'), v, now());
      else db.run('DELETE FROM ratings WHERE user_id = ? AND outfit_key = ?', req.user.id, ids.join('+'));
      return { ok: true };
    });
    api.put<{ Params: { date: string }; Body: { itemIds?: unknown } }>('/api/wears/:date', async (req) => {
      if (!/^\d{4}-\d\d-\d\d$/.test(req.params.date) || Number.isNaN(Date.parse(req.params.date))) throw new InputError('Dieses Datum geht nicht.');
      const ids = own(req.user.id, cleanIds(req.body?.itemIds, 12));
      if (ids.length) db.run('INSERT INTO wears VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET item_ids = excluded.item_ids', req.user.id, req.params.date, JSON.stringify(ids));
      else db.run('DELETE FROM wears WHERE user_id = ? AND date = ?', req.user.id, req.params.date);
      return { ok: true };
    });
    api.put<Id>('/api/trips/:id', async (req) => {
      const data = cleanTrip(req.body);
      if (!data || !/^[\w-]{8,60}$/.test(req.params.id)) throw new InputError('Der Reise fehlen Angaben.');
      const taken = db.get<{ user_id: string }>('SELECT user_id FROM trips WHERE id = ?', req.params.id);
      if (taken && taken.user_id !== req.user.id) throw new InputError('Der Reise fehlen Angaben.');
      db.run('INSERT INTO trips VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET data = excluded.data', req.params.id, req.user.id, JSON.stringify(data), now());
      return { id: req.params.id, data };
    });
    api.delete<Id>('/api/trips/:id', async (req) => { db.run('DELETE FROM trips WHERE id = ? AND user_id = ?', req.params.id, req.user.id); return { ok: true }; });

    // ---------- Weather ----------

    api.get<{ Querystring: { q?: string } }>('/api/places', async (req) => (req.query.q && req.query.q.trim().length > 1 ? findPlaces(req.query.q.trim().slice(0, 80)) : []));
    api.get<{ Querystring: { lat?: string; lon?: string; from?: string; days?: string } }>('/api/weather', async (req) => {
      const lat = Number(req.query.lat), lon = Number(req.query.lon), days = Number(req.query.days ?? 1), from = req.query.from ?? '';
      if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && days >= 1 && days <= 30) || !/^\d{4}-\d\d-\d\d$/.test(from) || Number.isNaN(Date.parse(from))) throw new InputError('Ort oder Datum fehlt.');
      return forecast(lat, lon, from, Math.round(days));
    });

    // ---------- MCP ----------

    api.post('/mcp', async (req, reply) => {
      if (!req.viaToken) return deny(reply);
      const u = req.user;
      const deps = {
        store, userId: u.id, settings: settingsOf(u), ratings: ratingsOf(u.id),
        saveOutfit: (name: string, ids: string[]) => { db.run('INSERT INTO outfits VALUES (?, ?, ?, ?, ?)', randomUUID(), u.id, name, JSON.stringify(ids), now()); },
      };
      const answer = await handleMcp(req.body as never, deps, isUserError);
      return answer ? reply.type('application/json').send(answer) : reply.code(202).send();
    });
    // No server-initiated stream
    api.get('/mcp', async (_req, reply) => reply.code(405).header('allow', 'POST').send());
  });

  if (opts.webDir && existsSync(opts.webDir)) {
    await app.register(fastifyStatic, {
      root: opts.webDir, cacheControl: false,
      setHeaders: (res, path) => { res.header('cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'); },
    });
  }
  return app;
}
