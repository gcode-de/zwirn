// Local models: BiRefNet cuts the garment out, FashionSigLIP names what it is.
// Both run on the CPU, nothing leaves the machine.
import { readFileSync } from 'node:fs';
import { freemem } from 'node:os';
import { join } from 'node:path';
import * as ort from 'onnxruntime-node';
import sharp from 'sharp';
import { TYPES, type ItemColor, type Pattern, type TypeId } from '../style/catalog.ts';
import { labToHex, rgbToLab } from '../style/color.ts';

const SIZE = 512;
/** Measured peak while cutting out, rounded up */
const NEED_GB = 4.2;
/** Message is safe to show to the user. */
export class MemoryError extends Error {}
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
type Rgb = { data: Buffer; width: number; height: number };
type Mask = { data: Uint8Array; width: number; height: number };

export interface Guess { type: TypeId; sure: boolean; pattern: Pattern; material: string }
type Group = 'type' | 'pattern' | 'material';
type Labels = Record<Group, { id: string; v: Float32Array }[]>;

/** Text embeddings of all labels, made once by scripts/embed-labels.ts. */
function loadLabels(): Labels {
  const raw = JSON.parse(readFileSync(new URL('./labels.json', import.meta.url), 'utf8')) as Record<Group, [id: string, int8: string][]>;
  const read = (g: Group) => raw[g].map(([id, v]) => ({ id, v: unit(Float32Array.from(new Int8Array(Buffer.from(v, 'base64')))) }));
  return { type: read('type'), pattern: read('pattern'), material: read('material') };
}
function unit(v: Float32Array): Float32Array {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n);
  return v.map((x) => x / n);
}
const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export class Vision {
  private cut?: Promise<ort.InferenceSession>;
  private see?: Promise<ort.InferenceSession>;
  private labels = loadLabels();
  private dir: string;
  private threads: number;

  constructor(dir: string, threads: number) {
    this.dir = dir;
    this.threads = threads;
  }

  private load(file: string) {
    // These settings trade a little speed for memory that is given back after every photo
    return ort.InferenceSession.create(join(this.dir, file), { intraOpNumThreads: this.threads, logSeverityLevel: 3, enableCpuMemArena: false, enableMemPattern: false, graphOptimizationLevel: 'basic' });
  }
  private async segment(img: Rgb): Promise<Mask> {
    const { data } = await sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } }).resize(SIZE, SIZE, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    const n = SIZE * SIZE, x = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = (data[i * 3 + c] / 255 - MEAN[c]) / STD[c];
    const s = await (this.cut ??= this.load('birefnet-512-fp16.onnx'));
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, SIZE, SIZE]) });
    const y = out[s.outputNames[0]].data as Float32Array;
    return { data: Uint8Array.from(y, (v) => Math.round(255 / (1 + Math.exp(-v)))), width: SIZE, height: SIZE };
  }

  /** Cuts out the garment. `ok` is false when the result looks implausible. */
  async cutout(input: Buffer): Promise<{ png: Buffer; ok: boolean }> {
    // Failing here with a reason beats the kernel killing this or a neighbouring container
    // The container limit and what the host really has left
    // The measured peak includes the models, so what this process already holds counts as available
    const free = (Math.min(process.availableMemory(), freemem()) + process.memoryUsage.rss()) / 2 ** 30;
    if (free < NEED_GB) throw new MemoryError(`Fürs Freistellen fehlt Arbeitsspeicher: ${free.toFixed(1)} von ${NEED_GB} GB sind frei. Gib dem Container mehr Speicher und lade das Foto noch einmal hoch.`);
    const img = await toRgb(input, 1600);
    let box = { left: 0, top: 0, width: img.width, height: img.height };
    let mask = await this.segment(img);
    if (solidity(mask) < 0.3) {
      // A piece that fills the frame or sinks into a dark floor is taken for background.
      // A margin helps in the first case, lifted shadows in the second.
      const pad = Math.round(Math.max(img.width, img.height) * 0.2);
      for (const lift of [false, true]) {
        const wide = await extend(img, pad, lift);
        const inner = await cropMask(await this.segment(wide), wide, { left: pad, top: pad, width: img.width, height: img.height });
        if (solidity(inner) > solidity(mask)) mask = inner;
        if (solidity(mask) >= 0.3) break;
      }
    }
    const solid = solidity(mask) >= 0.3;
    // Second look at the garment alone gives finer edges when it was small in the picture
    const b = bounds(mask);
    if (b && b.width * b.height < 0.45 * mask.width * mask.height) {
      const sx = img.width / mask.width, sy = img.height / mask.height;
      const m = 0.08 * Math.max(b.width * sx, b.height * sy);
      const left = Math.max(0, Math.round(b.left * sx - m)), top = Math.max(0, Math.round(b.top * sy - m));
      const near = { left, top, width: Math.min(img.width - left, Math.round(b.width * sx + 2 * m)), height: Math.min(img.height - top, Math.round(b.height * sy + 2 * m)) };
      const part = await crop(img, near);
      const fine = await this.segment(part);
      const before = coverage(mask) * img.width * img.height, after = coverage(fine) * near.width * near.height;
      if (after > before * 0.75 && after < before * 1.3) [mask, box] = [fine, near];
    }
    const share = (coverage(mask) * box.width * box.height) / (img.width * img.height);
    const part = await crop(img, box);
    const alpha = await refine(mask, part.width, part.height);
    const rgba = Buffer.alloc(part.width * part.height * 4);
    for (let i = 0; i < alpha.length; i++) {
      rgba[i * 4] = part.data[i * 3]; rgba[i * 4 + 1] = part.data[i * 3 + 1]; rgba[i * 4 + 2] = part.data[i * 3 + 2]; rgba[i * 4 + 3] = alpha[i];
    }
    const ok = solid && share > 0.03 && share < 0.97;
    if (share < 0.004) return { png: await sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } }).png().toBuffer(), ok: false };
    return { png: await sharp(rgba, { raw: { width: part.width, height: part.height, channels: 4 } }).png({ compressionLevel: 3 }).toBuffer(), ok };
  }

  /** `among` limits the answer to types that can hang in this wardrobe. */
  async recognise(input: Buffer, among?: string[]): Promise<Guess> {
    const n = 224 * 224;
    const data = await sharp(input).rotate().flatten({ background: '#fff' }).resize(224, 224, { fit: 'fill', kernel: 'cubic' }).toColourspace('srgb').removeAlpha().raw().toBuffer();
    const x = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = data[i * 3 + c] / 127.5 - 1;
    const s = await (this.see ??= this.load('fashion-siglip-vision-int8.onnx'));
    const out = await s.run({ pixel_values: new ort.Tensor('float32', x, [1, 3, 224, 224]) });
    const e = unit(out.image_embeds.data as Float32Array);
    const rank = (group: Group) => {
      const best = new Map<string, number>();
      for (const { id, v } of this.labels[group]) best.set(id, Math.max(best.get(id) ?? -1, dot(v, e)));
      return [...best].sort((a, b) => b[1] - a[1]);
    };
    const type = rank('type').filter(([id]) => !among || among.includes(id)), t = type[0][0] as TypeId;
    const fits = plausible(t);
    return { type: t, sure: type[0][1] - type[1][1] > 0.012, pattern: TYPES[t].slot === 'shoes' ? 'uni' : (rank('pattern')[0][0] as Pattern), material: rank('material').find(([id]) => fits.includes(id))![0] };
  }
}

