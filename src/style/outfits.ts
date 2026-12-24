// Builds outfits from a wardrobe: enumerate, score, then pick a varied top list.
import { info, rainproof, warmthOf, type Piece, type Slot, type TypeId } from './catalog.ts';
import { belongs, ceiling, geared, isInside, madeFor, pairScorer, quickScore, scoreOutfit, shortOf, warmthNeed, type Context, type PairFn, type Reason } from './score.ts';

export interface Outfit { pieces: Piece[]; score: number; reasons: Reason[] }

/** From here on an outfit counts as good. */
export const GOOD = 70;

export const outfitKey = (ids: string[]) => [...ids].sort().join('+');

type BySlot = Record<Slot, Piece[]>;
export function bySlot(pieces: Piece[]): BySlot {
  const out: BySlot = { top: [], mid: [], jacket: [], coat: [], dress: [], bottom: [], shoes: [], glasses: [], extra: [] };
  for (const p of pieces) out[info(p).slot].push(p);
  return out;
}

const allowed = (p: Piece, ctx: Context) => {
  if (ctx.prefs?.[p.type] === 'nie') return false;
  return ctx.occasion ? belongs(ctx.occasion, p) : !p.active;
};

// Knitwear and sweaters work alone; an open cardigan needs something underneath.
const standsAlone = (t: TypeId) => t !== 'cardigan';
const goesUnder = (top: TypeId, mid: TypeId) => top !== 'tanktop' && (mid === 'cardigan' ? top !== 'polo' && top !== 'kurzarmhemd' : (top === 'hemd' || top === 'bluse') && mid === 'pullover');

export interface GenerateOptions {
  ctx?: Context;
  /** Pieces that must be part of every outfit */
  fixed?: string[];
  /** Drop everything below this score */
  minScore?: number;
  pair?: PairFn;
  /** Upper body combinations to consider, best first */
  stacks?: number;
  /** Result of `uppers`, when many runs share it */
  upper?: Piece[][];
}

function slots(wardrobe: Piece[], ctx: Context, fixed: string[]) {
  const must = new Set(fixed);
  const core = wardrobe.filter((p) => must.has(p.id) || allowed(p, ctx));
  const s = bySlot(core);
  const pick = (slot: Slot) => {
    const locked = s[slot].filter((p) => must.has(p.id));
    if (locked.length) return locked;
    // Whoever owns hiking boots wants them on for the hike
    const gear = slot === 'shoes' ? s.shoes.filter((p) => geared(ctx.occasion, p)) : [];
    if (gear.length) return gear;
    // Smart enough goes first. Without it a layer is left out, while trousers, shoes and tops have to make do.
    const smart = s[slot].filter((p) => !shortOf(ctx.occasion, p));
    return smart.length || slot === 'mid' || slot === 'jacket' ? smart : s[slot];
  };
  return { must, core, pick };
}

/** The first thing without which no outfit for this occasion works. */
export function missingFor(wardrobe: Piece[], ctx: Context): 'Hose' | 'Schuhe' | 'Oberteil' | undefined {
  const s = bySlot(wardrobe.filter((p) => allowed(p, ctx)));
  if (s.dress.length) return s.shoes.length ? undefined : 'Schuhe';
  return !s.bottom.length ? 'Hose' : !s.shoes.length ? 'Schuhe' : !s.top.length && !s.mid.length ? 'Oberteil' : undefined;
}

