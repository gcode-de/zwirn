// Packs a trip: the smallest set of pieces that dresses every day well and still mixes freely.
import { info, rainproof, warmthOf, type Piece } from './catalog.ts';
import { addAccessories, bySlot, generate, GOOD, outfitKey, type Outfit } from './outfits.ts';
import { pairScorer, type Context, type OccasionId } from './score.ts';

export interface Trip {
  days: number;
  tMin: number;
  tMax: number;
  rain: boolean;
  /** How many days each activity takes place. Several on one day are fine. */
  activities: Partial<Record<OccasionId, number>>;
  /** Can clothes be washed on the way? */
  laundry: boolean;
  /** 'leicht' packs as little as possible, 'bequem' allows more change */
  luggage: 'leicht' | 'bequem';
  /** Pieces the user insists on, or never wants to take */
  pinned?: string[];
  excluded?: string[];
  /** How the traveller likes to dress. Trips are spent outdoors, so `inside` plays no part. */
  base?: Pick<Context, 'styles' | 'taste' | 'feel' | 'prefs' | 'noIron'>;
}

export interface TripEvent { day: number; occasion: OccasionId; outfit?: Outfit }
export interface Essential { name: string; count?: number }
export interface Packing {
  pieces: Piece[];
  /** What to wear on the way, because it takes most room in the bag */
  wear: string[];
  events: TripEvent[];
  /** Distinct good outfits the packed pieces allow */
  combos: number;
  essentials: Essential[];
  /** Plain sentences about what the wardrobe cannot cover */
  warnings: string[];
}

/** Spreads the activities evenly. Two on one day only when they do not fit otherwise, never the same one twice. */
function schedule(trip: Trip): TripEvent[] {
  const evening: OccasionId[] = ['ausgehen', 'feier'];
  const plan: OccasionId[][] = Array.from({ length: trip.days }, () => []);
  const wanted = (Object.entries(trip.activities) as [OccasionId, number][]).filter(([, n]) => n > 0)
    // Special plans pick their days first, plain days fill what is left, evenings come on top
    .sort(([a], [b]) => Number(evening.includes(a)) - Number(evening.includes(b)) || Number(a === 'alltag') - Number(b === 'alltag'));
  const daytime = (d: number) => plan[d].filter((x) => !evening.includes(x)).length;
  for (const [id, n] of wanted) {
    const night = evening.includes(id);
    for (let i = 0; i < Math.min(n, trip.days); i++) {
      const ideal = ((i + 0.5) * trip.days) / n - 0.5;
      const free = plan.map((_, d) => d).filter((d) => !plan[d].includes(id));
      const load = (d: number) => (night ? plan[d].length - daytime(d) : daytime(d));
      const d = free.sort((x, y) => load(x) - load(y) || Math.abs(x - ideal) - Math.abs(y - ideal))[0];
      plan[d].push(id);
    }
  }
  return plan.flatMap((list, day) => {
    const day1 = daytime(day) ? list : (['alltag', ...list] as OccasionId[]);
    return day1.sort((a, b) => Number(evening.includes(a)) - Number(evening.includes(b))).map((occasion) => ({ day, occasion }));
  });
}

const HEAVY = 3;

