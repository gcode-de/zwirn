// Finds what is missing: which purchase would open the most new good outfits, and where.
import { info, needsIron, suits, type Fit, type Pattern, type Piece, type StyleTag, type TypeId } from './catalog.ts';
import { colorDistance, SWATCHES, type ColorName } from './color.ts';
import { generate, GOOD, outfitKey, uppers, type GenerateOptions } from './outfits.ts';
import { pairScorer, type Context, type OccasionId } from './score.ts';

export interface Situation { id: string; label: string; ctx: Context & { occasion: OccasionId } }

export const SITUATIONS: Situation[] = [
  { id: 'sommer', label: 'Sommertag bei 27°', ctx: { occasion: 'alltag', tMin: 19, tMax: 27 } },
  { id: 'sommerabend', label: 'Schicker Sommerabend', ctx: { occasion: 'ausgehen', tMin: 17, tMax: 24 } },
  { id: 'uebergang', label: 'Übergangszeit bei 15°', ctx: { occasion: 'alltag', tMin: 9, tMax: 16 } },
  { id: 'uebergang-schick', label: 'Smart Casual bei 14°', ctx: { occasion: 'ausgehen', tMin: 9, tMax: 15 } },
  { id: 'regen', label: 'Regentag bei 11°', ctx: { occasion: 'alltag', tMin: 7, tMax: 12, rain: true } },
  { id: 'arbeit', label: 'Büro bei 12°', ctx: { occasion: 'arbeit', tMin: 7, tMax: 14 } },
  { id: 'winter', label: 'Wintertag bei 1°', ctx: { occasion: 'alltag', tMin: -2, tMax: 3 } },
  { id: 'feier', label: 'Feier am Abend', ctx: { occasion: 'feier', tMin: 6, tMax: 14 } },
  { id: 'winter-schick', label: 'Schicker Winterabend', ctx: { occasion: 'ausgehen', tMin: -1, tMax: 4 } },
];

interface Idea { type: TypeId; color: ColorName; name: string; material: string; styles: StyleTag[]; hex?: string; pattern?: Pattern; fit?: Fit; only?: 'damen' }

const idea = (type: TypeId, color: ColorName, name: string, material: string, styles: StyleTag[], extra: Partial<Idea> = {}): Idea => ({ type, color, name, material, styles, ...extra });

