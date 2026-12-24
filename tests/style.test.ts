import assert from 'node:assert/strict';
import { test } from 'node:test';
import { colorName, SWATCHES } from '../src/style/color.ts';
import { coverage, findGaps, pickGaps, tryIdeas } from '../src/style/gaps.ts';
import { addAccessories, coatFor, diverse, generate, GOOD, learnTaste, lineup, missingFor, rankPartners } from '../src/style/outfits.ts';
import { scoreOutfit, warmthNeed, type Context } from '../src/style/score.ts';
import { readFileSync } from 'node:fs';
import { info, suits, TYPE_IDS, warmthOf, type Piece, type TypeId } from '../src/style/catalog.ts';
import { planTrip, type Trip } from '../src/style/trip.ts';
import { byId, hers, wardrobe } from './wardrobe.ts';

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

const trip: Trip = { days: 5, tMin: 12, tMax: 20, rain: false, activities: { alltag: 5 }, laundry: false, luggage: 'leicht', base: { styles: [...styles] } };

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
  for (const rain of [false, true]) for (const extra of [{}, { inside: true, feel: 4, noIron: true, prefs: { jeans: 'gern', chino: 'selten' } } as const]) for (const [tMin, tMax] of [[-3, 2], [8, 15], [20, 29]]) {
    const ctx: Context = { occasion: 'alltag', tMin, tMax, rain, styles: [...styles], taste: learnTaste([{ ids: [wardrobe[0].id, wardrobe[5].id], value: 1 }]), ...extra };
    const all = generate(wardrobe, { ctx }), good = generate(wardrobe, { ctx, minScore: GOOD });
    const key = (o: { pieces: { id: string }[]; score: number }) => `${o.score} ${o.pieces.map((p) => p.id).join()}`;
    assert.deepEqual(good.map(key), all.filter((o) => o.score >= GOOD).map(key));
    for (const o of all.slice(0, 40)) assert.equal(scoreOutfit(o.pieces, ctx).score, o.score);
  }
  const base = { styles: [...styles] }, now = coverage(wardrobe, base);
  assert.deepEqual(pickGaps([0, 1, 2].flatMap((part) => tryIdeas(wardrobe, base, now, part, 3)), 8), findGaps(wardrobe, base));
});

const at = (ctx: Context) => generate(wardrobe, { ctx: { styles: [...styles], inside: true, ...ctx }, minScore: 40 });
const typesOf = (o: { pieces: { type: string }[] }) => o.pieces.map((p) => p.type);

test('indoors the outfit suits the room and the coat comes on top', () => {
  const ctx: Context = { occasion: 'alltag', tMin: -2, tMax: 3, inside: true, styles: [...styles] };
  const top = at(ctx).slice(0, 200);
  assert.ok(top.length && top.every((o) => !typesOf(o).includes('winterjacke')));
  const dressed = addAccessories(top[0], wardrobe, ctx);
  assert.ok(typesOf(dressed).includes('winterjacke'));
  assert.equal(coatFor(top[0].pieces, wardrobe.filter((p) => p.type !== 'winterjacke'), ctx).lacks, 'warm');
  assert.equal(coatFor(top[0].pieces, wardrobe, { ...ctx, tMin: 19, tMax: 27 }).coat, undefined);
  // Nobody wears shorts in winter because the room is warm
  assert.ok(top.every((o) => !typesOf(o).includes('shorts')));
});

test('who never feels cold gets lighter outfits', () => {
  const warmth = (feel: number) => { const l = at({ occasion: 'alltag', tMin: 0, tMax: 5, feel }).slice(0, 100); return l.reduce((a, o) => a + o.pieces.filter((p) => ['top', 'mid', 'jacket'].includes(info(p).slot)).reduce((b, p) => b + warmthOf(p), 0), 0) / l.length; };
  assert.ok(warmth(7) < warmth(-4) - 0.5, `${warmth(7)} against ${warmth(-4)}`);
});