/** Limits the material guess to what this type is actually made of. */
function plausible(t: TypeId): string[] {
  if (t.startsWith('jeans')) return ['Denim'];
  if (t === 'lederjacke') return ['Leder', 'Wildleder'];
  if (t === 'sonnenbrille') return ['Synthetik'];
  const slot = TYPES[t].slot;
  if (slot === 'shoes') return t === 'laufschuhe' ? ['Synthetik'] : ['Leder', 'Wildleder', 'Canvas', 'Synthetik'];
  if (t === 'guertel') return ['Leder', 'Canvas'];
  if (t === 'handschuhe') return ['Leder', 'Wildleder', 'Strick', 'Fleece'];
  if (t === 'tasche') return ['Leder', 'Canvas', 'Synthetik'];
  if (t === 'fleecejacke') return ['Fleece'];
  if (t === 'steppweste') return ['Synthetik', 'Fleece'];
  if (['regenjacke', 'winterjacke', 'bomberjacke', 'badehose', 'sportshorts'].includes(t)) return ['Synthetik'];
  if (['pullover', 'cardigan', 'muetze', 'schal'].includes(t)) return ['Strick', 'Wolle'];
  if (t === 'badeanzug' || t === 'leggings') return ['Synthetik', 'Baumwolle'];
  if (t === 'kleid') return ['Baumwolle', 'Leinen', 'Synthetik', 'Strick', 'Wolle', 'Denim', 'Cord'];
  if (t === 'rock') return ['Baumwolle', 'Leinen', 'Synthetik', 'Wolle', 'Denim', 'Cord', 'Leder'];
  if (slot === 'top') return ['Baumwolle', 'Leinen', 'Synthetik'];
  return ['Baumwolle', 'Leinen', 'Wolle', 'Cord', 'Synthetik', 'Fleece'];
}

