// Items with their pictures on disk, and the queue that turns photos into catalogue entries.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { autoName, blurred, DEFAULT_SETTINGS, patchAttrs, type Attrs, type Images, type ImageUse, type Item, type ItemStatus, type Settings } from '../shared.ts';
import { info, suits, TYPE_IDS } from '../style/catalog.ts';
import { AiError, describe, frontView } from './ai.ts';
import type { User } from './auth.ts';
import { config } from './config.ts';
import { now, type Db } from './db.ts';
import { exposure, mainColors, MemoryError, tilt, type Vision } from './vision.ts';

/** What the store needs from the models. Tests bring their own. */
export type Eyes = Pick<Vision, 'cutout' | 'recognise'>;

export class InputError extends Error {}

interface Row { id: string; user_id: string; status: ItemStatus; attrs: string; images: string; problem: string | null; created_at: string; studio: number }
const SELECT = `SELECT i.*, EXISTS (SELECT 1 FROM jobs j WHERE j.item_id = i.id AND j.kind = 'studio') AS studio FROM items i`;

const toItem = (r: Row): Item => ({
  id: r.id, status: r.status, attrs: JSON.parse(r.attrs), images: JSON.parse(r.images), createdAt: r.created_at,
  ...(r.problem && { problem: r.problem }), ...(r.studio && { studioRunning: true }),
});

export class Store {
  /** Running jobs per kind */
  private running = { process: new Set<number>(), studio: new Set<number>() };
  /** When each person last had a picture done */
  private served = new Map<string, number>();
  private turns = 0;
  private db: Db;
  private vision: Eyes;
  private root: string;

  constructor(db: Db, vision: Eyes, dataDir: string) {
    this.db = db;
    this.vision = vision;
    this.root = join(dataDir, 'images');
  }

  // ---------- Reading ----------

  list = (userId: string) => this.db.all<Row>(`${SELECT} WHERE i.user_id = ? ORDER BY i.created_at DESC, i.id`, userId).map(toItem);
  get(userId: string, id: string): Item | undefined {
    const r = this.db.get<Row>(`${SELECT} WHERE i.user_id = ? AND i.id = ?`, userId, id);
    return r && toItem(r);
  }
  private dir = (userId: string, id: string) => join(this.root, userId, id);
  /** Only names stored in the item can be read, so a path can never escape. */
  file(userId: string, item: Item, name: string): string | undefined {
    const { original, cutout, studio, thumb } = item.images;
    return [original, cutout, studio, thumb].includes(name) ? join(this.dir(userId, item.id), name) : undefined;
  }
  private read = (userId: string, item: Item, use: ImageUse) => readFile(join(this.dir(userId, item.id), item.images[use]!));

  // ---------- Writing ----------