export function planTrip(wardrobe: Piece[], trip: Trip): Packing {
  const excluded = new Set(trip.excluded), pinned = new Set(trip.pinned);
  const usable = wardrobe.filter((p) => !excluded.has(p.id));
  const warnings: string[] = [];
  // Rain needs one waterproof layer, not a rain outfit for every day. It is packed first,
  // so the outfits can use it before a second jacket joins.
  if (trip.rain) {
    const target = trip.tMin < 5 ? 6 : 2;
    const off = (p: Piece) => Math.abs(warmthOf(p) - target);
    const coat = usable.filter((p) => ['jacket', 'coat'].includes(info(p).slot) && rainproof(p) && off(p) < 3.5).sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)) || off(a) - off(b))[0];
    if (coat) pinned.add(coat.id);
    else warnings.push(target > 3 ? 'Für Schnee und Regen fehlt dir eine warme, wasserdichte Jacke.' : 'Für Regen fehlt dir eine leichte, wasserdichte Jacke.');
  }

  const events = schedule(trip);
  const pair = pairScorer(trip.base?.taste);
  const ctxFor = (occasion: OccasionId): Context => ({ ...trip.base, inside: false, occasion, tMin: trip.tMin, tMax: trip.tMax, rain: false });

  const options = new Map<OccasionId, Outfit[]>();
  for (const { occasion } of events) {
    if (options.has(occasion)) continue;
    let list = generate(usable, { ctx: ctxFor(occasion), minScore: 50, pair, stacks: 400 });
    // Hot days and cool evenings: accept a compromise before leaving a day empty
    if (!list.length) list = generate(usable, { ctx: { ...ctxFor(occasion), tMin: undefined, tMax: undefined }, minScore: 40, pair, stacks: 200 });
    options.set(occasion, thin(list, 260));
  }

  // Washing once resets everything, every fourth day at most
  const loads = trip.laundry ? Math.max(1, Math.ceil(trip.days / 4)) : 1;
  // On cool days a shirt survives a second wearing
  const wears = (p: Piece) => (info(p).slot === 'top' && info(p).wears === 1 && trip.tMax < 20 ? 2 : info(p).wears) * loads;
  const luxury = trip.luggage === 'bequem' ? 0.55 : 1;
  const itemCost = (p: Piece) => (pinned.has(p.id) ? 0 : (7 + 3.2 * info(p).bulk + (info(p).slot === 'shoes' ? 9 : 0)) * luxury);

  type Plan = { chosen: (Outfit | undefined)[]; bag: Map<string, Piece>; cost: number };

  const build = (order: number[], jitter: () => number): Plan => {
    const bag = new Map<string, Piece>(usable.filter((p) => pinned.has(p.id)).map((p) => [p.id, p]));
    const used = new Map<string, number>();
    const seen = new Set<string>();
    const lastWorn = new Map<string, number>();
    const chosen: (Outfit | undefined)[] = Array(events.length);
    let cost = 0;
    for (const i of order) {
      let best: Outfit | undefined, bestCost = Infinity;
      for (const o of options.get(events[i].occasion)!) {
        let c = (100 - o.score) * 0.45 + jitter();
        for (const p of o.pieces) {
          if (!bag.has(p.id)) c += itemCost(p);
          if (lastWorn.get(p.id) !== events[i].day && (used.get(p.id) ?? 0) >= wears(p)) c += 60;
          // The same visible top two days in a row looks like no change at all
          if (!['shoes', 'jacket', 'coat'].includes(info(p).slot) && Math.abs((lastWorn.get(p.id) ?? -9) - events[i].day) === 1) c += info(p).slot === 'bottom' ? 2 : 6;
        }
        if (seen.has(outfitKey(o.pieces.map((p) => p.id)))) c += 14;
        if (c < bestCost) [best, bestCost] = [o, c];
      }
      if (!best) continue;
      chosen[i] = best;
      cost += bestCost;
      seen.add(outfitKey(best.pieces.map((p) => p.id)));
      for (const p of best.pieces) {
        bag.set(p.id, p);
        // Day and evening of the same date count as one wearing
        if (lastWorn.get(p.id) !== events[i].day) used.set(p.id, (used.get(p.id) ?? 0) + 1);
        lastWorn.set(p.id, events[i].day);
      }
    }
    return { chosen, bag, cost };
  };

  // Greedy with restarts. Seeded, so the same trip gives the same bag.
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const order = events.map((_, i) => i);
  // The pickiest occasions decide first, they have the fewest options
  const picky = [...order].sort((a, b) => options.get(events[a].occasion)!.length - options.get(events[b].occasion)!.length);
  let plan = build(picky, () => 0);
  for (let n = 0; n < 40; n++) {
    const shuffled = n % 2 ? picky : [...order].sort(() => rnd() - 0.5);
    const p = build(shuffled, () => rnd() * 9);
    if (p.cost < plan.cost) plan = p;
  }

  const bag = plan.bag;

  const s = bySlot(usable);
  if (trip.tMax >= 17 && ![...bag.values()].some((p) => p.type === 'sonnenbrille')) {
    const g = s.glasses[0];
    if (g) bag.set(g.id, g);
  }
  if ((trip.activities.strand ?? 0) > 0 && ![...bag.values()].some((p) => p.type === 'badehose' || p.type === 'badeanzug')) {
    const b = usable.find((p) => p.type === 'badehose' || p.type === 'badeanzug');
    if (b) bag.set(b.id, b);
  }
  if (trip.tMin < 4) for (const type of ['muetze', 'schal', 'handschuhe'] as const) {
    const p = usable.find((x) => x.type === type);
    if (p) bag.set(p.id, p);
  }

  const pieces = [...bag.values()];
  const combos = new Set<string>();
  for (const occasion of new Set(events.map((e) => e.occasion))) {
    for (const o of generate(pieces, { ctx: ctxFor(occasion), minScore: GOOD - 5, pair })) combos.add(outfitKey(o.pieces.map((p) => p.id)));
  }

  const missing = new Set<OccasionId>();
  const planned = events.map((e, i) => {
    const o = plan.chosen[i];
    if (!o) missing.add(e.occasion);
    return { ...e, outfit: o && addAccessories(o, pieces, ctxFor(e.occasion)) };
  });
  for (const m of missing) warnings.push(`Für „${labelOf(m)}“ findet sich kein passendes Outfit in deinem Schrank.`);
  const overused = [...countDays(events, plan.chosen)].filter(([p, days]) => days.size > wears(p));
  if (overused.length) warnings.push(`${overused.map(([p]) => info(p).label).filter(uniq).join(', ')}: zu wenig Wechsel für ${trip.days} Tage. Einmal waschen einplanen oder mehr davon mitnehmen.`);

  const bulky = pieces.filter((p) => ['jacket', 'coat', 'shoes', 'mid', 'dress', 'bottom'].includes(info(p).slot) && info(p).bulk >= HEAVY);
  const wear = (['coat', 'jacket', 'shoes', 'bottom'] as const).flatMap((slot) => bulky.filter((p) => info(p).slot === slot).sort((a, b) => info(b).bulk - info(a).bulk).slice(0, 1)).map((p) => p.id);

  return { pieces, wear, events: planned, combos: combos.size, essentials: essentials(trip, pieces), warnings };
}