test('collars and vests stay away from hoodies', () => {
  const vest = { ...byId('winterjacke')[0], id: 'weste', type: 'steppweste' as const };
  for (const tMax of [3, 14]) for (const inside of [true, false]) for (const o of generate([...wardrobe, vest], { ctx: { occasion: 'alltag', tMin: tMax - 6, tMax, inside }, minScore: 40 })) {
    const t = typesOf(o);
    assert.ok(!(t.includes('hoodie') && (t.includes('hemd') || t.includes('steppweste'))), t.join());
  }
});

test('preferences reach every suggestion', () => {
  const day: Context = { occasion: 'arbeit', tMin: 8, tMax: 15 };
  const share = (ctx: Context) => at({ ...day, ...ctx }).slice(0, 60).filter((o) => typesOf(o).includes('hemd')).length;
  assert.ok(share({}) > 5 && share({ noIron: true }) < share({}) / 3);
  assert.equal(at({ ...day, prefs: { hemd: 'nie' } }).filter((o) => typesOf(o).includes('hemd')).length, 0);
  const free = wardrobe.map((p) => (p.type === 'hemd' ? { ...p, iron: false } : p));
  assert.ok(generate(free, { ctx: { ...day, inside: true, noIron: true } })[0].score >= at(day)[0].score);
  assert.ok(findGaps(wardrobe, { styles: [...styles], noIron: true }).every((g) => g.piece.type !== 'hemd'));
  // The user can still insist
  assert.ok(generate(wardrobe, { ctx: { ...day, prefs: { hemd: 'nie' } }, fixed: ['hemd-hellblau'] }).length > 0);
});

test('trousers worn for days lead the list, others follow', () => {
  const all = generate(wardrobe, { ctx: { occasion: 'alltag', tMin: 10, tMax: 16, styles: [...styles] }, minScore: 40 });
  const own = (o: { pieces: { id: string }[] }) => o.pieces.some((p) => p.id === 'chino-beige');
  const list = lineup(all, 12, 'chino-beige');
  assert.equal(list.length, 12);
  assert.deepEqual(list.map(own), [...Array(5).fill(true), ...Array(7).fill(false)]);
  assert.equal(new Set(list.map((o) => o.pieces.map((p) => p.id).sort().join())).size, 12);
  assert.deepEqual(lineup(all, 12, 'gibt-es-nicht'), lineup(all, 12));
});

test('hiking boots lead on a hike, whatever they do to the chinos', () => {
  const boots = { ...byId('laufschuhe')[0], id: 'wander', type: 'wanderschuhe' as const, warmth: undefined };
  const all = [...wardrobe, boots];
  for (const [tMin, tMax] of [[2, 6], [14, 24]]) {
    const list = lineup(generate(all, { ctx: { occasion: 'wandern', tMin, tMax, styles: [...styles] }, minScore: 40 }), 12);
    assert.ok(list.length >= 6, `${tMin}: ${list.length}`);
    // Sneakers stay at home as long as there are shoes with grip
    assert.ok(list.every((o) => o.pieces.some((p) => p === boots || p.type === 'boots')));
    assert.ok(list.slice(0, 5).some((o) => o.pieces.includes(boots)));
    assert.ok(list[0].score >= 70, `${tMin}: ${list[0].score}`);
    assert.ok(list.every((o) => !o.reasons.some((r) => /Linie der Hose|Trainingsoutfit/.test(r.text))));
  }
  // A pair marked by hand may come along, boots marked as unfit may not
  const marked = wardrobe.map((p) => (p.id === 'derby-braun' ? { ...p, trail: true, formality: 2.6 } : p.type === 'boots' ? { ...p, trail: false } : p));
  const own = generate(marked, { ctx: { occasion: 'wandern', tMin: 14, tMax: 22 }, minScore: 30 });
  assert.ok(own.length && own.every((o) => o.pieces.some((p) => p.id === 'derby-braun')));
  // Without them other shoes will do, and in everyday life the rule still holds
  assert.ok(generate(wardrobe, { ctx: { occasion: 'wandern', tMin: 8, tMax: 14 }, minScore: 12 }).length);
  assert.ok(!generate(all, { ctx: { occasion: 'alltag' }, minScore: 40 }).some((o) => o.pieces.includes(boots)));
});