/** Versatile basics worth buying. Kept short on purpose: no fashion one-offs. */
const IDEAS: Idea[] = [
  idea('tshirt', 'weiß', 'Weißes T-Shirt', 'Baumwolle', ['casual', 'smart']),
  idea('tshirt', 'navy', 'Navyfarbenes T-Shirt', 'Baumwolle', ['casual', 'smart']),
  idea('tshirt', 'schwarz', 'Schwarzes T-Shirt', 'Baumwolle', ['casual', 'smart']),
  idea('tshirt', 'grau', 'Graues T-Shirt', 'Baumwolle', ['casual'], { hex: '#a9acb0' }),
  idea('tshirt', 'oliv', 'Olivgrünes T-Shirt', 'Baumwolle', ['casual']),
  idea('longsleeve', 'navy', 'Navyfarbenes Longsleeve', 'Baumwolle', ['casual', 'smart']),
  idea('polo', 'navy', 'Navyfarbenes Polo', 'Baumwolle', ['smart']),
  idea('polo', 'weiß', 'Weißes Strickpolo', 'Strick', ['smart']),
  idea('hemd', 'weiß', 'Weißes Oxfordhemd', 'Baumwolle', ['smart', 'business']),
  idea('hemd', 'hellblau', 'Hellblaues Oxfordhemd', 'Baumwolle', ['smart', 'business']),
  idea('kurzarmhemd', 'beige', 'Leinenhemd mit kurzem Arm', 'Leinen', ['casual', 'smart']),
  idea('pullover', 'navy', 'Navyfarbener Feinstrickpullover', 'Wolle', ['smart', 'business']),
  idea('pullover', 'grau', 'Grauer Wollpullover', 'Wolle', ['casual', 'smart']),
  idea('pullover', 'beige', 'Beiger Strickpullover', 'Strick', ['casual', 'smart']),
  idea('hoodie', 'grau', 'Grauer Hoodie', 'Baumwolle', ['casual']),
  idea('sweatshirt', 'navy', 'Navyfarbenes Sweatshirt', 'Baumwolle', ['casual']),
  idea('cardigan', 'grau', 'Grauer Cardigan', 'Wolle', ['smart']),
  idea('overshirt', 'oliv', 'Olivgrünes Overshirt', 'Baumwolle', ['casual', 'smart']),
  idea('overshirt', 'navy', 'Navyfarbenes Overshirt', 'Baumwolle', ['casual', 'smart']),
  idea('jeansjacke', 'blau', 'Mittelblaue Jeansjacke', 'Denim', ['casual'], { hex: '#5d7da3' }),
  idea('sakko', 'navy', 'Unstrukturiertes Sakko in Navy', 'Wolle', ['smart', 'business']),
  idea('sakko', 'grau', 'Graues Sakko', 'Wolle', ['smart', 'business']),
  idea('lederjacke', 'schwarz', 'Schwarze Lederjacke', 'Leder', ['casual']),
  idea('bomberjacke', 'schwarz', 'Schwarze Bomberjacke', 'Synthetik', ['casual']),
  idea('uebergangsjacke', 'beige', 'Beige Harrington-Jacke', 'Baumwolle', ['casual', 'smart']),
  idea('regenjacke', 'navy', 'Schlichte Regenjacke in Navy', 'Synthetik', ['casual', 'smart']),
  idea('mantel', 'navy', 'Navyfarbener Wollmantel', 'Wolle', ['smart', 'business']),
  idea('mantel', 'beige', 'Camelfarbener Mantel', 'Wolle', ['smart'], { hex: '#b8945f' }),
  idea('winterjacke', 'schwarz', 'Schwarze Winterjacke', 'Synthetik', ['casual']),
  idea('winterjacke', 'oliv', 'Olivgrüner Parka', 'Synthetik', ['casual']),
  idea('jeans', 'navy', 'Dunkelblaue Jeans ohne Waschung', 'Denim', ['casual', 'smart'], { hex: '#26324a' }),
  idea('jeans', 'blau', 'Mittelblaue Jeans', 'Denim', ['casual'], { hex: '#5a7ba6' }),
  idea('jeans', 'schwarz', 'Schwarze Jeans', 'Denim', ['casual', 'smart']),
  idea('chino', 'beige', 'Beige Chino', 'Baumwolle', ['casual', 'smart', 'business']),
  idea('chino', 'navy', 'Navyfarbene Chino', 'Baumwolle', ['casual', 'smart', 'business']),
  idea('chino', 'oliv', 'Olivgrüne Chino', 'Baumwolle', ['casual', 'smart']),
  idea('stoffhose', 'grau', 'Graue Wollhose', 'Wolle', ['smart', 'business']),
  idea('shorts', 'beige', 'Beige Chino-Shorts', 'Baumwolle', ['casual', 'smart']),
  idea('shorts', 'navy', 'Navyfarbene Shorts', 'Baumwolle', ['casual', 'smart']),
  idea('sneaker', 'weiß', 'Weiße Ledersneaker', 'Leder', ['casual', 'smart']),
  idea('sneaker', 'schwarz', 'Schlichte schwarze Sneaker', 'Leder', ['casual']),
  idea('loafer', 'braun', 'Braune Loafer', 'Wildleder', ['smart']),
  idea('schnuerschuhe', 'braun', 'Braune Derbys', 'Leder', ['smart', 'business']),
  idea('boots', 'braun', 'Braune Chelsea Boots', 'Leder', ['casual', 'smart']),
  idea('boots', 'schwarz', 'Schwarze Boots', 'Leder', ['casual', 'smart']),
  idea('bluse', 'weiß', 'Weiße Bluse', 'Baumwolle', ['smart', 'business']),
  idea('bluse', 'hellblau', 'Hellblaue Bluse', 'Baumwolle', ['smart', 'business']),
  idea('traegertop', 'weiß', 'Weißes Top', 'Baumwolle', ['casual', 'smart']),
  idea('traegertop', 'schwarz', 'Schwarzes Top', 'Baumwolle', ['casual', 'smart']),
  idea('blazer', 'navy', 'Navyfarbener Blazer', 'Wolle', ['smart', 'business']),
  idea('blazer', 'beige', 'Beiger Blazer', 'Leinen', ['smart', 'business']),
  idea('kleid', 'schwarz', 'Schlichtes schwarzes Kleid', 'Synthetik', ['smart', 'business']),
  idea('kleid', 'navy', 'Navyfarbenes Hemdblusenkleid', 'Baumwolle', ['casual', 'smart']),
  idea('kleid', 'beige', 'Leichtes Sommerkleid', 'Leinen', ['casual']),
  idea('rock', 'schwarz', 'Schwarzer Midirock', 'Synthetik', ['smart', 'business']),
  idea('rock', 'blau', 'Jeansrock', 'Denim', ['casual'], { hex: '#5a7ba6' }),
  idea('pumps', 'schwarz', 'Schwarze Pumps', 'Leder', ['smart', 'business']),
  idea('ballerinas', 'beige', 'Beige Ballerinas', 'Leder', ['casual', 'smart']),
  idea('stiefel', 'braun', 'Braune Stiefel', 'Leder', ['casual', 'smart']),
  idea('sandalen', 'braun', 'Braune Ledersandalen', 'Leder', ['casual'], { only: 'damen' }),
];