const uniq = <T,>(v: T, i: number, a: T[]) => a.indexOf(v) === i;
const labelOf = (o: OccasionId) => ({ alltag: 'Alltag', arbeit: 'Arbeit', ausgehen: 'Ausgehen', feier: 'Feier', sport: 'Sport', strand: 'Strand', wandern: 'Wandern', zuhause: 'Zuhause' })[o];

function countDays(events: TripEvent[], chosen: (Outfit | undefined)[]) {
  const m = new Map<Piece, Set<number>>();
  chosen.forEach((o, i) => o?.pieces.forEach((p) => m.set(p, (m.get(p) ?? new Set()).add(events[i].day))));
  return m;
}

/** Keeps the best options but makes sure every piece appears, so small bags stay possible. */
function thin(list: Outfit[], n: number): Outfit[] {
  if (list.length <= n) return list;
  const keep = new Set(list.slice(0, n / 2));
  const count = new Map<string, number>();
  for (const o of list) {
    if (keep.size >= n) break;
    if (keep.has(o)) continue;
    if (o.pieces.some((p) => (count.get(p.id) ?? 0) < 6)) {
      keep.add(o);
      for (const p of o.pieces) count.set(p.id, (count.get(p.id) ?? 0) + 1);
    }
  }
  return [...keep];
}

function essentials(trip: Trip, pieces: Piece[]): Essential[] {
  const sets = trip.laundry ? Math.min(trip.days, 5) + 1 : trip.days + 1;
  const a = trip.activities;
  const list: Essential[] = [{ name: 'Unterwäsche', count: sets }, { name: 'Socken', count: sets }, { name: 'Schlafzeug' }, { name: 'Kulturbeutel' }, { name: 'Ladekabel' }];
  if ((a.arbeit ?? 0) + (a.feier ?? 0) + (a.ausgehen ?? 0) > 0) list.push({ name: 'Gürtel' });
  if (a.sport) list.push({ name: 'Sportsocken', count: Math.min(a.sport, sets) });
  if (a.strand) list.push({ name: 'Badetuch' }, { name: 'Sonnencreme' });
  else if (trip.tMax >= 24) list.push({ name: 'Sonnencreme' });
  if (a.wandern) list.push({ name: 'Wandersocken', count: Math.min(a.wandern, sets) }, { name: 'Tagesrucksack' });
  if (trip.rain) list.push({ name: 'Regenschirm' });
  if (trip.tMin < 4) list.push({ name: 'Handschuhe' });
  if (trip.tMax < 17 && pieces.some((p) => p.type === 'kleid' || p.type === 'rock')) list.push({ name: 'Strumpfhosen', count: Math.min(3, trip.days) });
  if (trip.laundry) list.push({ name: 'Reisewaschmittel' });
  return list;
}
