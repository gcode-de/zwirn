import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colorName, SWATCHES } from '../src/style/color.ts';
import { coverage, findGaps, pickGaps, tryIdeas } from '../src/style/gaps.ts';
import { diverse, generate, GOOD, learnTaste, rankPartners } from '../src/style/outfits.ts';
import { scoreOutfit, warmthNeed, type Context } from '../src/style/score.ts';
import { readFileSync } from 'node:fs';
import { info, TYPE_IDS } from '../src/style/catalog.ts';
import { planTrip, type Trip } from '../src/style/trip.ts';
import { byId, wardrobe } from './wardrobe.ts';

const score = (ids: string, ctx: Context = {}) => scoreOutfit(byId(...ids.split(' ')), ctx).score;
const styles = ['casual', 'smart'] as const;

test('every swatch is recognised under its own name', () => {
  for (const [name, hex] of Object.entries(SWATCHES)) assert.equal(colorName(hex), name, hex);
});

test('classics score high', () => {
  for (const o of [
    't-weiss jeans-dunkel sneaker-weiss', 'sakko-navy t-weiss chino-beige sneaker-weiss', 'jeansjacke t-weiss chino-beige sneaker-weiss',
    'hemd-hellblau chino-beige derby-braun', 'pulli-grau jeans-dunkel boots-braun', 'polo-navy shorts-beige sneaker-weiss',
  ]) assert.ok(score(o) >= 75, `${o}: ${score(o)}`);
});

test('clashes score low and say why', () => {
  for (const o of [
    'sakko-navy t-weiss jogger laufschuhe', 'hemd-karo jogger laufschuhe', 'sakko-navy t-weiss shorts-beige sneaker-weiss',
    'hoodie-oliv chino-beige derby-braun', 't-weiss shorts-beige boots-braun', 'winterjacke t-weiss shorts-navy sneaker-weiss', 'hemd-karo chino-beige laufschuhe',
  ]) {
    const r = scoreOutfit(byId(...o.split(' ')));
    assert.ok(r.score < 45, `${o}: ${r.score}`);
    assert.equal(r.reasons[0].good, false, o);
  }
});

test('weather changes the verdict', () => {
  const summer = 't-weiss shorts-navy sneaker-weiss';
  assert.ok(score(summer, { tMin: 18, tMax: 28 }) >= 80);
  assert.ok(score(summer, { tMin: 2, tMax: 8 }) < 20);
  assert.ok(score('pulli-grau winterjacke jeans-dunkel boots-braun', { tMin: -2, tMax: 3 }) >= 75);
  assert.ok(score('pulli-grau winterjacke jeans-dunkel boots-braun', { tMin: 18, tMax: 27 }) < 25);
  assert.ok(score('winterjacke pulli-grau jeans-dunkel boots-braun', { tMin: 0, tMax: 4, rain: true }) > score('jeansjacke pulli-grau jeans-dunkel boots-braun', { tMin: 0, tMax: 4, rain: true }));
  for (let t = -15; t < 35; t++) assert.ok(warmthNeed(t) >= warmthNeed(t + 1), `monotone at ${t}`);
});

test('generated outfits are complete and respect the occasion', () => {
  const list = generate(wardrobe, { ctx: { occasion: 'arbeit', tMin: 8, tMax: 15 } });
  assert.ok(list.length > 50);
  for (const o of list) {
    const slots = o.pieces.map((p) => info(p).slot);
    assert.ok(slots.includes('bottom') && slots.includes('shoes') && (slots.includes('top') || slots.includes('mid')));
    assert.equal(new Set(slots).size, slots.length, 'one piece per slot');
    assert.ok(!o.pieces.some((p) => p.type === 'shorts' || p.type === 'jogginghose'));
  }
});

test('fixed pieces are always part of the result, even against the occasion', () => {
  const list = generate(wardrobe, { ctx: { occasion: 'arbeit' }, fixed: ['shorts-navy', 'jeansjacke'] });
  assert.ok(list.length);
  for (const o of list) for (const id of ['shorts-navy', 'jeansjacke']) assert.ok(o.pieces.some((p) => p.id === id));
});

test('suggestions differ from each other', () => {
  const top = diverse(generate(wardrobe, { ctx: { occasion: 'alltag', tMin: 9, tMax: 16 } }), 5);
  assert.equal(new Set(top.map((o) => o.pieces.find((p) => info(p).slot === 'top' || info(p).slot === 'mid')!.id)).size >= 3, true);
  assert.ok(top.every((o) => o.score >= GOOD));
});

test('partners are ranked, thumbs shift the ranking', () => {
  const fixed = byId('chino-beige', 'sneaker-weiss');
  const ranked = rankPartners(wardrobe, fixed, 'top');
  assert.equal(ranked.length, wardrobe.filter((p) => info(p).slot === 'top').length);
  const loser = ranked.at(-1)!.piece.id;
  const taste = learnTaste(Array.from({ length: 4 }, () => ({ ids: [loser, 'chino-beige', 'sneaker-weiss'], value: 1 as const })));
  const again = rankPartners(wardrobe, fixed, 'top', { taste });
  assert.ok(again.findIndex((x) => x.piece.id === loser) < ranked.length - 1);
  const down = learnTaste([{ ids: ['a', 'b'], value: -1 }]);
  assert.ok(down.get('a|b')! < 0);
});