export interface Coverage { situation: Situation; count: number }
export interface Gap {
  id: string;
  piece: Piece;
  name: string;
  /** New good outfits over all situations, each look counted once, coats ignored */
  newOutfits: number;
  /** Situations that profit most */
  helps: { situation: Situation; before: number; after: number }[];
  /** Existing pieces it combines with best */
  partners: string[];
}

const gain = (before: number, after: number) => Math.log2(1 + after) - Math.log2(1 + before);
/** Above this many good outfits a situation is covered and stops asking for more. */
export const ENOUGH = 12;

function count(wardrobe: Piece[], s: Situation, base: Context, pair: ReturnType<typeof pairScorer>, idea?: Piece, shared?: Map<Situation, Piece[][]>) {
  const o: GenerateOptions = { ctx: { ...base, ...s.ctx, inside: false }, minScore: GOOD, pair, stacks: 250, ...(idea && { fixed: [idea.id] }) };
  // New trousers or shoes meet the same upper halves every time
  if (idea && shared && ['bottom', 'shoes'].includes(info(idea).slot)) {
    if (!shared.has(s)) shared.set(s, uppers(wardrobe, o));
    o.upper = shared.get(s);
  }
  return generate(wardrobe, o);
}

export interface Survey {
  coverage: Coverage[];
  /** How many good outfits each piece takes part in, over all situations. Zero means it hangs around alone. */
  use: Map<string, number>;
}

/** Tries the wardrobe in every situation once. */
export function survey(wardrobe: Piece[], base: Context = {}): Survey {
  const pair = pairScorer(base.taste);
  const seen = new Set<string>();
  const use = new Map<string, number>(wardrobe.map((p) => [p.id, 0]));
  const coverage = SITUATIONS.map((situation) => {
    const good = count(wardrobe, situation, base, pair);
    for (const o of good) {
      const k = outfitKey(o.pieces.map((p) => p.id));
      if (seen.has(k)) continue;
      seen.add(k);
      for (const p of o.pieces) use.set(p.id, use.get(p.id)! + 1);
    }
    return { situation, count: good.length };
  });
  return { coverage, use };
}
export const coverage = (wardrobe: Piece[], base: Context = {}): Coverage[] => survey(wardrobe, base).coverage;

