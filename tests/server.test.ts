import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import sharp from 'sharp';
import { blurred, type Item, type State } from '../src/shared.ts';

// A stand-in for the cloud AI that records what it is asked
const asked: { url: string; auth?: string; body: any }[] = [];
let aiMode: 'ok' | 'broke' | 'opaque' | 'busy' = 'ok';
let atOnce = 0, peak = 0;
const ai = createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c)).on('end', async () => {
    const body = JSON.parse(raw);
    asked.push({ url: req.url!, auth: req.headers.authorization, body });
    const send = (code: number, v: unknown) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));
    if (aiMode === 'broke') return send(402, { error: 'no credits' });
    if (aiMode === 'busy') { aiMode = 'ok'; return send(429, { error: 'slow down' }); }
    peak = Math.max(peak, ++atOnce);
    await new Promise((ok) => setTimeout(ok, 25));
    atOnce--;
    if (req.url!.includes('banana')) {
      if (aiMode === 'opaque' && body.generationConfig.imageConfig.background) return send(400, { error: 'Unknown name background' });
      const img = await sharp({ create: { width: 200, height: 260, channels: 4, background: aiMode === 'opaque' ? '#ffffff' : '#0000' } })
        .composite([{ input: { create: { width: 120, height: 160, channels: 4, background: '#1f2a44' } }, left: 40, top: 50 }]).png().toBuffer();
      return send(200, { candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: img.toString('base64') } }] } }] });
    }
    return send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ type: 'polo', name: 'Navyfarbenes Polo', brand: 'Beispiel', colors: [{ hex: '#1F2A44', share: 0.9 }, { hex: 'kaputt', share: 1 }], pattern: 'uni', material: 'Baumwolle', fit: 'normal', formality: 2.8 }) }] } }] });
  });
});
await new Promise<void>((ok) => ai.listen(0, '127.0.0.1', ok));
process.env.ZWIRN_AI_PAUSE = '0.01';
process.env.ZWIRN_AI_BASE = `http://127.0.0.1:${(ai.address() as AddressInfo).port}/v1beta`;

const { buildApp } = await import('../src/server/app.ts');
const { createUser, bootstrap } = await import('../src/server/auth.ts');
const { Db } = await import('../src/server/db.ts');
const { Store } = await import('../src/server/store.ts');
const { isPublicAddress, productFrom, fetchImage } = await import('../src/server/fetch-safe.ts');

let cuts = 0;
/** Pretends to be the local models: keeps the middle of the picture. */
const vision = {
  async cutout(input: Buffer) {
    cuts++;
    const { width, height } = await sharp(input).metadata();
    const w = Math.round(width / 2), h = Math.round(height / 2);
    const mid = await sharp(input).extract({ left: Math.round(width / 4), top: Math.round(height / 4), width: w, height: h }).png().toBuffer();
    return { ok: true, png: await sharp({ create: { width, height, channels: 4, background: '#0000' } }).composite([{ input: mid }]).png().toBuffer() };
  },
  async recognise() { return { type: 'tshirt', sure: false, pattern: 'uni', material: 'Baumwolle' }; },
};
const dir = mkdtempSync(join(tmpdir(), 'sk-'));
const db = new Db(dir);
const store = new Store(db, vision as any, dir);
const app = await buildApp(db, store);
const photo = await sharp({ create: { width: 400, height: 500, channels: 3, background: '#6b2230' } }).jpeg().toBuffer();

after(async () => { await app.close(); ai.close(); });

