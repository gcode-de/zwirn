// Scores an outfit from 0 to 100 and says why, in words a person would use.
import { formalityOf, hikes, info, kind, needsIron, performs, rainproof, TYPE_IDS, TYPES, warmthOf, type Piece, type Fashion, type Slot, type StyleTag, type TypeId } from './catalog.ts';
import { colorDistance, colorName, hueDistance, isNeutral, lch, type ColorName } from './color.ts';

export interface Reason { good: boolean; text: string; weight: number }

export type OccasionId = 'alltag' | 'arbeit' | 'ausgehen' | 'feier' | 'sport' | 'strand' | 'wandern' | 'zuhause';

export interface Occasion {
  label: string;
  /** Formality that fits without question */
  min: number;
  max: number;
  types?: TypeId[];
  avoid?: TypeId[];
  /** The shoes made for it */
  gear?: TypeId;
  /** How smart each piece has to be on its own: a blazer does not make up for beach shoes */
  floor?: Partial<Record<Slot, number>>;
  /** How much "rarely worn" and "needs ironing" still count for smart pieces, 0 to 1 */
  effort?: number;
}

export const OCCASIONS: Record<OccasionId, Occasion> = {
  alltag: { label: 'Alltag', min: 1.7, max: 3.3, avoid: ['sportshorts', 'badehose', 'badeanzug', 'wanderschuhe'] },
  arbeit: { label: 'Arbeit', min: 2.4, max: 3.9, avoid: ['tanktop', 'hoodie', 'leggings', 'badeanzug', 'jogginghose', 'sportshorts', 'badehose', 'shorts', 'jeansshorts', 'sandalen', 'laufschuhe', 'wanderschuhe', 'cap'], floor: { top: 1.9, shoes: 2.3 } },
  ausgehen: { label: 'Ausgehen', min: 2.4, max: 3.8, avoid: ['tanktop', 'leggings', 'badeanzug', 'jogginghose', 'sportshorts', 'badehose', 'laufschuhe', 'wanderschuhe', 'sandalen', 'hoodie', 'fleecejacke', 'regenjacke', 'jeansshorts', 'cap'], floor: { top: 2, mid: 2, jacket: 2, coat: 2, bottom: 2.2, shoes: 2.4 }, effort: 0.25 },
  feier: { label: 'Feier', min: 3.3, max: 5, avoid: ['tanktop', 'leggings', 'badeanzug', 'hoodie', 'sweatshirt', 'jogginghose', 'sportshorts', 'badehose', 'shorts', 'jeansshorts', 'laufschuhe', 'wanderschuhe', 'sandalen', 'cap', 'regenjacke', 'fleecejacke', 'jeansjacke', 'steppweste'], floor: { top: 2.7, mid: 2.9, jacket: 3.3, coat: 3, dress: 2.8, bottom: 2.9, shoes: 3.1 }, effort: 0 },
  sport: { label: 'Sport', min: 1, max: 1.8, types: ['laufschuhe', 'sportshorts', 'jogginghose', 'leggings', 'traegertop', 'tshirt', 'tanktop', 'longsleeve', 'hoodie', 'sweatshirt', 'fleecejacke', 'regenjacke', 'cap', 'tasche', 'sneaker'], gear: 'laufschuhe' },
  strand: { label: 'Strand', min: 1, max: 2.6, types: ['badehose', 'badeanzug', 'kleid', 'rock', 'traegertop', 'sportshorts', 'shorts', 'jeansshorts', 'tshirt', 'tanktop', 'kurzarmhemd', 'polo', 'hoodie', 'sweatshirt', 'sandalen', 'sneaker', 'loafer', 'sonnenbrille', 'cap', 'hut', 'tasche', 'overshirt'] },
  wandern: { label: 'Wandern', min: 1, max: 2.2, types: ['wanderschuhe', 'boots', 'laufschuhe', 'sneaker', 'tshirt', 'longsleeve', 'tanktop', 'polo', 'hoodie', 'sweatshirt', 'pullover', 'fleecejacke', 'regenjacke', 'winterjacke', 'uebergangsjacke', 'bomberjacke', 'steppweste', 'shorts', 'sportshorts', 'jogginghose', 'leggings', 'traegertop', 'chino', 'jeans', 'cap', 'muetze', 'sonnenbrille'], gear: 'wanderschuhe' },
  zuhause: { label: 'Zuhause', min: 1, max: 2.4, avoid: ['badehose', 'badeanzug', 'pumps'] },
};

/** How far a piece falls short of what the occasion asks of it. */
export const shortOf = (o: OccasionId | undefined, p: Piece) => Math.max(0, ((o && OCCASIONS[o].floor?.[info(p).slot]) ?? 0) - formalityOf(p));

export interface Context {
  occasion?: OccasionId;
  tMin?: number;
  tMax?: number;
  rain?: boolean;
  /** Preferred styles from the settings */
  styles?: StyleTag[];
  /** Learned from thumbs up and down, key from pairKey(), roughly -1 to 1 */
  taste?: ReadonlyMap<string, number>;
  /** Degrees the wearer feels warmer than most, negative when easily cold */
  feel?: number;
  /** Most of the day is spent indoors: dress for the room, the coat comes on top */
  inside?: boolean;
  prefs?: Prefs;
  /** Which purchases make sense */
  fashion?: Fashion;
  /** Rather nothing that needs ironing */
  noIron?: boolean;
}
export type Pref = 'nie' | 'selten' | 'gern';
export type Prefs = Partial<Record<TypeId, Pref>>;

const ROOM = 20.5;
/** Where sweat and wear do not matter */
const ACTIVE: OccasionId[] = ['sport', 'wandern', 'zuhause'];
/** Short trousers are no answer to the heat here */
const DRESSY: OccasionId[] = ['arbeit', 'ausgehen', 'feier'];
const OUTDOORS: OccasionId[] = ['sport', 'strand', 'wandern'];
export const isInside = (ctx: Context) => !!ctx.inside && !OUTDOORS.includes(ctx.occasion ?? 'alltag');

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

// ---------- Colour ----------

const pairOf = (a: ColorName, b: ColorName, x: ColorName, y: ColorName) => (a === x && b === y) || (a === y && b === x);