test('merino leads on a hike, and shirts kept for sports stay out of everyday outfits', () => {
  const merino = { ...byId('t-weiss')[0], id: 'merino', material: 'Merino', active: true };
  const all = [...wardrobe, merino];
  const hike = generate(all, { ctx: { occasion: 'wandern', tMin: 14, tMax: 24, styles: [...styles] }, minScore: 40 });
  const best = (id: string) => hike.find((o) => o.pieces.some((p) => p.id === id))!;
  assert.ok(best('merino').score > best('t-weiss').score);
  assert.ok(best('merino').reasons.some((r) => r.good && /Merino/.test(r.text)));
  for (const occasion of ['alltag', 'arbeit', 'ausgehen'] as const) assert.ok(!generate(all, { ctx: { occasion } }).some((o) => o.pieces.includes(merino)), occasion);
  assert.ok(!rankPartners(all, byId('jeans-dunkel'), 'top').some((r) => r.piece === merino));
  assert.equal(missingFor(wardrobe.filter((p) => info(p).slot !== 'bottom'), { occasion: 'sport' }), 'Hose');
  assert.equal(missingFor(wardrobe, { occasion: 'alltag' }), undefined);
});

test('a dress replaces top and trousers', () => {
  const base = { styles: [...styles], inside: true, fashion: 'damen' as const };
  const of = (o: { pieces: { type: string }[] }, slot: string) => o.pieces.filter((p) => info(p as never).slot === slot).length;
  for (const [occasion, tMin, tMax] of [['alltag', 18, 28], ['arbeit', 8, 15], ['ausgehen', -2, 4], ['feier', 14, 22]] as const) {
    const all = generate(hers, { ctx: { ...base, occasion, tMin, tMax }, minScore: 40 });
    for (const o of all) {
      assert.equal(of(o, 'shoes'), 1);
      if (of(o, 'dress')) assert.equal(of(o, 'top') + of(o, 'bottom'), 0);
      else assert.equal(of(o, 'bottom'), 1);
    }
    assert.ok(all.some((o) => of(o, 'dress')) && all.some((o) => !of(o, 'dress')), occasion);
    assert.ok(!all.some((o) => o.pieces.some((p) => p.type === 'badeanzug')), occasion);
    assert.ok(all[0].score >= 85, `${occasion}: ${all[0].score}`);
  }
  // Locked pieces decide which of the two it is
  assert.ok(generate(hers, { ctx: base, fixed: ['h-jeans'] }).every((o) => !of(o, 'dress')));
  assert.ok(generate(hers, { ctx: base, fixed: ['h-t-weiss'] }).every((o) => !of(o, 'dress')));
  const fixed = generate(hers, { ctx: base, fixed: ['h-kleid-blumen'] });
  assert.ok(fixed.length && fixed.every((o) => o.pieces.some((p) => p.id === 'h-kleid-blumen')));
  assert.ok(rankPartners(hers, hers.filter((p) => ['h-jeans', 'h-t-weiss', 'h-pumps'].includes(p.id)), 'dress', base).every((r) => r.score > 0));
  const her = (...ids: string[]) => scoreOutfit(ids.map((id) => hers.find((p) => p.id === id)!), base).score;
  assert.ok(her('h-kleid-blumen', 'h-ballerinas') > her('h-kleid-blumen', 'h-laufschuhe') + 25);
  assert.ok(her('h-hoodie', 'h-leggings', 'h-sneaker') > her('h-bluse-weiss', 'h-leggings', 'h-pumps') + 25);
});