const H = { 'x-zwirn': '1' };
type Client = { req: (method: string, url: string, payload?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: any; raw: Buffer; headers: any }>; upload: (url: string, files: Buffer[]) => Promise<{ status: number; body: any }> };
async function client(name: string, password: string): Promise<Client> {
  const r = await app.inject({ method: 'POST', url: '/api/login', headers: H, payload: { name, password } });
  assert.equal(r.statusCode, 200, r.body);
  const cookie = `zwirn_session=${r.cookies[0].value}`;
  const wrap = (x: Awaited<ReturnType<typeof app.inject>>) => ({ status: x.statusCode, raw: x.rawPayload, headers: x.headers, body: x.headers['content-type']?.toString().includes('json') ? x.json() : undefined });
  return {
    req: async (method, url, payload, headers = H) => wrap(await app.inject({ method: method as 'GET', url, headers: { cookie, ...headers }, ...(payload !== undefined && { payload: payload as object }) })),
    upload: async (url, files) => {
      const f = new FormData();
      files.forEach((b, i) => f.append('files', new Blob([new Uint8Array(b)], { type: 'image/jpeg' }), `foto${i}.jpg`));
      const q = new Request('http://x', { method: 'POST', body: f });
      return wrap(await app.inject({ method: 'POST', url, headers: { cookie, ...H, 'content-type': q.headers.get('content-type')! }, payload: Buffer.from(await q.arrayBuffer()) }));
    },
  };
}
async function settle(c: Client): Promise<Item[]> {
  for (let i = 0; i < 200; i++) {
    const { body } = await c.req('GET', '/api/items');
    if (!body.some((x: Item) => x.status === 'processing' || x.studioRunning)) return body;
    await new Promise((ok) => setTimeout(ok, 25));
  }
  throw new Error('queue did not settle');
}

let a: Client, b: Client;
before(async () => {
  db.run('UPDATE users SET admin = 1 WHERE id = ?', await createUser(db, 'anna', 'ein langes passwort'));
  await createUser(db, 'ben', 'noch ein passwort');
  a = await client('Anna', 'ein langes passwort');
  b = await client('ben', 'noch ein passwort');
});

test('nothing works without signing in', async () => {
  for (const [method, url] of [['GET', '/api/state'], ['GET', '/api/items'], ['POST', '/api/items'], ['GET', '/img/x/y'], ['POST', '/mcp'], ['DELETE', '/api/items/x']] as const) {
    assert.equal((await app.inject({ method, url, headers: H })).statusCode, 401, url);
  }
  assert.equal((await app.inject('/healthz')).statusCode, 200);
});