type Scored = Gap & { value: number };

export const findGaps = (wardrobe: Piece[], base: Context = {}, limit = 8, now: Coverage[] = coverage(wardrobe, base)): Gap[] =>
  pickGaps(tryIdeas(wardrobe, base, now), limit);

/** Rates every idea against the wardrobe. `part` of `parts` lets several workers share the list. */
export function tryIdeas(wardrobe: Piece[], base: Context, now: Coverage[], part = 0, parts = 1): Scored[] {
  const pair = pairScorer(base.taste);
  const styles = base.styles?.length ? base.styles : undefined;
  const shared = new Map<Situation, Piece[][]>();
  const scored: Scored[] = [];
  for (const [i, it] of IDEAS.entries()) {
    if (i % parts !== part) continue;
    if (styles && !it.styles.some((s) => styles.includes(s))) continue;
    if (!suits(base.fashion ?? 'herren', it.type) || (it.only && !['damen', 'alle'].includes(base.fashion ?? ''))) continue;
    const hex = it.hex ?? SWATCHES[it.color];
    const owned = wardrobe.some((p) => p.type === it.type && p.colors[0] && colorDistance(p.colors[0].hex, hex) < 0.13);
    if (owned) continue;
    const piece: Piece = { id: `idea:${it.type}:${it.color}:${it.material}`, type: it.type, colors: [{ hex, share: 1 }], pattern: it.pattern ?? 'uni', fit: it.fit ?? 'normal', material: it.material };
    // Nobody should buy what they avoid wearing
    if (['nie', 'selten'].includes(base.prefs?.[it.type] ?? '') || (base.noIron && needsIron(piece))) continue;
    const plus = [...wardrobe, piece];
    const seen = new Set<string>();
    const partner = new Map<string, number>();
    const helps: Gap['helps'] = [];
    let value = 0;
    for (const { situation, count: before } of now) {
      const fresh = count(plus, situation, base, pair, piece, shared);
      if (!fresh.length) continue;
      const after = before + fresh.length;
      helps.push({ situation, before, after });
      // Only thin situations decide the order, among equals the plain number of new outfits does
      if (before < ENOUGH) value += gain(before, after);
      for (const o of fresh) {
        // The same look with another coat on top is not a new look
        seen.add(o.pieces.filter((p) => p === piece || !['jacket', 'coat'].includes(info(p).slot)).map((p) => p.id).sort().join());
        for (const p of o.pieces) if (p.id !== piece.id) partner.set(p.id, (partner.get(p.id) ?? 0) + 1);
      }
    }
    if (!seen.size) continue;
    helps.sort((a, b) => gain(b.before, b.after) - gain(a.before, a.after));
    scored.push({
      id: piece.id, piece, name: it.name, newOutfits: seen.size, helps: helps.slice(0, 3), value,
      partners: [...partner].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id]) => id),
    });
  }
  return scored;
}

export function pickGaps(scored: Scored[], limit: number): Gap[] {
  const order = new Map(IDEAS.map((it, i) => [it.name, i]));
  scored.sort((a, b) => b.value - a.value || b.newOutfits - a.newOutfits || order.get(a.name)! - order.get(b.name)!);
  // Not three blue trousers in a row: at most two ideas per slot, one per type
  const perSlot = new Map<string, number>(), types = new Set<string>();
  const out: Gap[] = [];
  for (const { value: _value, ...g } of scored) {
    const slot = info(g.piece).slot;
    if (types.has(g.piece.type) || (perSlot.get(slot) ?? 0) >= 2) continue;
    types.add(g.piece.type);
    perSlot.set(slot, (perSlot.get(slot) ?? 0) + 1);
    out.push(g);
    if (out.length === limit) break;
  }
  return out;
}