test('gaps point at what is really missing', () => {
  const base = { styles: [...styles] };
  const noWarm = wardrobe.filter((p) => !['winterjacke', 'pulli-grau', 'hoodie-oliv'].includes(p.id));
  assert.equal(coverage(noWarm, base).find((c) => c.situation.id === 'winter')!.count, 0);
  const gaps = findGaps(noWarm, base);
  assert.ok(gaps.slice(0, 3).some((g) => ['pullover', 'hoodie', 'winterjacke', 'mantel'].includes(g.piece.type)), gaps.map((g) => g.name).join());
  const noLight = wardrobe.filter((p) => info(p).slot !== 'shoes');
  assert.ok(info(findGaps(noLight, base)[0].piece).slot === 'shoes', 'without shoes nothing works');
  assert.ok(!findGaps(wardrobe, base).some((g) => g.piece.type === 'sneaker'), 'owned pieces are not suggested');
});

const trip: Trip = { days: 5, tMin: 12, tMax: 20, rain: false, activities: { alltag: 5 }, laundry: false, luggage: 'leicht', styles: [...styles] };

test('a trip dresses every event from the bag', () => {
  const p = planTrip(wardrobe, { ...trip, activities: { alltag: 5, ausgehen: 2 } });
  assert.equal(p.events.length, 7);
  const bag = new Set(p.pieces.map((x) => x.id));
  for (const e of p.events) {
    assert.ok(e.outfit, `day ${e.day}`);
    for (const x of e.outfit.pieces) assert.ok(bag.has(x.id));
  }
  assert.ok(p.pieces.filter((x) => info(x).slot === 'shoes').length <= 2);
  assert.ok(p.combos >= p.pieces.length, `${p.combos} combos from ${p.pieces.length} pieces`);
  assert.deepEqual(planTrip(wardrobe, { ...trip, activities: { alltag: 5, ausgehen: 2 } }).pieces.map((x) => x.id), p.pieces.map((x) => x.id), 'same input, same bag');
});

test('days are shared out without doubling an activity', () => {
  const p = planTrip(wardrobe, { ...trip, days: 4, activities: { alltag: 4, wandern: 2, ausgehen: 1 } });
  const keys = p.events.map((e) => `${e.day} ${e.occasion}`);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual([0, 1, 2, 3].map((d) => p.events.filter((e) => e.day === d && e.occasion === 'alltag').length), [1, 1, 1, 1]);
  const light = planTrip(wardrobe, { ...trip, days: 5, activities: { wandern: 2 } });
  assert.deepEqual([...new Set(light.events.map((e) => e.day))], [0, 1, 2, 3, 4], 'no day stays undressed');
  assert.equal(light.events.length, 5);
});

test('washing on the way shrinks the bag', () => {
  const long = { ...trip, days: 10, tMin: 18, tMax: 27, activities: { alltag: 10 } };
  assert.ok(planTrip(wardrobe, { ...long, laundry: true }).pieces.length < planTrip(wardrobe, long).pieces.length);
});

test('pinned pieces come along, excluded ones stay home', () => {
  const p = planTrip(wardrobe, { ...trip, pinned: ['sakko-navy'], excluded: ['sneaker-weiss'] });
  assert.ok(p.pieces.some((x) => x.id === 'sakko-navy'));
  assert.ok(!p.pieces.some((x) => x.id === 'sneaker-weiss'));
});

test('a wardrobe that cannot cope says so instead of failing', () => {
  const p = planTrip(byId('t-weiss'), { ...trip, rain: true });
  assert.ok(p.warnings.length >= 2);
  assert.ok(p.events.every((e) => !e.outfit));
  assert.deepEqual(planTrip([], trip).pieces, []);
});

test('the local model knows every type', () => {
  const labels = JSON.parse(readFileSync('src/server/labels.json', 'utf8')) as { type: [string, string][] };
  assert.deepEqual([...new Set(labels.type.map(([id]) => id))].sort(), [...TYPE_IDS].sort());
});

test('shortcuts for speed never change a result', () => {
  for (const rain of [false, true]) for (const [tMin, tMax] of [[-3, 2], [8, 15], [20, 29]]) {
    const ctx: Context = { occasion: 'alltag', tMin, tMax, rain, styles: [...styles], taste: learnTaste([{ ids: [wardrobe[0].id, wardrobe[5].id], value: 1 }]) };
    const all = generate(wardrobe, { ctx }), good = generate(wardrobe, { ctx, minScore: GOOD });
    const key = (o: { pieces: { id: string }[]; score: number }) => `${o.score} ${o.pieces.map((p) => p.id).join()}`;
    assert.deepEqual(good.map(key), all.filter((o) => o.score >= GOOD).map(key));
    for (const o of all.slice(0, 40)) assert.equal(scoreOutfit(o.pieces, ctx).score, o.score);
  }
  const base = { styles: [...styles] }, now = coverage(wardrobe, base);
  assert.deepEqual(pickGaps([0, 1, 2].flatMap((part) => tryIdeas(wardrobe, base, now, part, 3)), 8), findGaps(wardrobe, base));
});