test('wrong passwords are slowed down, cross-site writes are refused', async () => {
  const from = { ...H, 'x-forwarded-for': '9.9.9.9' };
  for (let i = 0; i < 8; i++) assert.equal((await app.inject({ method: 'POST', url: '/api/login', headers: from, payload: { name: 'anna', password: 'falsch' } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/login', headers: from, payload: { name: 'anna', password: 'ein langes passwort' } })).statusCode, 429);
  assert.equal((await a.req('PATCH', '/api/settings', { styles: [] }, {})).status, 401);
});

test('a photo is cut out, recognised and waits for review', async () => {
  const up = await a.upload('/api/items', [photo, photo]);
  assert.equal(up.status, 200);
  assert.equal(up.body.length, 2);
  const items = await settle(a);
  assert.equal(items.length, 2);
  const it = items[0];
  assert.equal(it.status, 'review');
  assert.equal(it.attrs.name, 'T-Shirt weinrot');
  assert.equal(it.attrs.by, 'lokal');
  assert.equal(it.attrs.unsure, true);
  assert.equal(it.images.use, 'cutout');
  const img = await a.req('GET', `/img/${it.id}/${it.images.cutout}`);
  assert.equal(img.headers['content-type'], 'image/webp');
  const meta = await sharp(img.raw).metadata();
  assert.deepEqual([meta.width, meta.height], [200, 250], 'empty border is trimmed');
  assert.equal((await a.req('GET', `/img/${it.id}/${it.images.thumb}`)).status, 200);
});

test('people never see or change each other’s things', async () => {
  const [it] = await settle(a);
  assert.deepEqual((await b.req('GET', '/api/items')).body, []);
  assert.equal((await b.req('GET', `/img/${it.id}/${it.images.thumb}`)).status, 404);
  for (const [m, u, p] of [['PATCH', '', { status: 'active' }], ['DELETE', '', undefined], ['POST', '/rotate', { degrees: 90 }], ['POST', '/use', { use: 'original' }], ['POST', '/studio', {}]] as const) assert.ok([404].includes((await b.req(m, `/api/items/${it.id}${u}`, p)).status), m + u);
  assert.equal((await b.req('POST', '/api/outfits', { name: 'x', itemIds: (await settle(a)).map((i) => i.id) })).status, 422);
  assert.equal((await a.req('GET', `/img/${it.id}/..%2F..%2Fzwirn.db`)).status, 404);
});

test('edits are validated and changing the type resets its values', async () => {
  const [it] = await settle(a);
  const r = await a.req('PATCH', `/api/items/${it.id}`, { status: 'active', attrs: { type: 'hemd', formality: 99, colors: [{ hex: '<script>', share: 1 }], pattern: 'nope', brand: 'X'.repeat(500), id: 'böse', price: 49.9 } });
  assert.equal(r.status, 200);
  assert.deepEqual({ t: r.body.attrs.type, f: r.body.attrs.formality, c: r.body.attrs.colors, p: r.body.attrs.pattern, b: r.body.attrs.brand.length, by: r.body.attrs.by, price: r.body.attrs.price }, { t: 'hemd', f: 5, c: it.attrs.colors, p: 'uni', b: 60, by: 'du', price: 49.9 });
  assert.equal('id' in r.body.attrs, false);
  assert.equal(r.body.attrs.unsure, undefined);
  assert.equal((await a.req('PATCH', `/api/items/${it.id}`, { attrs: { type: 'polo' } })).body.attrs.formality, undefined);
});

test('rotating keeps one file per kind', async () => {
  const [it] = await settle(a);
  const r = await a.req('POST', `/api/items/${it.id}/rotate`, { degrees: 90 });
  assert.equal(r.status, 200);
  assert.ok(r.body.images.ratio > 1);
  assert.notEqual(r.body.images.cutout, it.images.cutout);
  const { id: user } = db.get<{ id: string }>("SELECT id FROM users WHERE name = 'anna'")!;
  assert.equal(readdirSync(join(dir, 'images', user, it.id)).length, 3);
  assert.equal((await a.req('POST', `/api/items/${it.id}/rotate`, { degrees: 'x' })).status, 422);
});

test('with a key the AI refines the entry, and its failure is no disaster', async () => {
  assert.equal((await b.req('PUT', '/api/ai-key', { key: 'geheimer-schluessel' })).status, 200);
  const state = (await b.req('GET', '/api/state')).body as State;
  assert.deepEqual(state.ai, { ready: true, own: true });
  assert.ok(!JSON.stringify(state).includes('geheimer-schluessel'), 'the key never leaves the server');
  await b.upload('/api/items', [photo]);
  let [it] = await settle(b);
  assert.equal(asked.at(-1)!.auth, 'Bearer geheimer-schluessel');
  assert.deepEqual([it.attrs.type, it.attrs.name, it.attrs.by, it.attrs.colors], ['polo', 'Navyfarbenes Polo', 'ki', [{ hex: '#1f2a44', share: 0.9 }]]);
  aiMode = 'broke';
  await b.upload('/api/items', [photo]);
  it = (await settle(b)).find((x) => x.attrs.by === 'lokal')!;
  assert.equal(it.status, 'review');
  assert.match(it.problem!, /Guthaben/);
  aiMode = 'ok';
});

test('a new front view shows at once, the old pictures stay', async () => {
  const [it] = await settle(b);
  const before = cuts;
  assert.equal((await b.req('POST', `/api/items/${it.id}/studio`)).body.studioRunning, true);
  let now = (await settle(b)).find((x) => x.id === it.id)!;
  assert.equal(now.images.use, 'studio');
  assert.ok(now.images.studio && now.images.cutout && now.images.original);
  assert.match(asked.at(-1)!.body.contents[0].parts[1].text, new RegExp(now.attrs.name));
  assert.equal(cuts, before, 'transparent results need no local cut-out');
  assert.equal(asked.at(-1)!.body.generationConfig.imageConfig.background, 'TRANSPARENT');
  now = (await b.req('POST', `/api/items/${it.id}/use`, { use: 'cutout' })).body;
  assert.equal(now.images.use, 'cutout');
  aiMode = 'opaque';
  await b.req('POST', `/api/items/${it.id}/studio`);
  await settle(b);
  assert.equal(cuts, before + 1, 'white backgrounds are cut out here');
  aiMode = 'ok';
  assert.equal((await a.req('POST', `/api/items/${(await settle(a))[0].id}/studio`)).status, 422, 'no key, no front view');
});

test('soft pictures are renewed in one go, and an empty account stops the batch', async () => {
  await b.upload('/api/items', [photo, photo, photo, photo, photo]);
  const fresh = (await settle(b)).filter((i) => !i.images.studio), ids = fresh.map((i) => i.id);
  assert.ok(ids.length >= 5 && fresh.every((i) => i.images.px === 500 && blurred(i.images)));
  aiMode = 'busy';
  peak = 0;
  const started = (await b.req('POST', '/api/studio', { ids: [...ids.slice(0, 4), 'fremd'] })).body as Item[];
  assert.equal(started.filter((i) => i.studioRunning).length, 4);
  let now = await settle(b);
  assert.ok(ids.slice(0, 4).every((id) => { const i = now.find((x) => x.id === id)!; return i.images.use === 'studio' && !i.problem && !blurred(i.images); }), 'a short "too many requests" is waited out');
  assert.ok(peak > 1 && peak <= 3, `${peak} at once`);
  aiMode = 'broke';
  const before = asked.length;
  await b.req('POST', '/api/studio', { ids: ids.concat(ids.slice(0, 4)) });
  now = await settle(b);
  assert.ok(asked.length - before <= 3 && now.some((i) => i.problem?.includes('Guthaben')));
  assert.equal(now.find((i) => i.id === ids[0])!.images.use, 'studio', 'a failure leaves the picture alone');
  aiMode = 'ok';
  assert.equal((await a.req('POST', '/api/studio', { ids: [] })).status, 422);
  db.run("UPDATE items SET images = json_remove(images, '$.px') WHERE id = ?", ids[0]);
  await store.measure();
  assert.equal((await settle(b)).find((i) => i.id === ids[0])!.images.px, 500);
  for (const id of ids.slice(-5)) await b.req('DELETE', `/api/items/${id}`);
});

test('preferences are checked and kept', async () => {
  const s = (await a.req('PATCH', '/api/settings', { feel: 99, inside: false, noIron: true, prefs: { hemd: 'selten', quatsch: 'gern', polo: 'sehr' } })).body;
  assert.deepEqual([s.feel, s.inside, s.noIron, s.prefs], [8, false, true, { hemd: 'selten' }]);
  assert.deepEqual((await a.req('PATCH', '/api/settings', { trousers: { id: 'abc-1', since: '2026-12-21' } })).body.trousers, { id: 'abc-1', since: '2026-12-21' });
  assert.deepEqual((await a.req('PATCH', '/api/settings', { trousers: { id: '<b>', since: 'gestern' } })).body.trousers, { id: 'abc-1', since: '2026-12-21' });
  assert.equal((await a.req('PATCH', '/api/settings', { trousers: null })).body.trousers, undefined);
  assert.deepEqual((await a.req('PATCH', '/api/settings', { prefs: {}, feel: 0, inside: true, noIron: false })).body.prefs, {});
  const [it] = await settle(a);
  assert.equal((await a.req('PATCH', `/api/items/${it.id}`, { attrs: { iron: true } })).body.attrs.iron, true);
  assert.equal((await a.req('PATCH', `/api/items/${it.id}`, { attrs: { iron: null } })).body.attrs.iron, undefined);
});

test('outfits, ratings, wears and trips are stored and cleaned up', async () => {
  const items = await settle(a);
  const itemIds = items.map((i) => i.id);
  const o = (await a.req('POST', '/api/outfits', { name: 'Test', itemIds: [...itemIds, 'fremd'] })).body;
  assert.deepEqual(o.itemIds, itemIds);
  await a.req('PUT', '/api/ratings', { itemIds, value: 1 });
  await a.req('PUT', '/api/wears/2026-12-22', { itemIds });
  assert.equal((await a.req('PUT', '/api/wears/2026-99-99', { itemIds })).status, 422);
  const trip = { name: 'Lissabon', days: 4, tMin: 22, tMax: 14, rain: true, activities: { alltag: 3, quatsch: 9 }, laundry: false, luggage: 'leicht' };
  const t = (await a.req('PUT', '/api/trips/reise-0001', trip)).body.data;
  assert.deepEqual([t.tMin, t.tMax, t.activities], [14, 22, { alltag: 3 }]);
  assert.equal((await b.req('PUT', '/api/trips/reise-0001', trip)).status, 422);
  let s = (await a.req('GET', '/api/state')).body as State;
  assert.deepEqual([s.outfits.length, s.ratings.length, s.wears.length, s.trips.length], [1, 1, 1, 1]);
  await a.req('DELETE', `/api/items/${itemIds[0]}`);
  s = (await a.req('GET', '/api/state')).body;
  assert.equal(s.outfits.length, 0, 'an outfit of one piece is none');
});

test('tokens open the door for MCP and uploads only', async () => {
  const { token } = (await b.req('POST', '/api/tokens', { label: 'Codex' })).body;
  const T = { authorization: `Bearer ${token}` };
  const rpc = async (method: string, params?: object, id: number | undefined = 1) => app.inject({ method: 'POST', url: '/mcp', headers: T, payload: { jsonrpc: '2.0', id, method, params } });
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).json().result.protocolVersion, '2025-06-18');
  assert.equal((await app.inject({ method: 'POST', url: '/mcp', headers: T, payload: { jsonrpc: '2.0', method: 'notifications/initialized' } })).statusCode, 202);
  assert.ok((await rpc('tools/list')).json().result.tools.length >= 6);
  const list = JSON.parse((await rpc('tools/call', { name: 'kleidung_auflisten', arguments: {} })).json().result.content[0].text);
  assert.equal(list.length, 2);
  const add = (await rpc('tools/call', { name: 'kleidung_hinzufuegen', arguments: { bild_base64: photo.toString('base64'), name: 'Von außen' } })).json().result;
  assert.equal(add.isError, undefined);
  await settle(b);
  const bad = (await rpc('tools/call', { name: 'kleidung_hinzufuegen', arguments: { link: 'http://192.168.68.211/' } })).json().result;
  assert.equal(bad.isError, true);
  assert.equal((await rpc('gibtsnicht')).json().error.code, -32601);
  assert.equal((await app.inject({ url: '/api/state', headers: T })).statusCode, 401);
  assert.equal((await app.inject({ method: 'PUT', url: '/api/ai-key', headers: { ...T, ...H }, payload: { key: null } })).statusCode, 401);
  const state = (await b.req('GET', '/api/state')).body as State;
  await b.req('DELETE', `/api/tokens/${state.tokens[0].id}`);
  assert.equal((await rpc('ping')).statusCode, 401);
});

test('the first start forces an own password', async () => {
  const d = new Db(':memory:');
  let said = '';
  await bootstrap(d, 'samuel', undefined, (m) => (said = m));
  const pw = said.match(/Einmalpasswort "([^"]+)"/)![1];
  const app2 = await buildApp(d, new Store(d, vision as any, dir));
  const r = await app2.inject({ method: 'POST', url: '/api/login', headers: H, payload: { name: 'samuel', password: pw } });
  const headers = { ...H, cookie: `zwirn_session=${r.cookies[0].value}` };
  assert.equal((await app2.inject({ url: '/api/items', headers })).statusCode, 403);
  assert.equal((await app2.inject({ method: 'POST', url: '/api/password', headers, payload: { old: pw, next: 'kurz' } })).statusCode, 422);
  const ok = await app2.inject({ method: 'POST', url: '/api/password', headers, payload: { old: pw, next: 'mein eigenes passwort' } });
  assert.equal(ok.statusCode, 200);
  assert.equal((await app2.inject({ url: '/api/items', headers })).statusCode, 401, 'old sessions end');
  assert.equal((await app2.inject({ url: '/api/items', headers: { ...H, cookie: `zwirn_session=${ok.cookies[0].value}` } })).statusCode, 200);
  await app2.close();
});

test('links cannot reach the home network', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.68.211', '172.20.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:192.168.1.1', '64:ff9b::7f00:1']) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ['1.1.1.1', '93.184.216.34', '2606:4700:4700::1111']) assert.equal(isPublicAddress(ip), true, ip);
  for (const url of ['http://localhost/', 'http://127.0.0.1/', 'http://[::1]/', 'http://2130706433/', 'https://example.com:8006/', 'ftp://example.com/', 'file:///etc/passwd', 'https://a:b@example.com/', 'quatsch']) await assert.rejects(fetchImage(url), Error, url);
});