/** [score, reason]. Curated pairs first, colour wheel for the rest. */
function neutralPair(a: ColorName, b: ColorName): [number, string?] {
  const p = (x: ColorName, y: ColorName) => pairOf(a, b, x, y);
  if (p('navy', 'beige')) return [0.95, 'Navy und Beige sind ein sicherer Klassiker'];
  if (p('navy', 'weiß')) return [0.9, 'Navy und Weiß wirkt frisch'];
  if (p('navy', 'braun')) return [0.8, 'Braun wärmt Navy schön auf'];
  if (p('navy', 'grau')) return [0.75, 'Navy und Grau passen ruhig zusammen'];
  if (p('oliv', 'beige')) return [0.75, 'Oliv und Beige sind ein stimmiges Erdton-Paar'];
  if (p('oliv', 'weiß')) return [0.75, 'Weiß macht Oliv frisch'];
  if (p('oliv', 'schwarz')) return [0.65, 'Oliv und Schwarz wirkt reduziert'];
  if (p('oliv', 'navy')) return [0.6];
  if (p('oliv', 'braun')) return [0.6, 'Oliv und Braun bleiben in einer Erdton-Familie'];
  if (p('oliv', 'grau')) return [0.4];
  if (p('schwarz', 'weiß')) return [0.75, 'Schwarz und Weiß geben klaren Kontrast'];
  if (p('schwarz', 'grau')) return [0.65, 'Schwarz und Grau sind schlicht und sicher'];
  if (p('schwarz', 'beige')) return [0.6, 'Schwarz und Beige wirkt modern'];
  if (p('schwarz', 'braun')) return [-0.3, 'Schwarz und Braun beißen sich leicht'];
  if (p('schwarz', 'navy')) return [-0.15, 'Schwarz und Navy sind schwer zu unterscheiden'];
  if (p('weiß', 'beige')) return [0.7, 'Weiß und Beige wirkt leicht und sommerlich'];
  if (p('weiß', 'grau')) return [0.6];
  if (p('weiß', 'braun')) return [0.65];
  if (p('grau', 'beige')) return [0.3];
  if (p('grau', 'braun')) return [0.3];
  if (p('braun', 'beige')) return [0.7, 'Braun und Beige liegen Ton in Ton'];
  return [0.4];
}

const isDenim = (p: Piece) => p.material === 'Denim' || p.type === 'jeans' || p.type === 'jeansjacke' || p.type === 'jeansshorts';
const mainHex = (p: Piece) => p.colors[0]?.hex ?? '#8d9094';

/** Jacket and trousers cut from the same cloth */
export const isSuit = (a: Piece, b: Piece): boolean =>
  kind(a) === 'sakko' ? b.type === 'stoffhose' && a.material === b.material && a.pattern === b.pattern && colorDistance(mainHex(a), mainHex(b)) < 0.03 : kind(b) === 'sakko' && isSuit(b, a);