/** What can be worn above the belt, the best combinations first when there are more than `stacks`. */
export function uppers(wardrobe: Piece[], { ctx = {}, fixed = [], pair = pairScorer(ctx.taste), stacks = 700 }: GenerateOptions = {}): Piece[][] {
  const { must, core, pick } = slots(wardrobe, ctx, fixed);
  const lockedSlots = new Set(core.filter((p) => must.has(p.id)).map((p) => info(p).slot));

  // Temperature decides which layers are worth trying at all
  const feel = ctx.feel ?? 0, inside = isInside(ctx);
  const tMax = ctx.tMax === undefined && ctx.tMin === undefined ? undefined : (ctx.tMax ?? ctx.tMin!) + feel, tMin = tMax === undefined ? undefined : (ctx.tMin ?? ctx.tMax!) + feel;
  // Indoors the rating itself sorts out what is too warm
  const needLow = tMin === undefined || inside ? undefined : warmthNeed(tMin + ((tMax ?? tMin) - tMin) / 3);
  const wearable = (parts: Piece[]) => {
    if (needLow === undefined) return true;
    const w = parts.reduce((a, p) => a + warmthOf(p), 0);
    return w >= needLow - 3.6 && w <= needLow + 3.5;
  };

  const upper: Piece[][] = [];
  const push = (parts: Piece[]) => {
    for (const slot of ['top', 'mid', 'jacket', 'coat', 'dress'] as const) if (lockedSlots.has(slot) && !parts.some((p) => info(p).slot === slot)) return;
    if (must.size || wearable(parts)) upper.push(parts);
  };
  const cores: Piece[][] = [];
  for (const top of pick('top')) cores.push([top]);
  for (const mid of pick('mid')) {
    if (standsAlone(mid.type)) cores.push([mid]);
    for (const top of pick('top')) if (goesUnder(top.type, mid.type) || (must.has(top.id) && must.has(mid.id))) cores.push([top, mid]);
  }
  for (const dress of pick('dress')) {
    cores.push([dress]);
    for (const mid of pick('mid')) if (mid.type === 'cardigan') cores.push([dress, mid]);
  }
  const coats = pick('coat'), lockedCoat = lockedSlots.has('coat');
  for (const c of cores) {
    push(c);
    for (const j of pick('jacket')) {
      push([...c, j]);
      if (lockedCoat) for (const o of coats) push([...c, j, o]);
    }
    // Indoors the coat is chosen last, see `addAccessories`
    if (!inside || lockedCoat) for (const o of coats) push([...c, o]);
  }
  // Keep big wardrobes fast: only the best upper halves meet trousers and shoes
  return upper.length <= stacks ? upper : upper
    .map((parts) => ({ parts, score: quickScore(parts, ctx, pair) }))
    .sort((a, b) => b.score - a.score).slice(0, stacks).map((x) => x.parts);
}