  async add(userId: string, photo: Buffer, title?: string): Promise<Item> {
    let original: Buffer, ratio: number, px: number;
    try {
      const { data, info: meta } = await sharp(photo, { limitInputPixels: 80e6 }).rotate().resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#fff' }).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true });
      if (Math.min(meta.width, meta.height) < 60) throw new Error('tiny');
      [original, ratio, px] = [data, meta.width / meta.height, Math.max(meta.width, meta.height)];
    } catch {
      throw new InputError('Dieses Bild lässt sich nicht lesen. JPEG, PNG und WebP funktionieren.');
    }
    const id = randomUUID(), dir = this.dir(userId, id), name = `original-${stamp()}.jpg`;
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, name), original);
    const attrs: Attrs = { type: 'tshirt', name: title?.slice(0, 80) || 'Neues Teil', colors: [{ hex: '#8d9094', share: 1 }], pattern: 'uni', fit: 'normal', material: 'Baumwolle' };
    const images: Images = { use: 'original', original: name, ratio, px };
    this.db.tx(() => {
      this.db.run('INSERT INTO items (id, user_id, status, attrs, images, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, userId, 'processing', JSON.stringify(attrs), JSON.stringify(images), now(), now());
      this.db.run('INSERT INTO jobs (item_id, user_id, kind, created_at) VALUES (?, ?, ?, ?)', id, userId, 'process', now());
    });
    void this.work();
    return this.get(userId, id)!;
  }

  private save(userId: string, item: Item, patch: { status?: ItemStatus; attrs?: Attrs; images?: Images; problem?: string | null }) {
    const next = { ...item, ...patch };
    this.db.run('UPDATE items SET status = ?, attrs = ?, images = ?, problem = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      next.status, JSON.stringify(next.attrs), JSON.stringify(next.images), patch.problem === undefined ? (item.problem ?? null) : patch.problem, now(), item.id, userId);
    return this.get(userId, item.id);
  }

  update(userId: string, id: string, body: { attrs?: unknown; status?: unknown }): Item | undefined {
    const item = this.get(userId, id);
    if (!item) return undefined;
    const attrs = body.attrs ? { ...patchAttrs(item.attrs, body.attrs), by: 'du' as const } : item.attrs;
    if (body.attrs) delete attrs.unsure;
    const status = item.status !== 'processing' && ['active', 'archived', 'review'].includes(body.status as string) ? (body.status as ItemStatus) : item.status;
    return this.save(userId, item, { attrs, status, problem: status === 'active' ? null : undefined });
  }

  async remove(userId: string, id: string): Promise<boolean> {
    if (!this.db.run('DELETE FROM items WHERE id = ? AND user_id = ?', id, userId)) return false;
    await rm(this.dir(userId, id), { recursive: true, force: true });
    return true;
  }

  /** Everything of one person: rows, pictures, waiting jobs. */
  async removeUser(userId: string) {
    this.db.run('DELETE FROM users WHERE id = ?', userId);
    await rm(join(this.root, userId), { recursive: true, force: true });
  }

  enqueue(userId: string, id: string, kind: 'process' | 'studio') {
    this.db.run('INSERT OR IGNORE INTO jobs (item_id, user_id, kind, created_at) VALUES (?, ?, ?, ?)', id, userId, kind, now());
    void this.work();
  }

  /** Drops what has not started yet. */
  cancelStudio(userId: string) {
    for (const { id } of this.db.all<{ id: number }>("SELECT id FROM jobs WHERE user_id = ? AND kind = 'studio'", userId)) if (!this.running.studio.has(id)) this.db.run('DELETE FROM jobs WHERE id = ?', id);
  }

  /** Chooses which picture stands for the item. */
  async use(userId: string, id: string, use: ImageUse): Promise<Item | undefined> {
    const item = this.get(userId, id);
    if (!item?.images[use]) return undefined;
    return this.withThumb(userId, item, { ...item.images, use });
  }

  async rotate(userId: string, id: string, degrees: number): Promise<Item | undefined> {
    const item = this.get(userId, id);
    if (!item) return undefined;
    const { use } = item.images;
    const src = await this.read(userId, item, use);
    const images = { ...item.images };
    if (use === 'original') images.original = await this.write(userId, id, 'original', await sharp(src).rotate(degrees, { background: '#fff' }).jpeg({ quality: 90 }).toBuffer());
    else images[use] = await this.writeCut(userId, id, use, await sharp(src).rotate(degrees, { background: '#0000' }).png().toBuffer());
    return this.withThumb(userId, item, images);
  }

  /** Swaps in a better picture from outside, for example one prepared with another AI. */
  async replaceImage(userId: string, id: string, photo: Buffer): Promise<Item | undefined> {
    const item = this.get(userId, id);
    if (!item || item.status === 'processing') return undefined;
    let png: Buffer;
    try { png = await sharp(photo, { limitInputPixels: 80e6 }).rotate().png().toBuffer(); } catch { throw new InputError('Dieses Bild lässt sich nicht lesen.'); }
    const studio = await this.writeCut(userId, id, 'studio', (await isTransparent(png)) ? png : (await this.vision.cutout(png)).png);
    return this.withThumb(userId, item, { ...item.images, studio, use: 'studio' });
  }

  private async write(userId: string, id: string, kind: string, data: Buffer) {
    const name = `${kind}-${stamp()}.${kind === 'original' ? 'jpg' : 'webp'}`;
    await writeFile(join(this.dir(userId, id), name), data);
    return name;
  }
  private async writeCut(userId: string, id: string, kind: 'cutout' | 'studio', png: Buffer) {
    return this.write(userId, id, kind, await trim(png));
  }

  private async withThumb(userId: string, item: Item, images: Images, patch: Parameters<Store['save']>[2] = {}) {
    const src = await readFile(join(this.dir(userId, item.id), images[images.use]!));
    const { data, info: meta } = await sharp(src).resize(520, 520, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82, alphaQuality: 90 }).toBuffer({ resolveWithObject: true });
    images.thumb = await this.write(userId, item.id, 'thumb', data);
    images.ratio = Math.round((meta.width / meta.height) * 1000) / 1000;
    const saved = this.save(userId, item, { ...patch, images });
    // Files that nothing points to any more
    for (const k of ['original', 'cutout', 'studio', 'thumb'] as const) {
      const old = item.images[k];
      if (old && old !== images[k]) await rm(join(this.dir(userId, item.id), old), { force: true });
    }
    return saved;
  }

  // ---------- Queue ----------

  /**
   * Local models work on one photo at a time, they need the memory. Pictures from the cloud only wait,
   * so a few run side by side and never hold up a new photo.
   */
  async work(): Promise<void> {
    await Promise.all([this.lane('process'), this.lane('studio'), this.lane('studio'), this.lane('studio')]);
  }

  private async lane(kind: 'process' | 'studio') {
    const running = this.running[kind];
    while (running.size < (kind === 'process' ? 1 : 3)) {
      // Whoever waited longest goes first, so seventy photos of one person do not block everybody else
      const turn = (j: { user_id: string }) => this.served.get(j.user_id) ?? 0;
      const job = this.db.all<{ id: number; item_id: string; user_id: string; attempts: number }>('SELECT * FROM jobs WHERE kind = ? ORDER BY id', kind)
        .filter((j) => !running.has(j.id)).sort((a, b) => turn(a) - turn(b) || a.id - b.id)[0];
      if (!job) return;
      this.served.set(job.user_id, ++this.turns);
      running.add(job.id);
      const item = this.get(job.user_id, job.item_id);
      // Counted first: a job that takes the process down must not do so for ever
      this.db.run('UPDATE jobs SET attempts = attempts + 1 WHERE id = ?', job.id);
      try {
        if (item && job.attempts < 2) await this[kind](job.user_id, item);
        else if (item) throw new Error('gave up after two attempts');
      } catch (e) {
        console.error(`job ${kind} ${job.item_id}:`, e);
        const problem = e instanceof AiError || e instanceof MemoryError ? e.message : kind === 'process' ? 'Das Foto ließ sich nicht verarbeiten. Trag die Angaben von Hand ein.' : 'Die Frontalansicht hat nicht geklappt.';
        const fresh = this.get(job.user_id, job.item_id);
        if (fresh) this.save(job.user_id, fresh, { problem, status: fresh.status === 'processing' ? 'review' : fresh.status });
        // Without credit the rest of the batch would only collect errors
        if (e instanceof AiError && e.fatal && kind === 'studio') this.db.run("DELETE FROM jobs WHERE user_id = ? AND kind = 'studio'", job.user_id);
      } finally {
        this.db.run('DELETE FROM jobs WHERE id = ?', job.id);
        running.delete(job.id);
        // The account may have been deleted while its picture was in the works
        if (!this.db.get('SELECT 1 FROM users WHERE id = ?', job.user_id)) await rm(join(this.root, job.user_id), { recursive: true, force: true });
      }
    }
  }

  /** Photos from before their size was noted. */
  async measure() {
    for (const { user_id, id } of this.db.all<{ user_id: string; id: string }>("SELECT user_id, id FROM items WHERE json_extract(images, '$.px') IS NULL AND json_extract(images, '$.original') IS NOT NULL")) {
      try {
        const { width, height } = await sharp(await this.read(user_id, this.get(user_id, id)!, 'original')).metadata();
        this.db.run("UPDATE items SET images = json_set(images, '$.px', ?) WHERE id = ?", Math.max(width, height), id);
      } catch (e) { console.error(`measure ${id}:`, e); }
    }
  }

  private async process(userId: string, item: Item) {
    const photo = await this.read(userId, item, 'original');
    const { png, ok } = await this.vision.cutout(photo);
    const { key, settings } = this.owner(userId);
    const among = TYPE_IDS.filter((t) => suits(settings.fashion, t));
    const guess = await this.vision.recognise(photo, among);
    const colors = ok ? await mainColors(png, await exposure(photo)) : [{ hex: '#8d9094', share: 1 }];
    const given = item.attrs.name === 'Neues Teil' ? undefined : item.attrs.name;
    let attrs: Attrs = {
      type: guess.type, name: given ?? autoName(guess.type, colors), colors, pattern: guess.pattern, fit: 'normal', material: guess.material, by: 'lokal',
      ...(!guess.sure && { unsure: true }),
    };
    let problem: string | null = ok ? null : 'Das Freistellen hat nicht sauber geklappt. Ein ruhiger Untergrund mit Kontrast hilft.';

    if (key && settings.autoDescribe) {
      try {
        const d = await describe(key, photo, given, among);
        attrs = { ...attrs, ...d, colors: d.colors.length ? d.colors : colors, name: d.name || attrs.name, by: 'ki', ...(!d.brand && { brand: undefined }) };
        delete attrs.unsure;
      } catch (e) {
        if (!(e instanceof AiError)) throw e;
        problem ??= `${e.message} Die Angaben stammen vom lokalen Modell.`;
      }
    }
    const fresh = this.get(userId, item.id);
    if (!fresh) return;
    const images = { ...fresh.images };
    if (ok) {
      const turn = info(attrs).slot === 'bottom' ? await tilt(png) : 0;
      images.cutout = await this.writeCut(userId, item.id, 'cutout', turn ? await sharp(png).rotate(turn, { background: '#0000' }).png().toBuffer() : png);
      images.use = 'cutout';
    }
    await this.withThumb(userId, fresh, images, { attrs, status: 'review', problem });
  }

  private async studio(userId: string, item: Item) {
    const { key } = this.owner(userId);
    if (!key) throw new AiError('Für die Frontalansicht fehlt der KI-Schlüssel.');
    const about = { ...item.attrs, blurred: blurred(item.images) };
    let png: Buffer = await sharp(await frontView(key, await this.read(userId, item, 'original'), about)).png().toBuffer();
    if (!(await isTransparent(png))) png = (await this.vision.cutout(png)).png;
    const fresh = this.get(userId, item.id);
    if (!fresh) return;
    // The new picture is nearly always the better one, so it shows at once. The others stay a tap away.
    await this.withThumb(userId, fresh, { ...fresh.images, studio: await this.writeCut(userId, item.id, 'studio', png), use: 'studio' }, { problem: null });
  }

  private owner(userId: string): { key?: string; settings: Settings } {
    const u = this.db.get<User>('SELECT * FROM users WHERE id = ?', userId)!;
    return { key: u.ai_key ?? config.ai.key, settings: { ...DEFAULT_SETTINGS, ...JSON.parse(u.settings) } };
  }
}

let last = 0;
/** Short, unique and increasing within this process. */
const stamp = () => (last = Math.max(last + 1, Date.now())).toString(36);

async function isTransparent(png: Buffer): Promise<boolean> {
  const { hasAlpha } = await sharp(png).metadata();
  if (!hasAlpha) return false;
  const { data } = await sharp(png).extractChannel(3).resize(64, 64, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  return data.filter((v) => v < 20).length > data.length * 0.05;
}

/** Cuts away the empty border so every piece can be shown at its true size. */
async function trim(png: Buffer): Promise<Buffer> {
  const { data, info: meta } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = meta;
  let l = w, t = h, r = -1, b = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 24) {
    if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
  }
  const img = sharp(data, { raw: { width: w, height: h, channels: 4 } });
  if (r >= 0) img.extract({ left: l, top: t, width: r - l + 1, height: b - t + 1 });
  return img.resize(1400, 1400, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 88, alphaQuality: 95 }).toBuffer();
}