test('a kind of wardrobe only gets what belongs there', () => {
  assert.ok(!suits('herren', 'kleid') && suits('damen', 'kleid') && suits('alle', 'kleid') && !suits('damen', 'badehose') && suits('damen', 'jeans'));
  const names = (w: typeof hers, fashion?: 'herren' | 'damen') => findGaps(w, { styles: [...styles], fashion }, 60).map((g) => g.piece.type);
  assert.ok(names(wardrobe).every((t) => suits('herren', t)), 'nobody gets skirts unasked');
  assert.ok(names(hers.filter((p) => !['bluse', 'pumps', 'kleid'].includes(p.type)), 'damen').some((t) => ['bluse', 'pumps', 'kleid'].includes(t)));
  const trip = planTrip(hers, { days: 4, tMin: 8, tMax: 15, rain: false, activities: { alltag: 4, ausgehen: 2 }, laundry: false, luggage: 'leicht', base: { styles: [...styles] } });
  assert.ok(trip.events.every((e) => e.outfit), trip.warnings.join());
  assert.ok(!trip.pieces.some((p) => p.type === 'kleid' || p.type === 'rock') || trip.essentials.some((e) => e.name === 'Strumpfhosen'));
});

test('going out is smart casual, a party asks for a collar and proper shoes', () => {
  const add = (id: string, type: TypeId, hex: string, material: string): Piece => ({ id, type, colors: [{ hex, share: 1 }], pattern: 'uni', fit: 'normal', material });
  const all = [...wardrobe, add('stoff', 'sneaker', '#4d5468', 'Baumwolle'), add('regen', 'regenjacke', '#1c1c1e', 'Synthetik'), add('hose', 'stoffhose', '#364058', 'Wolle'), add('mantel', 'mantel', '#1e2538', 'Wolle')];
  // Shirts are rarely worn and need ironing, and still belong at a party
  const base: Context = { styles: [...styles], inside: true, noIron: true, prefs: { hemd: 'selten', tshirt: 'gern' } };
  const list = (occasion: 'ausgehen' | 'feier', x: Partial<Context>) => {
    const ctx = { ...base, occasion, ...x };
    return lineup(generate(all, { ctx, minScore: 40 }), 12).map((o) => addAccessories(o, all, ctx));
  };
  for (const x of [{ tMin: 1, tMax: 6 }, { tMin: 6, tMax: 12, rain: true }, { tMin: 16, tMax: 26 }]) {
    const party = list('feier', x), out = list('ausgehen', x);
    assert.ok(party.length >= 3 && out.length === 12);
    for (const o of party) {
      assert.ok(!typesOf(o).some((t) => ['tshirt', 'longsleeve', 'sneaker', 'jeans', 'regenjacke', 'hoodie'].includes(t)), typesOf(o).join());
      assert.ok(typesOf(o).some((t) => ['hemd', 'polo', 'pullover'].includes(t)));
    }
    assert.ok(typesOf(party[0]).includes('hemd') && party[0].score >= 80, `${typesOf(party[0]).join()} ${party[0].score}`);
    assert.ok(out.every((o) => !o.pieces.some((p) => ['stoff', 'regen', 't-print'].includes(p.id))));
    assert.ok(out.some((o) => typesOf(o).includes('hemd')) && out.some((o) => typesOf(o).includes('polo')) && out.some((o) => typesOf(o).includes('tshirt')));
  }
  const wet: Context = { ...base, occasion: 'ausgehen', tMin: 6, tMax: 12, rain: true };
  assert.equal(coatFor(byId('polo-navy', 'chino-beige', 'derby-braun'), all.filter((p) => p.type !== 'winterjacke'), wet).lacks, 'schirm');
  // Canvas shoes stay fine for every day, and a small wardrobe still gets something for the party
  assert.ok(generate(all, { ctx: { ...base, occasion: 'alltag' }, minScore: 70 }).some((o) => o.pieces.some((p) => p.id === 'stoff')));
  assert.ok(generate(byId('t-navy', 'jeans-dunkel', 'sneaker-weiss'), { ctx: { ...base, occasion: 'feier' } }).length);
  const suit = [add('s', 'sakko', '#1e2538', 'Wolle'), add('h', 'stoffhose', '#1e2538', 'Wolle')];
  assert.ok(scoreOutfit([...suit, ...byId('hemd-hellblau', 'derby-braun')], { occasion: 'feier' }).reasons.some((r) => r.good && /Anzug/.test(r.text)));
});