export function colorPair(a: Piece, b: Piece): [number, string?] {
  const ha = mainHex(a), hb = mainHex(b);
  const na = colorName(ha), nb = colorName(hb);
  const x = lch(ha), y = lch(hb);
  const dl = Math.abs(x.l - y.l);

  // Blue denim behaves like a neutral
  const denimA = isDenim(a) && x.h > 200 && x.h < 300, denimB = isDenim(b) && y.h > 200 && y.h < 300;
  if (denimA && denimB) {
    return dl < 0.1 ? [-0.7, 'Zweimal Denim im gleichen Ton wirkt wie ein Overall'] : [0.25, 'Denim auf Denim klappt, weil die Waschungen verschieden sind'];
  }
  if (denimA || denimB) {
    const other = denimA ? nb : na;
    if (other === 'weiß') return [0.9, 'Weiß zu Denim geht immer'];
    if (other === 'grau' || other === 'beige' || other === 'braun' || other === 'oliv') return [0.75, `Denim und ${cap(other)} passen immer`];
    if (other === 'schwarz') return [0.55];
    if (other === 'navy' || other === 'blau') return dl > 0.18 ? [0.35] : [-0.1, 'Blau und Denim liegen zu nah beieinander'];
    return [0.5];
  }

  if (isSuit(a, b)) return [0.95, 'Sakko und Hose bilden einen Anzug'];
  const neutralA = isNeutral(ha), neutralB = isNeutral(hb);
  if (na === nb) {
    if (na === 'schwarz') return [0.55, 'Ganz in Schwarz wirkt entschieden'];
    if (na === 'weiß') return [0.35];
    if (dl > 0.12) return [0.6, `Zwei Töne ${cap(na)} ergeben einen Ton-in-Ton-Look`];
    return neutralA ? [0.1] : [-0.35, `Zweimal fast das gleiche ${cap(na)} wirkt wie ein verfehltes Set`];
  }
  if (neutralA && neutralB) return neutralPair(na, nb);
  if (neutralA || neutralB) {
    const strong = (neutralA ? y : x).c;
    const n = neutralA ? na : nb;
    if (n === 'braun' && strong > 0.13) return [0.2];
    return [strong > 0.16 ? 0.45 : 0.6, `${cap(neutralA ? nb : na)} bekommt mit ${cap(n)} einen ruhigen Partner`];
  }
  const dh = hueDistance(x.h, y.h);
  const muted = (x.c + y.c) / 2 < 0.09;
  if (dh < 28) return dl > 0.14 ? [0.5, 'Zwei Töne derselben Farbe'] : [-0.2, 'Die Farben sind fast, aber nicht ganz gleich'];
  if (dh < 65) return [muted ? 0.35 : 0.1];
  if (dh < 140) return muted ? [-0.05] : [-0.6, `${cap(na)} und ${cap(nb)} streiten um Aufmerksamkeit`];
  return muted ? [0.4, 'Gedeckte Komplementärfarben, das sieht gewollt aus'] : [-0.25, 'Zwei kräftige Gegenfarben sind viel auf einmal'];
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- Which types belong together ----------

type Rule = [a: TypeId[], b: TypeId[], score: number, text?: string];
const RULES: Rule[] = [
  [['sakko'], ['tshirt'], 0.5, 'Sakko über T-Shirt ist der Kern von Smart Casual'],
  [['sakko'], ['hemd'], 0.6, 'Sakko und Hemd gehören zusammen'],
  [['sakko'], ['polo'], 0.3],
  [['sakko'], ['pullover'], 0.5, 'Feinstrick unter dem Sakko wirkt souverän'],
  [['sakko'], ['hoodie'], -0.5, 'Hoodie unter Sakko gelingt selten'],
  [['sakko'], ['sweatshirt', 'tanktop'], -0.6, 'Das Oberteil ist zu sportlich fürs Sakko'],
  [['sakko'], ['shorts', 'jeansshorts'], -0.95, 'Sakko und kurze Hose passen im Alltag nicht zusammen'],
  [['sakko'], ['jogginghose', 'sportshorts', 'badehose'], -1.4, 'Sakko und Sporthose schließen sich aus'],
  [['sakko', 'mantel'], ['laufschuhe', 'wanderschuhe', 'sandalen'], -1, 'Die Schuhe ziehen den Look nach unten'],
  [['sakko'], ['jeans'], 0.35, 'Jeans nimmt dem Sakko die Strenge'],
  [['sakko'], ['chino', 'stoffhose'], 0.45],
  [['sakko'], ['sneaker'], 0.15],
  [['sakko'], ['cap'], -0.7, 'Cap und Sakko widersprechen sich'],
  [['jeansjacke'], ['chino'], 0.5, 'Jeansjacke zur Chino ist lässig und trotzdem aufgeräumt'],
  [['jeansjacke'], ['tshirt', 'hoodie', 'sweatshirt', 'longsleeve'], 0.35],
  [['jeansjacke'], ['stoffhose', 'schnuerschuhe'], -0.5, 'Jeansjacke ist dafür zu leger'],
  [['jeansjacke'], ['hemd'], 0.1],
  [['jeansjacke', 'bomberjacke', 'lederjacke'], ['jogginghose'], -0.1],
  [['lederjacke'], ['jeans'], 0.5, 'Lederjacke und Jeans sind ein Klassiker'],
  [['lederjacke'], ['boots'], 0.5, 'Boots greifen die Lederjacke auf'],
  [['lederjacke'], ['shorts', 'jeansshorts', 'sandalen'], -0.8, 'Lederjacke und Sommerteile passen nicht zusammen'],
  [['bomberjacke', 'uebergangsjacke'], ['chino', 'jeans'], 0.35],
  [['bomberjacke'], ['stoffhose'], -0.1],
  [['overshirt'], ['tshirt'], 0.5, 'Overshirt über T-Shirt gibt Tiefe ohne Aufwand'],
  [['overshirt'], ['hemd', 'kurzarmhemd', 'polo'], -0.5, 'Zwei Kragen übereinander wirken unruhig'],
  [['mantel'], ['pullover', 'hemd'], 0.45, 'Mantel und Strick oder Hemd ergeben eine klare Winterlinie'],
  [['mantel'], ['shorts', 'jeansshorts', 'jogginghose', 'sportshorts', 'badehose'], -1.2, 'Mantel und diese Hose passen nicht zusammen'],
  [['mantel'], ['sneaker'], 0.2],
  [['mantel'], ['boots', 'schnuerschuhe'], 0.4],
  [['winterjacke'], ['shorts', 'jeansshorts', 'sportshorts', 'badehose', 'sandalen'], -1.5, 'Winterjacke und Sommerteile schließen sich aus'],
  [['steppweste'], ['hemd', 'pullover', 'longsleeve'], 0.3],
  [['steppweste'], ['hoodie', 'sweatshirt'], -1.1, 'Weste und Hoodie passen nicht zusammen'],
  [['steppweste'], ['tshirt', 'tanktop'], -0.2, 'Unter der Weste fehlen lange Ärmel'],
  [['hemd'], ['chino'], 0.5, 'Hemd und Chino sind verlässlich Smart Casual'],
  [['hemd'], ['stoffhose'], 0.5],
  [['hemd'], ['jeans'], 0.35],
  [['hemd'], ['shorts'], -0.15],
  [['hemd'], ['jogginghose', 'sportshorts', 'badehose'], -1, 'Hemd und Sporthose passen nicht zusammen'],
  [['hemd'], ['laufschuhe', 'wanderschuhe', 'sandalen'], -0.6, 'Zum Hemd wirken die Schuhe zu sportlich'],
  [['hemd'], ['pullover', 'cardigan'], 0.45, 'Hemdkragen unterm Strick gibt Struktur'],
  [['hemd', 'polo', 'kurzarmhemd'], ['hoodie', 'sweatshirt'], -1.1, 'Hemdkragen und sportlicher Sweater passen nicht zusammen'],
  [['fleecejacke'], ['tshirt', 'longsleeve'], 0.35, 'Fleece über dem Shirt ist unkompliziert warm'],
  [['fleecejacke'], ['hemd', 'kurzarmhemd', 'polo'], -0.4, 'Fleece über dem Kragen wirkt zufällig'],
  [['fleecejacke'], ['hoodie', 'sweatshirt', 'pullover', 'cardigan'], -0.6, 'Fleece über Strick oder Sweater trägt zu dick auf'],
  [['fleecejacke'], ['stoffhose', 'schnuerschuhe', 'loafer'], -0.7, 'Fleece ist dafür zu sportlich'],
  [['fleecejacke'], ['jeans', 'jogginghose', 'boots', 'wanderschuhe'], 0.3],
  [['polo'], ['chino', 'shorts'], 0.45, 'Polo und Chino spielen in derselben Liga'],
  [['polo'], ['jogginghose'], -0.4],
  [['polo'], ['pullover', 'cardigan'], -0.1],
  [['kurzarmhemd'], ['shorts', 'chino', 'jeansshorts'], 0.4, 'Kurzarmhemd passt zum Sommer-Look'],
  [['tshirt'], ['jeans'], 0.4],
  [['tshirt'], ['chino', 'shorts', 'jeansshorts'], 0.35],
  [['tshirt'], ['stoffhose'], 0.2],
  [['tshirt'], ['cardigan'], 0.35],
  [['tshirt'], ['jogginghose', 'sportshorts'], 0.2],
  [['tanktop'], ['jeans', 'chino', 'stoffhose'], -0.4, 'Tanktop zur langen Hose wirkt unfertig'],
  [['tanktop'], ['shorts', 'sportshorts', 'badehose', 'jeansshorts'], 0.2],
  [['hoodie', 'sweatshirt'], ['jeans', 'jogginghose'], 0.35],
  [['hoodie', 'sweatshirt'], ['chino'], 0.2],
  [['hoodie', 'sweatshirt'], ['stoffhose', 'schnuerschuhe', 'loafer'], -0.6, 'Sportliches Oberteil trifft auf elegante Teile'],
  [['pullover', 'cardigan'], ['chino', 'jeans', 'stoffhose'], 0.4],
  [['pullover', 'cardigan'], ['jogginghose', 'sportshorts', 'badehose'], -0.5],
  [['jeans', 'chino'], ['sneaker'], 0.4],
  [['jeans', 'chino'], ['boots'], 0.4, 'Boots geben der Hose einen sauberen Abschluss'],
  [['chino', 'stoffhose'], ['loafer'], 0.5, 'Loafer heben die Hose eine Stufe an'],
  [['jeans'], ['loafer'], 0.25],
  [['chino', 'stoffhose'], ['schnuerschuhe'], 0.45],
  [['jeans'], ['schnuerschuhe'], 0.05],
  [['stoffhose'], ['sneaker'], 0.05],
  [['stoffhose', 'chino'], ['laufschuhe', 'wanderschuhe'], -0.8, 'Laufschuhe zerstören die Linie der Hose'],
  [['jeans'], ['laufschuhe', 'wanderschuhe'], -0.4, 'Sportschuhe wirken zur Jeans beiläufig'],
  [['jeans', 'chino', 'stoffhose'], ['sandalen'], -0.6, 'Sandalen zur langen Hose sind heikel'],
  [['shorts', 'jeansshorts'], ['sneaker'], 0.45],
  [['shorts'], ['loafer'], 0.4, 'Loafer ohne sichtbare Socken machen Shorts erwachsen'],
  [['shorts', 'jeansshorts', 'badehose'], ['sandalen'], 0.3],
  [['shorts', 'jeansshorts', 'sportshorts', 'badehose'], ['boots', 'schnuerschuhe'], -0.9, 'Kurze Hose und schwere Schuhe passen nicht zusammen'],
  [['jogginghose', 'sportshorts'], ['laufschuhe', 'sneaker'], 0.35],
  [['jogginghose', 'sportshorts'], ['loafer', 'schnuerschuhe', 'boots'], -1, 'Sporthose und Lederschuhe passen nicht zusammen'],
  [['badehose'], ['sneaker'], -0.2],
  [['shorts', 'jeansshorts'], ['laufschuhe', 'wanderschuhe'], -0.3, 'Sportschuhe machen die Shorts zum Trainingsoutfit'],
  [['winterjacke', 'bomberjacke', 'uebergangsjacke'], ['jogginghose'], -0.15],

  [['kleid'], ['blazer'], 0.45, 'Ein Blazer macht das Kleid bürotauglich'],
  [['kleid'], ['jeansjacke'], 0.5, 'Die Jeansjacke nimmt dem Kleid die Strenge'],
  [['kleid'], ['lederjacke'], 0.45, 'Kleid und Lederjacke, weich trifft hart'],
  [['kleid'], ['cardigan'], 0.45, 'Ein Cardigan überm Kleid wärmt, ohne es zu verstecken'],
  [['kleid'], ['mantel'], 0.45],
  [['kleid'], ['bomberjacke', 'uebergangsjacke'], 0.15],
  [['kleid', 'rock'], ['fleecejacke', 'steppweste'], -0.6, 'Das wirkt zusammengewürfelt'],
  [['kleid'], ['hoodie', 'sweatshirt'], -0.5, 'Der Sweater drückt das Kleid platt'],
  [['kleid', 'rock'], ['laufschuhe', 'wanderschuhe'], -0.9, 'Sportschuhe holen den Look ins Fitnessstudio'],
  [['kleid'], ['sneaker'], 0.35, 'Sneaker machen das Kleid alltagstauglich'],
  [['kleid', 'rock'], ['stiefel'], 0.5, 'Stiefel und Saum ergeben eine klare Linie'],
  [['kleid', 'rock'], ['boots'], 0.4, 'Boots erden den Look'],
  [['kleid', 'rock'], ['pumps'], 0.5, 'Pumps strecken die Linie'],
  [['kleid', 'rock'], ['loafer'], 0.4],
  [['kleid', 'rock'], ['sandalen'], 0.4, 'Mit Sandalen bleibt es sommerlich leicht'],
  [['kleid', 'rock'], ['schnuerschuhe'], 0.1],
  [['rock'], ['bluse'], 0.5, 'Bluse und Rock sind zeitlos'],
  [['rock'], ['hemd', 'longsleeve'], 0.35],
  [['rock'], ['tshirt', 'traegertop'], 0.4, 'Ein schlichtes Oberteil lässt dem Rock den Auftritt'],
  [['rock'], ['pullover', 'cardigan'], 0.5, 'Strick und Rock ergeben einen schönen Gegensatz'],
  [['rock'], ['hoodie'], -0.35, 'Der Hoodie ist zu massig für den Rock'],
  [['rock'], ['polo', 'tanktop'], -0.1],
  [['rock'], ['sakko', 'jeansjacke', 'lederjacke'], 0.45],
  [['rock'], ['sneaker'], 0.25],
  [['leggings'], ['hoodie', 'sweatshirt'], 0.35, 'Weiter Sweater und schmale Leggings gleichen sich aus'],
  [['leggings'], ['pullover', 'cardigan'], 0.25],
  [['leggings'], ['hemd', 'bluse', 'polo'], -0.45, 'Leggings sind dafür zu sportlich'],
  [['leggings'], ['sakko', 'stoffhose'], -0.7, 'Leggings und Blazer reden aneinander vorbei'],
  [['leggings'], ['laufschuhe', 'sneaker'], 0.35],
  [['leggings'], ['boots', 'stiefel'], 0.3],
  [['leggings'], ['pumps', 'loafer', 'schnuerschuhe'], -0.8, 'Leggings und elegante Schuhe passen nicht zusammen'],
  [['bluse'], ['jeans'], 0.45, 'Bluse und Jeans halten die Balance aus schick und lässig'],
  [['traegertop'], ['jeans', 'chino', 'stoffhose', 'shorts', 'jeansshorts'], 0.4],
  [['traegertop'], ['cardigan', 'sakko', 'overshirt'], 0.5, 'Schmales Top unter offener Schicht, das sitzt'],
  [['pumps'], ['jeans'], 0.4, 'Pumps heben die Jeans auf Abendniveau'],
  [['pumps'], ['chino', 'stoffhose', 'sakko', 'mantel', 'bluse'], 0.4],
  [['pumps'], ['shorts', 'jeansshorts'], -0.6, 'Kurze Hose und Pumps sind schwer zu tragen'],
  [['pumps'], ['jogginghose', 'sportshorts', 'badehose', 'badeanzug'], -1.4, 'Pumps und Sportkleidung schließen sich aus'],
  [['pumps'], ['hoodie', 'sweatshirt', 'fleecejacke'], -0.6, 'Sportliches Oberteil trifft auf elegante Schuhe'],
  [['ballerinas'], ['jeans', 'chino'], 0.45, 'Ballerinas halten die Hose leicht'],
  [['stiefel'], ['jeans'], 0.45, 'Stiefel über der Jeans machen ein schmales Bein'],
  [['stiefel'], ['chino', 'stoffhose'], -0.1],
  [['badeanzug'], ['sandalen', 'overshirt'], 0.3],
  [['badeanzug'], ['sneaker', 'loafer'], -0.2],
];

const RULE_MAP = new Map<string, [number, string?]>();
for (const [as, bs, score, text] of RULES) for (const a of as) for (const b of bs) RULE_MAP.set(pairKey(a, b), [score, text]);
// Cousins borrow what has no rule of its own. A sentence that names the other type would be wrong, so it goes.
const OWN = new Map(RULE_MAP);
for (const a of TYPE_IDS) for (const b of TYPE_IDS) {
  const key = pairKey(a, b), ka = kind({ type: a }), kb = kind({ type: b });
  if (OWN.has(key) || (ka === a && kb === b)) continue;
  const from = OWN.get(pairKey(ka, b)) ?? OWN.get(pairKey(a, kb)) ?? OWN.get(pairKey(ka, kb));
  if (!from) continue;
  const names = [ka !== a && TYPES[ka].label, kb !== b && TYPES[kb].label].filter((x) => !!x) as string[];
  const text = from[1] && names.some((n) => from[1]!.toLowerCase().includes(n.toLowerCase())) ? (from[0] < 0 ? `${TYPES[a].label} und ${TYPES[b].label} passen schlecht zusammen` : undefined) : from[1];
  RULE_MAP.set(key, [from[0], text]);
}

// ---------- Pair score, cached per run ----------

/** How well shoes do the job on a hike or at sports: 2 made for it, 1 good enough, 0 neither. */
export const geared = (o: OccasionId | undefined, p: Piece): 0 | 1 | 2 =>
  !o || !OCCASIONS[o].gear || info(p).slot !== 'shoes' || (o === 'wandern' && !hikes(p)) ? 0 : p.type === OCCASIONS[o].gear ? 2 : o === 'wandern' ? 1 : 0;
/** On a hike nobody cares whether hiking boots suit the chinos: the right shoes break no style rule. */
export const madeFor = (ctx: Context, a: Piece, b: Piece) => geared(ctx.occasion, a) + geared(ctx.occasion, b) > 0;
/** Does the type belong to the occasion at all? */
export const belongs = (o: OccasionId, p: Piece) => (!p.active || ACTIVE.includes(o)) && (geared(o, p) > 0 || !(OCCASIONS[o].avoid?.includes(p.type) || (OCCASIONS[o].types && !OCCASIONS[o].types.includes(p.type))));

/** How much a pair's colours matter. Neighbours on the body count more. */
function pairWeight(a: Piece, b: Piece): number {
  const s = new Set([info(a).slot, info(b).slot]);
  if (s.has('glasses') || s.has('extra')) return 0.15;
  // Either one alone is the outer layer; together the coat is only on outdoors
  if (s.has('coat') && s.has('jacket')) return 0.4;
  if (s.has('coat')) return s.has('bottom') || s.has('dress') ? 0.85 : s.has('shoes') ? 0.3 : 0.8;
  if (s.has('dress')) return s.has('shoes') || s.has('jacket') ? 0.9 : 0.7;
  if (s.has('top') && s.has('bottom')) return 1;
  if (s.has('mid') && s.has('bottom')) return 1;
  if (s.has('bottom') && s.has('shoes')) return 0.8;
  if (s.has('jacket') && s.has('bottom')) return 0.85;
  if (s.has('jacket') && (s.has('top') || s.has('mid'))) return 0.8;
  if (s.has('top') && s.has('mid')) return 0.45;
  return 0.3; // shoes with the upper body
}

export interface PairScore {
  /** Colour harmony, -1 to 1 */
  color: number;
  /** How much the colours of these two matter to each other */
  weight: number;
  /** Do the types belong together? */
  rule: number;
  taste: number;
  reasons: Reason[];
  /** The one of the reasons that names a broken rule */
  clash?: Reason;
}

export function scorePair(a: Piece, b: Piece, taste?: ReadonlyMap<string, number>): PairScore {
  const reasons: Reason[] = [];
  const weight = pairWeight(a, b);
  const [color, ct] = colorPair(a, b);
  if (ct && Math.abs(color * weight) > 0.12) reasons.push({ good: color > 0, text: ct, weight: Math.abs(color * weight) });
  const [rule, rt] = RULE_MAP.get(pairKey(a.type, b.type)) ?? [0];
  const why: Reason | undefined = rt ? { good: rule > 0, text: rt, weight: Math.abs(rule) * (rule < 0 ? 1.5 : 1) } : undefined;
  if (why) reasons.push(why);
  const learned = taste?.get(pairKey(a.id, b.id)) ?? 0;
  if (learned) reasons.push({ good: learned > 0, text: learned > 0 ? 'Diese Kombination mochtest du schon' : 'Diese Kombination gefiel dir zuletzt nicht', weight: Math.abs(learned) });
  return { color, weight, rule, taste: learned, reasons, ...(why && rule < 0 && { clash: why }) };
}

/** Memoises pair scores for one wardrobe so thousands of outfits stay fast. */
export function pairScorer(taste?: ReadonlyMap<string, number>) {
  const memo = new Map<Piece, Map<Piece, PairScore>>();
  const row = (p: Piece) => {
    let r = memo.get(p);
    if (!r) memo.set(p, (r = new Map()));
    return r;
  };
  return (a: Piece, b: Piece): PairScore => {
    const r = row(a);
    let v = r.get(b);
    if (!v) {
      r.set(b, (v = scorePair(a, b, taste)));
      row(b).set(a, v);
    }
    return v;
  };
}
export type PairFn = ReturnType<typeof pairScorer>;

// ---------- Weather ----------

/** Upper body insulation that feels right at a temperature. */
const WARMTH_NEED: [t: number, points: number][] = [[-10, 12.5], [-5, 11], [0, 9.8], [5, 8], [10, 6], [14, 4.4], [18, 3], [22, 1.6], [26, 1], [32, 0.7]];

const needed = new Map<number, number>();
export function warmthNeed(t: number): number {
  let v = needed.get(t);
  if (v === undefined) {
    if (needed.size > 500) needed.clear();
    needed.set(t, (v = interpolate(t)));
  }
  return v;
}
function interpolate(t: number): number {
  const first = WARMTH_NEED[0], last = WARMTH_NEED[WARMTH_NEED.length - 1];
  if (t <= first[0]) return first[1];
  if (t >= last[0]) return last[1];
  const i = WARMTH_NEED.findIndex(([x]) => x > t);
  const [t0, p0] = WARMTH_NEED[i - 1], [t1, p1] = WARMTH_NEED[i];
  return p0 + ((t - t0) / (t1 - t0)) * (p1 - p0);
}

const range = (ctx: Context): [number, number] => {
  const tMax = ctx.tMax ?? ctx.tMin!;
  const feel = ctx.feel ?? 0;
  return [Math.min(ctx.tMin ?? tMax, tMax) + feel, tMax + feel];
};
type Add = (d: number, text?: string | false) => void;

/** Indoors the room decides how much to wear. The coat only has to do its job on the way. */
function room(core: number, worn: number, total: number, ctx: Context, tMin: number, tMax: number, explain: boolean, add: Add) {
  const need = warmthNeed(Math.max(ROOM + (ctx.feel ?? 0), tMax));
  const missing = need - worn, excess = core - need, thick = worn - need;
  // On hot days no room is cool enough for a second layer
  const slack = Math.min(1, Math.max(0.3, 1 - (tMax - 21) / 8));
  if (missing > 1.4) add(-0.4 * (missing - 0.9), 'Drinnen könnte das etwas frisch werden');
  if (excess > 2.3 * slack) add(-0.45 * (excess - 1.6 * slack), slack < 1 ? 'Darin wird dir zu warm' : 'Drinnen wird dir darin zu warm');
  else if (thick > 3 * slack) add(-0.4 * (thick - 2.3 * slack), slack < 1 ? 'Eine Schicht weniger reicht bei der Wärme' : 'Für drinnen sind das zu viele Schichten');
  if (missing <= 1.4 && excess <= 2.3 * slack && thick <= 3 * slack) add(0.2, explain && 'Passt für drinnen');
  if (total > worn) {
    const cold = warmthNeed(tMin + (tMax - tMin) / 3) - total;
    if (cold > 2) add(-0.2 * (cold - 1.2), 'Für draußen ist die Jacke zu dünn');
    else if (cold < -2.5) add(0.2 * (cold + 1.7), 'Für draußen ist die Jacke zu dick');
  }
}

/** How warm the layers of the upper body are for the day. */
function layers(pieces: Piece[], ctx: Context, tMin: number, tMax: number, explain: boolean, add: Add) {
  let core = 0, total = 0, over = 0;
  for (const p of pieces) {
    const s = info(p).slot;
    if (s === 'top' || s === 'mid' || s === 'dress') core += warmthOf(p);
    if (s === 'dress' || s === 'top' || s === 'mid' || s === 'jacket' || s === 'coat' || (s === 'extra' && p.type !== 'cap')) total += warmthOf(p);
    if (s === 'jacket') over += warmthOf(p);
  }
  if (isInside(ctx)) return room(core, core + over, total, ctx, tMin, tMax, explain, add);
  // Reasons name the real temperature, not the felt one
  const real = (t: number) => Math.round(t - (ctx.feel ?? 0));
  // You leave the house near the low and can take the jacket off at the high.
  // Mornings count less than the day itself, so the low is softened by a third.
  const cold = tMin + (tMax - tMin) / 3;
  // Moving around warms you up
  const need = warmthNeed(cold) - (ctx.occasion === 'sport' || ctx.occasion === 'wandern' ? 1.5 : 0);
  const missing = need - total, excess = core - warmthNeed(tMax), thick = total - need;
  if (missing > 1.1) add(-0.45 * (missing - 0.5), explain && `Bei ${real(tMin)}° zu dünn`);
  if (excess > 1.4) add(-0.45 * (excess - 0.6), explain && `Bei ${real(tMax)}° zu warm`);
  if (thick > 1.6) add(-0.4 * (thick - 0.9), explain && `Für ${real(tMin)} bis ${real(tMax)}° zu dick eingepackt`);
  if (missing <= 1.1 && excess <= 1.4 && thick <= 1.6) add(0.2, explain && (tMin === tMax ? `Passt für ${real(tMax)}°` : `Passt für ${real(tMin)} bis ${real(tMax)}°`));

  if (tMax >= 8 && total - core > 4 && warmthNeed(tMax) - core > 2.4) add(-0.35, 'Ohne die dicke Jacke wird es sofort zu frisch');

}

function legs(bottom: Piece | undefined, shoes: Piece | undefined, ctx: Context, tMax: number, add: Add) {
  if (bottom && (bottom.type === 'rock' || bottom.type === 'kleid')) {
    if (tMax < 4) add(-0.08 * (4 - tMax), 'Auch mit Strumpfhose wird das kalt an den Beinen');
    else if (tMax < 17) add(-0.01, 'Dazu gehört eine Strumpfhose');
  } else if (bottom && warmthOf(bottom) < 1.5 && tMax < 21) add(-0.25 * (21 - tMax), 'Für kurze Hosen ist es zu kalt');
  if (bottom && info(bottom).slot === 'bottom' && warmthOf(bottom) >= 2 && tMax >= 28 && !DRESSY.includes(ctx.occasion ?? 'alltag')) add(-0.12 * (tMax - 26), 'Bei der Hitze wäre eine kurze Hose angenehmer');
  if (shoes && warmthOf(shoes) < 1 && tMax < 20) add(-1, 'Für offene Schuhe ist es zu kalt');
  else if (shoes && warmthOf(shoes) < 1.35 && tMax < 6) add(-0.4, 'In den Schuhen bekommst du kalte Füße');
  if (shoes && warmthOf(shoes) >= 3 && ctx.occasion !== 'wandern' && tMax >= 25) add(-0.9, 'Die Schuhe sind für die Wärme zu schwer');
}

function weather(pieces: Piece[], ctx: Context, explain: boolean, add: Add) {
  if (ctx.tMax === undefined && ctx.tMin === undefined) return;
  const [tMin, tMax] = range(ctx);
  layers(pieces, ctx, tMin, tMax, explain, add);
  const shoes = pieces.find((p) => info(p).slot === 'shoes');
  // Nobody wears shorts in winter because the room is warm
  legs(pieces.find((p) => info(p).slot === 'bottom' || info(p).slot === 'dress'), shoes, ctx, tMax - Math.max(0, (ctx.feel ?? 0) - 4), add);
  if (ctx.rain) {
    const outer = pieces.find((p) => info(p).slot === 'coat') ?? pieces.find((p) => info(p).slot === 'jacket');
    // Without a coat it is still to be chosen
    if (isInside(ctx) && (!outer || info(outer).slot === 'jacket')) { /* nothing to say */ }
    else if (outer && rainproof(outer)) add(0.5, 'Die Jacke hält Regen ab');
    else add(-0.7, outer ? 'Die Jacke hält keinen Regen ab' : 'Bei Regen fehlt eine Jacke');
    if (shoes && ['Wildleder', 'Canvas'].includes(shoes.material)) add(-0.4, explain && `${shoes.material} verträgt keinen Regen`);
    if (shoes?.type === 'sandalen') add(-0.6, 'Sandalen bei Regen werden nass');
  }
}

// ---------- Whole outfit ----------

export interface Scored { score: number; reasons: Reason[] }

/** Raw points to 0..100. Calibrated in tests/style.test.ts: solid looks reach 80 to 92, clashes stay below 45. */
const curve = (x: number) => Math.round(100 / (1 + Math.exp(-(x - 0.5) * 1.25)));

const accessory = (p: Piece) => info(p).slot === 'glasses' || info(p).slot === 'extra';
const upperBody = (p: Piece) => info(p).slot === 'top' || info(p).slot === 'mid' || info(p).slot === 'jacket' || info(p).slot === 'coat';

/** The most an outfit can still gain once its pairs are rated: the sum of all bonuses below. */
const BONUS = 1.57, BONUS_RAIN = 2.07;

/** Rates without reasons, which take most of the time. Gives up with 0 as soon as `min` is out of reach. */
export const quickScore = (pieces: Piece[], ctx: Context, pair: PairFn, min = 0): number => rate(pieces, ctx, pair, false, min).score;

export const scoreOutfit = (pieces: Piece[], ctx: Context = {}, pair: PairFn = pairScorer(ctx.taste)): Scored => rate(pieces, ctx, pair, true, 0);

/**
 * The best score any outfit with these pieces could reach, so hopeless halves are dropped before they
 * are combined. `half` says which half of the body is complete.
 */
export function ceiling(pieces: Piece[], half: 'upper' | 'lower', ctx: Context, pair: PairFn): number {
  let color = 0, weights = 0, worst = 0, clashes = 0, lo = Infinity, hi = -Infinity, loud = 0, sum = 0;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i], f = formalityOf(p);
    lo = Math.min(lo, f); hi = Math.max(hi, f);
    if (p.pattern !== 'uni' && p.pattern !== 'meliert') loud++;
    for (let j = i + 1; j < pieces.length; j++) {
      const q = pair(p, pieces[j]);
      color += q.color * q.weight; weights += q.weight;
      worst = Math.min(worst, q.color * q.weight);
      if (q.rule < 0 && !madeFor(ctx, p, pieces[j])) clashes += q.rule;
    }
  }
  // At most 6 more weight points with perfect colours can join
  sum += ((color + 6) / (weights + 6)) * 1.6 + worst * 1.1 + 0.55 + clashes * 1.7 + (ctx.taste?.size ? 1 : 0) + (ctx.rain ? BONUS_RAIN : BONUS);
  if (hi - lo > 2.1) sum -= (hi - lo - 1.7) * 1.1;
  if (loud >= 2) sum -= loud > 2 ? 1.4 : 0.4;
  if (ctx.tMax !== undefined || ctx.tMin !== undefined) {
    const [tMin, tMax] = range(ctx);
    const add = (d: number) => { if (d < 0) sum += d; };
    if (half === 'upper') layers(pieces, ctx, tMin, tMax, false, add);
    else legs(pieces[0], pieces[1], ctx, tMax - Math.max(0, (ctx.feel ?? 0) - 4), add);
  }
  return curve(sum + 1e-9);
}