async function toRgb(input: Buffer, max: number): Promise<Rgb> {
  const { data, info } = await sharp(input).rotate().resize(max, max, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
async function crop(img: Rgb, r: { left: number; top: number; width: number; height: number }): Promise<Rgb> {
  if (r.width === img.width && r.height === img.height) return img;
  const data = await sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } }).extract(r).raw().toBuffer();
  return { data, width: r.width, height: r.height };
}
async function extend(img: Rgb, pad: number, lift: boolean): Promise<Rgb> {
  const s = sharp(img.data, { raw: { width: img.width, height: img.height, channels: 3 } });
  if (lift) s.clahe({ width: Math.ceil(img.width / 4), height: Math.ceil(img.height / 4), maxSlope: 4 }).gamma(2);
  const flat = await s.raw().toBuffer();
  const { data, info } = await sharp(flat, { raw: { width: img.width, height: img.height, channels: 3 } }).extend({ top: pad, bottom: pad, left: pad, right: pad, background: '#d9d9d6' }).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
async function cropMask(m: Mask, from: Rgb, r: { left: number; top: number; width: number; height: number }): Promise<Mask> {
  const k = SIZE / from.width, q = SIZE / from.height;
  const box = { left: Math.round(r.left * k), top: Math.round(r.top * q), width: Math.round(r.width * k), height: Math.round(r.height * q) };
  const data = await sharp(m.data, { raw: { width: SIZE, height: SIZE, channels: 1 } }).extract(box).toColourspace('b-w').raw().toBuffer();
  return { data, width: box.width, height: box.height };
}
function coverage(m: Mask) {
  let n = 0;
  for (const v of m.data) if (v > 127) n++;
  return n / m.data.length;
}
/** Share of its own bounding box that a piece fills. Loose cuffs without a shirt score low, as does nothing at all. */
function solidity(m: Mask) {
  const b = bounds(m), c = coverage(m);
  return !b || c < 0.03 ? 0 : (c * m.data.length) / (b.width * b.height);
}
function bounds(m: Mask) {
  let l = m.width, t = m.height, r = -1, b = -1;
  for (let i = 0; i < m.data.length; i++) if (m.data[i] > 127) {
    const x = i % m.width, y = (i / m.width) | 0;
    if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
  }
  return r < 0 ? undefined : { left: l, top: t, width: r - l + 1, height: b - t + 1 };
}

/** Drops specks, scales the mask up and tightens its soft edge. */
async function refine(m: Mask, width: number, height: number): Promise<Uint8Array> {
  const keep = mainParts(m);
  const clean = m.data.map((v, i) => (keep[i] || v < 40 ? v : 0));
  const big = await sharp(clean, { raw: { width: m.width, height: m.height, channels: 1 } }).resize(width, height, { fit: 'fill', kernel: 'cubic' }).toColourspace('b-w').raw().toBuffer();
  return Uint8Array.from(big, (v) => {
    const x = Math.min(1, Math.max(0, (v / 255 - 0.38) / 0.42));
    return Math.round(x * x * (3 - 2 * x) * 255);
  });
}
/** Marks connected parts of at least 4 % of the largest one. A pair of shoes keeps both. */
function mainParts(m: Mask): Uint8Array {
  const { width: w, data } = m, n = data.length;
  const label = new Int32Array(n), sizes = [0], stack: number[] = [];
  for (let i = 0; i < n; i++) {
    if (label[i] || data[i] <= 100) continue;
    const id = sizes.length;
    let size = 0;
    label[i] = id;
    stack.push(i);
    while (stack.length) {
      const k = stack.pop()!;
      size++;
      const x = k % w;
      for (const j of [x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1, k - w, k + w]) if (j >= 0 && j < n && !label[j] && data[j] > 100) { label[j] = id; stack.push(j); }
    }
    sizes.push(size);
  }
  const min = Math.max(...sizes) * 0.04;
  return Uint8Array.from(label, (id) => (id && sizes[id] >= min ? 1 : 0));
}

/** How much a dim photo must be brightened until its lightest area counts as white. */
export async function exposure(photo: Buffer): Promise<number> {
  const { data } = await sharp(photo).rotate().flatten({ background: '#fff' }).resize(96, 96, { fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const v = [...data].sort((a, b) => a - b)[Math.floor(data.length * 0.97)];
  // Without anything light in the picture there is no hint of how bright it was
  return v < 165 ? 1 : Math.min(1.3, Math.max(1, 245 / v));
}

/** Main colours of a cut-out, largest first. */
export async function mainColors(png: Buffer, gain = 1): Promise<ItemColor[]> {
  const { data, info } = await sharp(png).ensureAlpha().resize(160, 160, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
  const px: [number, number, number][] = [];
  const up = (v: number) => Math.min(255, v * gain);
  for (let i = 0; i < info.width * info.height; i++) if (data[i * 4 + 3] > 230) px.push(rgbToLab(up(data[i * 4]), up(data[i * 4 + 1]), up(data[i * 4 + 2])));
  if (!px.length) return [{ hex: '#8d9094', share: 1 }];
  // Deterministic start: spread over the lightness range
  px.sort((a, b) => a[0] - b[0]);
  const K = 6;
  let centers = Array.from({ length: K }, (_, k) => px[Math.floor(((k + 0.5) / K) * px.length)].slice() as [number, number, number]);
  const own = new Uint8Array(px.length);
  const d2 = (p: number[], c: number[]) => 0.55 * (p[0] - c[0]) ** 2 + 2 * ((p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2);
  for (let it = 0; it < 12; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    px.forEach((p, i) => {
      let b = 0, bd = Infinity;
      centers.forEach((c, k) => { const d = d2(p, c); if (d < bd) [bd, b] = [d, k]; });
      own[i] = b;
      const s = sum[b]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    });
    centers = centers.map((c, k) => (sum[k][3] ? [sum[k][0] / sum[k][3], sum[k][1] / sum[k][3], sum[k][2] / sum[k][3]] : c));
  }
  let groups = centers.map((c, k) => ({ c, n: own.reduce((a, o) => a + (o === k ? 1 : 0), 0) })).filter((g) => g.n);
  // Folds and shadows split one fabric into several lightnesses: merge what shares hue and chroma
  for (;;) {
    let best: [number, number] | undefined, bd = 0.0065;
    for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
      const [a, b] = [groups[i].c, groups[j].c];
      const d = 0.09 * (a[0] - b[0]) ** 2 + 1.6 * ((a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
      if (d < bd && Math.abs(a[0] - b[0]) < 0.24) [bd, best] = [d, [i, j]];
    }
    if (!best) break;
    const [a, b] = [groups[best[0]], groups[best[1]]], n = a.n + b.n;
    // Lit fabric shows its colour better than the shadow does
    const wa = a.n * (0.6 + a.c[0]), wb = b.n * (0.6 + b.c[0]);
    const c = a.c.map((v, i) => (v * wa + b.c[i] * wb) / (wa + wb)) as [number, number, number];
    groups = [...groups.filter((_, i) => i !== best[0] && i !== best[1]), { c, n }];
  }
  return groups.sort((a, b) => b.n - a.n).slice(0, 4).map((g) => ({ hex: labToHex(...g.c), share: Math.round((g.n / px.length) * 100) / 100 })).filter((g, i) => i === 0 || g.share >= 0.08);
}

/** Straightens trousers that lie at an angle. Shirts have no reliable long axis, so they stay as they are. */
export async function tilt(png: Buffer): Promise<number> {
  const { data, info } = await sharp(png).ensureAlpha().extractChannel(3).resize(128, 128, { fit: 'inside' }).raw().toBuffer({ resolveWithObject: true });
  let n = 0, mx = 0, my = 0;
  const { width: w } = info;
  data.forEach((v, i) => { if (v > 127) { n++; mx += i % w; my += (i / w) | 0; } });
  if (!n) return 0;
  mx /= n; my /= n;
  let xx = 0, yy = 0, xy = 0;
  data.forEach((v, i) => { if (v > 127) { const x = (i % w) - mx, y = ((i / w) | 0) - my; xx += x * x; yy += y * y; xy += x * y; } });
  const spread = Math.hypot(xx - yy, 2 * xy), long = (xx + yy + spread) / 2, short = (xx + yy - spread) / 2;
  if (long < short * 4) return 0;
  // Angle of the long axis against the vertical, clockwise positive in image space
  const a = (Math.atan2(2 * xy, xx - yy) / 2) * (180 / Math.PI);
  const off = a > 0 ? a - 90 : a + 90;
  return Math.abs(off) < 3 ? 0 : -off;
}