/** Every outfit worth showing, best first. Accessories are left to `addAccessories`. */
export function generate(wardrobe: Piece[], o: GenerateOptions = {}): Outfit[] {
  const { ctx = {}, fixed = [], minScore = 0, pair = pairScorer(ctx.taste) } = o;
  const { must, pick } = slots(wardrobe, ctx, fixed);
  let upper = o.upper ?? uppers(wardrobe, { ...o, pair });
  if (minScore) upper = upper.filter((parts) => ceiling(parts, 'upper', ctx, pair) >= minScore);

  const out: Outfit[] = [];
  const add = (pieces: Piece[]) => {
    const score = quickScore(pieces, ctx, pair, minScore);
    // Thousands of outfits are rated, a handful is shown: reasons wait until somebody asks
    if (score >= minScore) out.push({ pieces, score, get reasons() { return scoreOutfit(pieces, ctx, pair).reasons; } });
  };
  const inDress = upper.filter((parts) => parts.some((p) => info(p).slot === 'dress'));
  if (inDress.length) {
    upper = upper.filter((parts) => !inDress.includes(parts));
    // A dress does without trousers, unless trousers are a must
    if (!wardrobe.some((p) => must.has(p.id) && info(p).slot === 'bottom')) {
      for (const shoes of pick('shoes')) for (const parts of inDress) {
        const dress = parts.find((p) => info(p).slot === 'dress')!;
        if (pair(dress, shoes).rule >= -0.75 || madeFor(ctx, dress, shoes) || (must.has(dress.id) && must.has(shoes.id))) add([...parts, shoes]);
      }
    }
  }
  for (const bottom of pick('bottom')) {
    for (const shoes of pick('shoes')) {
      if (pair(bottom, shoes).rule < -0.75 && !madeFor(ctx, bottom, shoes) && !(must.has(bottom.id) && must.has(shoes.id))) continue;
      if (minScore && ceiling([bottom, shoes], 'lower', ctx, pair) < minScore) continue;
      for (const parts of upper) add([...parts, bottom, shoes]);
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/** How much warmth the way outside still asks for, with what is already on. */
const lacking = (pieces: Piece[], ctx: Context) => {
  const tMax = ctx.tMax ?? ctx.tMin ?? 20, tMin = Math.min(ctx.tMin ?? tMax, tMax);
  return warmthNeed(tMin + (tMax - tMin) / 3 + (ctx.feel ?? 0)) - pieces.reduce((a, p) => a + (['top', 'mid', 'dress', 'jacket'].includes(info(p).slot) ? warmthOf(p) : 0), 0);
};

/** The coat to grab on the way out, and what even the best one lacks. */
export function coatFor(pieces: Piece[], wardrobe: Piece[], ctx: Context): { coat?: Piece; lacks?: 'warm' | 'dicht' | 'schirm' } {
  if (!isInside(ctx) || ctx.occasion === 'zuhause' || (ctx.tMax ?? ctx.tMin) === undefined) return {};
  const gap = lacking(pieces, ctx);
  if (gap < 1.3 && !ctx.rain) return {};
  const pair = pairScorer(ctx.taste);
  const cost = (c: Piece) => {
    const off = gap - warmthOf(c);
    const look = pieces.reduce((a, p) => { const q = pair(c, p); return a + q.color * q.weight * 0.5 + q.rule * (q.rule < 0 ? 1.5 : 0.6); }, 0);
    return (off > 0 ? off * 1.1 : -off * 0.7) - look + (ctx.rain && !rainproof(c) ? 2.5 : 0) + shortOf(ctx.occasion, c) * 2 + (ctx.prefs?.[c.type] === 'selten' ? 1.5 : 0) - (c.favorite ? 0.4 : 0);
  };
  const coat = wardrobe.filter((p) => info(p).slot === 'coat' && allowed(p, ctx)).map((c) => ({ c, v: cost(c) })).sort((a, b) => a.v - b.v)[0]?.c;
  return { coat, lacks: gap - (coat ? warmthOf(coat) : 0) > 2.4 ? 'warm' : ctx.rain && !(coat && rainproof(coat)) ? (ctx.occasion && !belongs(ctx.occasion, { type: 'regenjacke' } as Piece) ? 'schirm' : 'dicht') : undefined };
}

/** Adds the coat for the way, sunglasses when it is warm and dry, and a fixed extra if asked for. */
export function addAccessories(outfit: Outfit, wardrobe: Piece[], ctx: Context = {}, fixed: string[] = []): Outfit {
  const s = bySlot(wardrobe);
  const pair = pairScorer(ctx.taste);
  const pieces = [...outfit.pieces];
  if (!pieces.some((p) => info(p).slot === 'coat')) {
    const { coat } = coatFor(pieces, wardrobe, ctx);
    if (coat) pieces.push(coat);
  }
  const best = (list: Piece[]) => list.map((p) => ({ p, v: pieces.reduce((a, q) => a + pair(p, q).color + pair(p, q).rule, 0) })).sort((a, b) => b.v - a.v)[0]?.p;
  const locked = wardrobe.filter((p) => fixed.includes(p.id) && ['glasses', 'extra'].includes(info(p).slot));
  pieces.push(...locked);
  if (!locked.some((p) => info(p).slot === 'glasses') && !ctx.rain && (ctx.tMax ?? 20) >= 15) {
    const g = best(s.glasses);
    if (g) pieces.push(g);
  }
  return { ...outfit, pieces };
}

/** Best outfits that also differ from each other. */
export function diverse(list: Outfit[], n: number, overlap = 22, before: Outfit[] = []): Outfit[] {
  const pool = list.slice(0, 1500);
  const chosen: Outfit[] = [...before];
  while (chosen.length < before.length + n && pool.length) {
    let bestI = 0, best = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      let v = pool[i].score;
      for (let k = 0; k < chosen.length; k++) {
        const shared = pool[i].pieces.filter((p) => chosen[k].pieces.includes(p)).length;
        v -= (overlap * shared) / Math.max(pool[i].pieces.length, chosen[k].pieces.length);
      }
      if (v > best) [best, bestI] = [v, i];
    }
    chosen.push(...pool.splice(bestI, 1));
  }
  return chosen.slice(before.length);
}

/** `n` varied outfits. With `bottom` the first `own` keep those trousers on, the rest offers others. */
export function lineup(list: Outfit[], n: number, bottom?: string, own = 5): Outfit[] {
  const wears = (o: Outfit) => o.pieces.some((p) => p.id === bottom);
  const first = bottom ? diverse(list.filter(wears), own, 34) : [];
  return [...first, ...diverse(first.length ? list.filter((o) => !wears(o)) : list, n - first.length, 34, first)];
}

/** For every piece of one slot: how good does the best outfit get if it joins the fixed ones? */
export function rankPartners(wardrobe: Piece[], fixed: Piece[], slot: Slot, ctx: Context = {}): { piece: Piece; score: number }[] {
  const pair = pairScorer(ctx.taste);
  // A dress takes the place of top and trousers, and the other way round
  const swaps = (s: Slot) => s === slot || (slot === 'dress' && (s === 'top' || s === 'bottom')) || (s === 'dress' && (slot === 'top' || slot === 'bottom'));
  const others = fixed.filter((p) => !swaps(info(p).slot));
  return bySlot(wardrobe)[slot]
    .filter((p) => ctx.occasion || !p.active || fixed.includes(p))
    .map((piece) => ({ piece, score: others.length ? quickScore([...others, piece], ctx, pair) : 0 }))
    .sort((a, b) => b.score - a.score);
}

/** Turns thumbs up and down on outfits into a leaning for each pair of pieces. */
export function learnTaste(ratings: { ids: string[]; value: 1 | -1 }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const { ids, value } of ratings) {
    // A dislike says less about each single pair than a like does
    const step = value > 0 ? 0.3 : -0.25;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const k = ids[i] < ids[j] ? `${ids[i]}|${ids[j]}` : `${ids[j]}|${ids[i]}`;
      m.set(k, Math.max(-1, Math.min(1, (m.get(k) ?? 0) + step)));
    }
  }
  return m;
}