/**
 * Smart casual for going out, one step smarter for a party. What the style guides agree on:
 * the collar and the shoes decide, a T-shirt needs a layer on top, trainers are clean leather or stay at home.
 * Only ever subtracts, so `ceiling` stays an upper bound.
 */
function dressCode(main: Piece[], ctx: Context, explain: boolean, add: (d: number, text?: string | false) => void, praise: (text: string) => void) {
  const party = ctx.occasion === 'feier';
  const find = (slot: Slot) => main.find((p) => info(p).slot === slot);
  const top = find('top'), mid = find('mid'), jacket = find('jacket'), bottom = find('bottom'), shoes = find('shoes');
  const shirt = top && kind(top) === 'hemd';
  if (shirt) praise(party ? `${info(top).label} ist für eine Feier die sichere Wahl` : `${info(top).label} macht den Abend etwas schicker`);
  else if (party) {
    if (top?.type === 'polo') add(-0.45, explain && 'Ein Hemd wäre noch festlicher als das Polo');
    if (!top && mid) add(-0.7, explain && 'Unter den Pullover gehört hier ein Hemd');
  } else if (top?.type === 'polo') praise('Der Kragen macht den Look ausgehfein');
  else if (top && ['tshirt', 'longsleeve'].includes(top.type)) add(jacket || mid ? -0.2 : -0.6, explain && !jacket && !mid && 'Ein T-Shirt ohne etwas darüber ist zum Ausgehen eher schlicht');
  if (top && ['print', 'gemustert'].includes(top.pattern)) add(-0.5, explain && 'Ein auffälliges Muster nimmt dem Look die Eleganz');
  if (party && (top || mid) && top?.type !== 'bluse' && top?.type !== 'traegertop' && (!jacket || kind(jacket) !== 'sakko') && (ctx.tMax ?? 15) < 26) add(-0.45, explain && 'Mit Sakko wäre es festlicher');
  if (jacket && bottom && kind(jacket) === 'sakko' && formalityOf(jacket) >= 4.3 && !isSuit(jacket, bottom)) add(-0.3, explain && 'Ein Anzugsakko wirkt mit der passenden Hose am besten');
  if (!party && bottom?.type === 'shorts') add(-0.4, explain && 'Eine lange Hose wirkt am Abend besser');
  if (shoes) {
    const f = formalityOf(shoes);
    if (jacket && formalityOf(jacket) >= 4.3 && f < 2.9) add(-0.35, explain && 'Zum Anzug passen elegantere Schuhe');
    if (f >= 3.3) praise(`${info(shoes).label} heben das ganze Outfit`);
    else if (!party) add((f - 3.3) * 0.3);
  }
}