test('product pages give up their picture', () => {
  const base = new URL('https://shop.example/p/1');
  assert.deepEqual(productFrom('<meta content="/a.jpg?x=1&amp;y=2" property="og:image"><meta property="og:title" content="Chino &quot;Slim&quot;">', base), { image: new URL('https://shop.example/a.jpg?x=1&y=2'), title: 'Chino "Slim"' });
  const ld = productFrom('<meta property="og:image" content="logo.png"><script type="application/ld+json">{"@graph":[{"@type":"Product","name":"Sakko","image":[{"url":"https://cdn.example/s.jpg"}]}]}</script>', base);
  assert.equal(ld.image!.href, 'https://cdn.example/s.jpg');
  assert.equal(ld.title, 'Sakko');
  assert.equal(productFrom('<script type="application/ld+json">{kaputt</script>', base).image, undefined);
});

test('friends join by invitation, and only the person in charge manages accounts', async () => {
  const open = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: H, payload });
  for (const [method, url] of [['GET', '/api/admin'], ['POST', '/api/admin/invites'], ['DELETE', '/api/admin/users/x'], ['POST', '/api/admin/users/x/reset'], ['DELETE', '/api/admin/invites/x']] as const) {
    assert.equal((await b.req(method, url, method === 'POST' ? {} : undefined)).status, 404, url);
    assert.equal((await app.inject({ method, url, headers: H })).statusCode, 401, url);
  }
  const { token } = (await a.req('POST', '/api/admin/invites', { label: 'Clara' })).body;
  assert.ok(!JSON.stringify((await a.req('GET', '/api/admin')).body).includes(token));
  assert.deepEqual((await open('/api/invite', { token })).json(), { host: 'anna', sharedAi: false });
  // Mistakes do not use up the link
  for (const body of [{ name: 'c', password: 'lang genug hier' }, { name: 'clara', password: 'kurz' }, { name: 'ANNA', password: 'lang genug hier' }, { name: '<b>x', password: 'lang genug hier' }]) assert.equal((await open('/api/join', { token, ...body })).statusCode, 422, JSON.stringify(body));
  // Two clicks at once make one account
  const both = await Promise.all([open('/api/join', { token, name: 'clara', password: 'claras passwort', fashion: 'damen' }), open('/api/join', { token, name: 'clara zwei', password: 'claras passwort' })]);
  assert.deepEqual(both.map((r) => r.statusCode).sort(), [200, 422]);
  const won = both[0].statusCode === 200 ? 'clara' : 'clara zwei';
  assert.equal((await open('/api/invite', { token })).statusCode, 404);
  const c = await client(won, 'claras passwort');
  const state = (await c.req('GET', '/api/state')).body as State;
  assert.equal(state.user.admin, false);
  assert.equal(state.items.length, 0);
  if (won === 'clara') assert.equal(state.settings.fashion, 'damen');

  // A new password by link ends old sessions, the old one works until then
  const id = (await a.req('GET', '/api/admin')).body.users.find((u: any) => u.name === won).id;
  const reset = (await a.req('POST', `/api/admin/users/${id}/reset`, {})).body.token;
  assert.equal((await c.req('GET', '/api/state')).status, 200);
  assert.equal((await open('/api/invite', { token: reset })).json().name, won);
  assert.equal((await open('/api/join', { token: reset, name: 'egal', password: 'das neue passwort' })).statusCode, 200);
  assert.equal((await c.req('GET', '/api/state')).status, 401);

  // Leaving takes everything along
  const c2 = await client(won, 'das neue passwort');
  await c2.upload('/api/items', [photo]);
  await settle(c2);
  assert.ok(readdirSync(join(dir, 'images')).includes(id));
  assert.equal((await c2.req('DELETE', '/api/account', { password: 'falsch geraten' })).status, 422);
  assert.equal((await c2.req('DELETE', '/api/account', { password: 'das neue passwort' })).status, 200);
  assert.equal((await c2.req('GET', '/api/state')).status, 401);
  assert.ok(!readdirSync(join(dir, 'images')).includes(id));
  assert.equal(db.get<{ n: number }>('SELECT count(*) AS n FROM items WHERE user_id = ?', id)!.n, 0);
  assert.equal((await a.req('DELETE', '/api/account', { password: 'ein langes passwort' })).status, 422);
  const me = (await a.req('GET', '/api/admin')).body.users.find((u: any) => u.admin).id;
  assert.equal((await a.req('DELETE', `/api/admin/users/${me}`)).status, 422);
});

test('a big upload does not keep others waiting', async () => {
  const before = cuts;
  await a.upload('/api/items', Array(6).fill(photo));
  const mine = (await b.upload('/api/items', [photo])).body[0].id;
  while ((await b.req('GET', '/api/items')).body.find((i: Item) => i.id === mine).status === 'processing') await new Promise((ok) => setTimeout(ok, 3));
  assert.ok(cuts - before <= 4, `${cuts - before} pictures first`);
  for (const c of [a, b]) for (const i of await settle(c)) if (i.id === mine || (i.status === 'review' && c === a)) await c.req('DELETE', `/api/items/${i.id}`);
});