/** Reorders by what was worn lately: yesterday's shirt can wait, a forgotten piece gets its chance. */
export function freshen(list: Outfit[], lastWorn: ReadonlyMap<string, { last: string }>, today: string): Outfit[] {
  const age = new Map([...lastWorn].map(([id, w]) => [id, Math.round((Date.parse(today) - Date.parse(w.last)) / 864e5)]));
  return list.map((o) => {
    let shift = 0;
    let longAgo: Piece | undefined;
    for (const p of o.pieces) {
      const slot = info(p).slot, days = age.get(p.id);
      if (days === undefined || days < 1) continue;
      if (slot === 'top' || slot === 'mid' || slot === 'dress') shift -= days === 1 ? 16 : days === 2 ? 10 : days <= 4 ? 5 : 0;
      else if (slot === 'bottom') shift -= days === 1 ? 6 : days === 2 ? 2 : 0;
      if (days > 45 && slot !== 'glasses' && slot !== 'extra') {
        shift += 2;
        longAgo ??= p;
      }
    }
    const reasons = () => (longAgo ? [...o.reasons, { good: true, text: `Lange nicht getragen: ${info(longAgo).label}`, weight: 0.3 }] : o.reasons);
    return { o: { pieces: o.pieces, score: o.score, get reasons() { return reasons(); } }, rank: o.score + shift };
  }).sort((a, b) => b.rank - a.rank).map((x) => x.o);
}