function rate(pieces: Piece[], ctx: Context, pair: PairFn, explain: boolean, min: number): Scored {
  const reasons: Reason[] = [];
  let sum = 0;
  const add = (d: number, text?: string | false) => {
    sum += d;
    if (explain && text) reasons.push({ good: d > 0, text, weight: Math.abs(d) });
  };

  // Colours are averaged, so more layers are neither rewarded nor punished.
  // Clashes are not: one wrong pair is not healed by good neighbours.
  let color = 0, weights = 0, worst = 0, fits = 0, clashes = 0, taste = 0;
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const p = pair(pieces[i], pieces[j]);
      color += p.color * p.weight;
      weights += p.weight;
      worst = Math.min(worst, p.color * p.weight);
      const excused = p.rule < 0 && madeFor(ctx, pieces[i], pieces[j]);
      if (p.rule > 0) fits += p.rule;
      else if (!excused) clashes += p.rule;
      taste += p.taste;
      if (explain) for (const r of p.reasons) if (!excused || r !== p.clash) reasons.push(r);
    }
  }
  if (weights) sum += (color / weights) * 1.6;
  sum += worst * 1.1 + Math.min(0.55, fits * 0.3) + clashes * 1.7 + Math.max(-1.5, Math.min(1, taste * 0.25));
  if (min && curve(sum + 1e-9 + (ctx.rain ? BONUS_RAIN : BONUS)) < min) return { score: 0, reasons };

  const main = pieces.some(accessory) ? pieces.filter((p) => !accessory(p)) : pieces;

  // Formality spread
  const f = main.map(formalityOf);
  if (f.length > 1) {
    const spread = Math.max(...f) - Math.min(...f);
    if (spread > 2.1) add(-(spread - 1.7) * 1.1, 'Elegante und sportliche Teile liegen zu weit auseinander');
    else if (spread <= 1) add(0.25);
  }

  // Patterns
  const loud = main.filter((p) => p.pattern !== 'uni' && p.pattern !== 'meliert');
  if (loud.length === 1) add(0.12, explain && `${cap(info(loud[0]).label)} mit Muster ist der einzige Hingucker, der Rest bleibt ruhig`);
  if (loud.length === 2) add(loud[0].pattern === loud[1].pattern ? -0.7 : -0.4, 'Zwei Muster konkurrieren miteinander');
  if (loud.length > 2) add(-1.4, 'Zu viele Muster auf einmal');

  const jacket = main.find((p) => kind(p) === 'sakko' || p.type === 'mantel');
  if (jacket && main.some((p) => p.pattern === 'print')) add(-0.6, explain && `Ein Print nimmt dem ${info(jacket).label} die Ruhe`);

  // Number of real colours
  const hues: number[] = [];
  for (const p of main) {
    if (isDenim(p)) continue;
    const hex = mainHex(p);
    if (isNeutral(hex)) continue;
    const h = lch(hex).h;
    if (!hues.some((x) => hueDistance(x, h) < 30)) hues.push(h);
  }
  if (hues.length === 1) add(0.2, 'Eine Farbe setzt den Akzent, alles andere hält sich zurück');
  if (hues.length === 2) add(-0.15);
  if (hues.length > 2) add(-0.9, 'Mehr als zwei kräftige Farben machen den Look unruhig');

  // Light and dark
  const upper = main.filter(upperBody);
  const bottom = main.find((p) => info(p).slot === 'bottom');
  const visible = upper.find((p) => info(p).slot === 'mid') ?? upper.find((p) => info(p).slot === 'top');
  if (visible && bottom) {
    const dl = Math.abs(lch(mainHex(visible)).l - lch(mainHex(bottom)).l);
    if (dl > 0.3) add(0.2, 'Hell und dunkel trennen Ober- und Unterkörper klar');
    else if (dl < 0.08 && colorDistance(mainHex(visible), mainHex(bottom)) < 0.06 && colorName(mainHex(bottom)) !== 'schwarz') add(-0.35, 'Oberteil und Hose verschwimmen ineinander');
  }

  const dress = main.find((p) => info(p).slot === 'dress');
  if (dress) add(0.25, dress.type !== 'badeanzug' && `${dress.type === 'kleid' ? 'Das Kleid' : 'Der Jumpsuit'} ist schon das halbe Outfit`);

  // Silhouette
  if (visible && bottom) {
    if (visible.fit === 'weit' && bottom.fit === 'schmal') add(0.2, 'Weites Oberteil und schmale Hose ergeben eine klare Silhouette');
    if (visible.fit === 'schmal' && bottom.fit === 'weit') add(0.15, 'Schmales Oberteil gleicht die weite Hose aus');
    if (visible.fit === 'weit' && bottom.fit === 'weit' && !ctx.styles?.includes('casual')) add(-0.25, 'Oben und unten weit verliert die Form');
  }

  // Occasion
  if (ctx.occasion) {
    const o = OCCASIONS[ctx.occasion];
    const avg = f.length ? f.reduce((a, b) => a + b, 0) / f.length : 0;
    const wrong = pieces.filter((p) => !belongs(ctx.occasion!, p));
    for (const p of wrong) add(-1.3, explain && (p.active ? `${info(p).label} ist nur für Sport und Wandern vorgemerkt` : `${info(p).label} passt nicht zu „${o.label}“`));
    if (avg < o.min) add(-(o.min - avg) * 1.4, explain && `Zu leger für „${o.label}“`);
    else if (avg > o.max) add(-(avg - o.max) * 1.4, explain && `Zu schick für „${o.label}“`);
    else if (!wrong.length) add(0.2, explain && !main.some((p) => geared(ctx.occasion, p) === 2) && `Passt zu „${o.label}“`);
    const shoes = main.find((p) => info(p).slot === 'shoes');
    for (const p of main) {
      const short = shortOf(ctx.occasion, p);
      if (short > 0 && !wrong.includes(p)) add(-0.4 - short, explain && `${info(p).label}: zu leger für „${o.label}“`);
    }
    if (ctx.occasion === 'ausgehen' || ctx.occasion === 'feier') dressCode(main, ctx, explain, add, (text) => explain && reasons.push({ good: true, text, weight: 1 }));
    if (o.gear && shoes) {
      const fit = geared(ctx.occasion, shoes);
      if (fit === 2 || shoes.type === 'boots') { if (explain && fit) reasons.push({ good: true, text: fit === 2 ? `${info(shoes).label} sind genau dafür gemacht` : 'Boots geben dir unterwegs Halt', weight: 1 }); }
      if (fit === 1) add(shoes.type === 'boots' ? -0.1 : -0.7, shoes.type !== 'boots' && 'Diese Schuhe reichen nur für eine leichte Tour');
      if (fit === 0) add(-0.8, explain && `${TYPES[o.gear].label} wären hier die bessere Wahl`);
    }
    if (o.gear) {
      // What touches the skin matters most
      const skin = upper.find((p) => info(p).slot === 'top') ?? upper.find((p) => info(p).slot === 'mid');
      if (skin && !performs(skin)) add(-0.65, explain && `${skin.material} wird beim Schwitzen nass und bleibt es`);
      else if (skin && explain) reasons.push({ good: true, text: skin.material === 'Merino' || skin.material === 'Wolle' ? 'Merino bleibt angenehm, auch wenn du schwitzt' : 'Funktionsstoff trocknet schnell', weight: 0.95 });
      for (const p of upper) if (p !== skin && !performs(p)) add(-0.2);
      if (bottom && !performs(bottom)) add(-0.15);
      if (dress) add(-1.2, 'Darin kannst du dich nicht gut bewegen');
    }
    if (ctx.occasion === 'wandern' && main.some((p) => p.type === 'jeans')) add(-0.4, 'Jeans saugen sich beim Wandern voll und trocknen langsam');
  }

  weather(pieces, ctx, explain, add);

  // What the wearer likes and avoids
  let liked: Piece | undefined;
  const effort = (ctx.occasion && OCCASIONS[ctx.occasion].effort) ?? 1;
  for (const p of main) {
    const pref = ctx.prefs?.[p.type];
    // Who rarely wears shirts still wants one for the party
    const w = pref !== 'nie' && (kind(p) === 'hemd' || formalityOf(p) >= 3.3) ? effort : 1;
    if (pref === 'selten' || pref === 'nie') add(-0.7 * w, explain && w === 1 && `${info(p).plural} trägst du lieber selten`);
    else if (pref === 'gern' || p.favorite) liked ??= p;
    if (ctx.noIron && needsIron(p)) add(-0.7 * w, explain && w === 1 && `${info(p).label} muss erst gebügelt werden`);
  }
  if (liked) add(0.2, explain && (liked.favorite ? 'Ein Lieblingsteil ist dabei' : `${info(liked).plural} trägst du gern`));

  if (ctx.styles?.length) {
    const off = main.filter((p) => !info(p).styles.some((s) => ctx.styles!.includes(s)));
    if (off.length && ctx.occasion !== 'sport' && ctx.occasion !== 'strand' && ctx.occasion !== 'wandern') add(-0.15 * off.length);
  }

  if (!explain) return { score: curve(sum), reasons };
  // Strongest arguments first, each only once
  const seen = new Set<string>();
  const ranked = reasons.sort((a, b) => b.weight - a.weight).filter((r) => !seen.has(r.text) && seen.add(r.text));
  return { score: curve(sum), reasons: ranked };
}
