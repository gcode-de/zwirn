// The vocabulary shared by recognition, scoring, gap analysis and packing.

/** `jacket` is a layer you keep on indoors, `coat` hangs on the hook */
export type Slot = 'top' | 'mid' | 'jacket' | 'coat' | 'dress' | 'bottom' | 'shoes' | 'glasses' | 'extra';
export type StyleTag = 'casual' | 'smart' | 'business' | 'sport';
export type Pattern = 'uni' | 'gestreift' | 'kariert' | 'print' | 'gemustert' | 'meliert';
export type Fit = 'schmal' | 'normal' | 'weit';

export interface TypeInfo {
  label: string;
  plural: string;
  slot: Slot;
  /** 1 = Jogginghose, 5 = Anzug */
  formality: number;
  /** Insulation points; upper body adds up, see WARMTH_NEED in score.ts */
  warmth: number;
  styles: StyleTag[];
  /** Real height in cm, so the flat lay shows pieces in true proportion */
  cm: number;
  /** Packing volume, a T-shirt is 1 */
  bulk: number;
  /** Days it can be worn before washing */
  wears: number;
  rain?: boolean;
  only?: 'damen' | 'herren';
  /** Cousin whose pairing rules count where there are no own ones */
  like?: string;
}

const t = (
  label: string, plural: string, slot: Slot, formality: number, warmth: number,
  styles: StyleTag[], cm: number, bulk: number, wears: number, rain = false,
): TypeInfo => ({ label, plural, slot, formality, warmth, styles, cm, bulk, wears, ...(rain && { rain }) });

/** Marks a type that only one kind of wardrobe has. `like` borrows the pairing rules of a cousin. */
const only = (fashion: 'damen' | 'herren', i: TypeInfo, like?: string): TypeInfo => ({ ...i, only: fashion, ...(like && { like }) });

export const TYPES = {
  tshirt: t('T-Shirt', 'T-Shirts', 'top', 2, 1, ['casual', 'smart'], 72, 1, 1),
  longsleeve: t('Longsleeve', 'Longsleeves', 'top', 2, 1.6, ['casual', 'smart'], 72, 1.2, 1),
  polo: t('Polo', 'Polos', 'top', 2.8, 1.2, ['casual', 'smart'], 72, 1.2, 1),
  tanktop: t('Tanktop', 'Tanktops', 'top', 1, 0.6, ['casual', 'sport'], 70, 0.7, 1),
  hemd: only('herren', t('Hemd', 'Hemden', 'top', 3.6, 1.6, ['smart', 'business'], 78, 1.4, 1)),
  kurzarmhemd: only('herren', t('Kurzarmhemd', 'Kurzarmhemden', 'top', 2.6, 1, ['casual', 'smart'], 76, 1.2, 1)),
  bluse: only('damen', t('Bluse', 'Blusen', 'top', 3.4, 1.2, ['smart', 'business', 'casual'], 72, 1, 1), 'hemd'),
  traegertop: only('damen', t('Top', 'Tops', 'top', 2.5, 0.6, ['casual', 'smart'], 62, 0.6, 1), 'tshirt'),
  hoodie: t('Hoodie', 'Hoodies', 'mid', 1.6, 3.2, ['casual'], 72, 3, 4),
  sweatshirt: t('Sweatshirt', 'Sweatshirts', 'mid', 1.9, 2.8, ['casual'], 70, 2.5, 4),
  pullover: t('Pullover', 'Pullover', 'mid', 3, 3, ['casual', 'smart', 'business'], 70, 2.5, 5),
  cardigan: t('Cardigan', 'Cardigans', 'mid', 3, 2.6, ['smart', 'casual'], 72, 2.5, 6),
  overshirt: t('Overshirt', 'Overshirts', 'jacket', 2.5, 2.2, ['casual', 'smart'], 76, 2.2, 8),
  jeansjacke: t('Jeansjacke', 'Jeansjacken', 'jacket', 2, 2.4, ['casual'], 66, 3, 20),
  sakko: only('herren', t('Sakko', 'Sakkos', 'jacket', 4, 2.2, ['smart', 'business'], 76, 3, 10)),
  blazer: only('damen', t('Blazer', 'Blazer', 'jacket', 3.8, 2, ['smart', 'business'], 74, 2.6, 10), 'sakko'),
  fleecejacke: t('Fleecejacke', 'Fleecejacken', 'jacket', 1.7, 2.6, ['casual', 'sport'], 72, 2.5, 6),
  lederjacke: t('Lederjacke', 'Lederjacken', 'coat', 2.5, 3, ['casual', 'smart'], 66, 4, 30),
  bomberjacke: t('Bomberjacke', 'Bomberjacken', 'coat', 2, 3, ['casual'], 66, 3, 20),
  uebergangsjacke: t('Übergangsjacke', 'Übergangsjacken', 'coat', 2.4, 3, ['casual', 'smart'], 72, 2.5, 20),
  regenjacke: t('Regenjacke', 'Regenjacken', 'coat', 1.8, 2, ['casual', 'sport'], 74, 1.8, 20, true),
  steppweste: t('Weste', 'Westen', 'jacket', 2.2, 2.6, ['casual', 'smart'], 66, 2, 20),
  winterjacke: t('Winterjacke', 'Winterjacken', 'coat', 2, 6.5, ['casual', 'sport'], 80, 7, 40, true),
  mantel: t('Mantel', 'Mäntel', 'coat', 3.8, 5.2, ['smart', 'business'], 100, 6, 40),
  kleid: only('damen', t('Kleid', 'Kleider', 'dress', 3.2, 1.6, ['casual', 'smart', 'business'], 105, 2, 2)),
  jumpsuit: only('damen', t('Jumpsuit', 'Jumpsuits', 'dress', 3, 1.8, ['casual', 'smart'], 138, 2.4, 2), 'kleid'),
  badeanzug: only('damen', t('Badeanzug & Bikini', 'Badeanzüge & Bikinis', 'dress', 1, 0.3, ['sport'], 62, 0.4, 2)),
  jeans: t('Jeans', 'Jeans', 'bottom', 2.3, 3, ['casual', 'smart'], 104, 3, 4),
  chino: t('Chino', 'Chinos', 'bottom', 3, 2.6, ['casual', 'smart', 'business'], 104, 2.4, 3),
  stoffhose: t('Stoffhose', 'Stoffhosen', 'bottom', 4, 2.4, ['smart', 'business'], 104, 2.2, 3),
  rock: only('damen', t('Rock', 'Röcke', 'bottom', 2.9, 1.2, ['casual', 'smart', 'business'], 66, 1.4, 3)),
  leggings: only('damen', t('Leggings', 'Leggings', 'bottom', 1.4, 2, ['casual', 'sport'], 92, 0.9, 2)),
  jogginghose: t('Jogginghose', 'Jogginghosen', 'bottom', 1.2, 2.8, ['casual', 'sport'], 100, 2.4, 3),
  shorts: t('Shorts', 'Shorts', 'bottom', 2.3, 1, ['casual', 'smart'], 52, 1.5, 3),
  jeansshorts: t('Jeansshorts', 'Jeansshorts', 'bottom', 1.9, 1.1, ['casual'], 50, 1.7, 3),
  sportshorts: t('Sportshorts', 'Sportshorts', 'bottom', 1, 0.8, ['sport'], 46, 0.8, 1),
  badehose: only('herren', t('Badehose', 'Badehosen', 'bottom', 1, 0.6, ['sport'], 42, 0.6, 2)),
  sneaker: t('Sneaker', 'Sneaker', 'shoes', 2.4, 2, ['casual', 'smart'], 30, 4, 99),
  laufschuhe: t('Laufschuhe', 'Laufschuhe', 'shoes', 1, 1.8, ['sport'], 30, 4, 99),
  schnuerschuhe: t('Schnürschuhe', 'Schnürschuhe', 'shoes', 4.2, 2.2, ['smart', 'business'], 30, 4, 99),
  loafer: t('Loafer', 'Loafer', 'shoes', 3.4, 1.4, ['smart', 'casual', 'business'], 29, 3.5, 99),
  pumps: only('damen', t('Pumps', 'Pumps', 'shoes', 4, 1.3, ['smart', 'business'], 24, 2.6, 99)),
  ballerinas: only('damen', t('Ballerinas', 'Ballerinas', 'shoes', 3, 1.2, ['casual', 'smart', 'business'], 25, 1.6, 99), 'loafer'),
  boots: t('Boots', 'Boots', 'shoes', 2.8, 3.2, ['casual', 'smart'], 32, 6, 99, true),
  stiefel: only('damen', t('Stiefel', 'Stiefel', 'shoes', 3.1, 3.4, ['casual', 'smart'], 46, 6, 99, true), 'boots'),
  wanderschuhe: t('Wanderschuhe', 'Wanderschuhe', 'shoes', 1, 3, ['sport'], 31, 6, 99, true),
  sandalen: t('Sandalen', 'Sandalen', 'shoes', 1.4, 0.4, ['casual'], 29, 2, 99),
  sonnenbrille: t('Sonnenbrille', 'Sonnenbrillen', 'glasses', 2.5, 0, ['casual', 'smart', 'business'], 15, 0.3, 99),
  cap: t('Cap', 'Caps', 'extra', 1.5, 0.3, ['casual', 'sport'], 18, 0.5, 99),
  hut: t('Hut', 'Hüte', 'extra', 2.6, 0, ['casual', 'smart'], 16, 1.5, 99),
  muetze: t('Mütze', 'Mützen', 'extra', 2, 1, ['casual', 'smart'], 22, 0.5, 99),
  schal: t('Schal', 'Schals', 'extra', 3, 1.2, ['casual', 'smart', 'business'], 40, 0.8, 99),
  guertel: t('Gürtel', 'Gürtel', 'extra', 3, 0, ['casual', 'smart', 'business'], 20, 0.4, 99),
  handschuhe: t('Handschuhe', 'Handschuhe', 'extra', 2.8, 0.6, ['casual', 'smart', 'business'], 25, 0.4, 99),
  tasche: t('Tasche', 'Taschen', 'extra', 2.6, 0, ['casual', 'smart', 'business'], 28, 1.5, 99),
} satisfies Record<string, TypeInfo>;

export type TypeId = keyof typeof TYPES;
export const TYPE_IDS = Object.keys(TYPES) as TypeId[];
export const isTypeId = (v: unknown): v is TypeId => typeof v === 'string' && Object.hasOwn(TYPES, v);

export type Fashion = 'herren' | 'damen' | 'alle';
/** The types that make sense for this kind of wardrobe. */
export const suits = (fashion: Fashion | undefined, t: TypeId) => { const { only: o } = TYPES[t] as TypeInfo; return !o || !fashion || fashion === 'alle' || o === fashion; };
/** The type itself, or the cousin it behaves like. */
export const kind = (p: { type: TypeId }): TypeId => ((TYPES[p.type] as TypeInfo).like as TypeId | undefined) ?? p.type;

export const SLOTS: { id: Slot; label: string }[] = [
  { id: 'coat', label: 'Jacken' },
  { id: 'jacket', label: 'Sakkos & Overshirts' },
  { id: 'mid', label: 'Pullover' },
  { id: 'top', label: 'Oberteile' },
  { id: 'dress', label: 'Kleider' },
  { id: 'bottom', label: 'Hosen' },
  { id: 'shoes', label: 'Schuhe' },
  { id: 'glasses', label: 'Brillen' },
  { id: 'extra', label: 'Extras' },
];

/** Words that fit the wardrobe. */
export const slotsFor = (fashion?: Fashion) => (!fashion || fashion === 'herren' ? SLOTS
  : SLOTS.map((s) => (s.id === 'bottom' ? { ...s, label: 'Hosen & Röcke' } : s.id === 'jacket' ? { ...s, label: 'Blazer & Overshirts' } : s)));

export const PATTERNS: Record<Pattern, string> = {
  uni: 'einfarbig', gestreift: 'gestreift', kariert: 'kariert', print: 'Print', gemustert: 'gemustert', meliert: 'meliert',
};
export const FITS: Record<Fit, string> = { schmal: 'schmal', normal: 'normal', weit: 'weit' };
export const MATERIALS = ['Baumwolle', 'Denim', 'Leinen', 'Wolle', 'Merino', 'Funktionsstoff', 'Strick', 'Leder', 'Wildleder', 'Canvas', 'Synthetik', 'Cord', 'Fleece', 'Mischgewebe'] as const;

export interface ItemColor { hex: string; share: number }

/** What the engine needs to know about one piece. */
export interface Piece {
  id: string;
  type: TypeId;
  colors: ItemColor[];
  pattern: Pattern;
  fit: Fit;
  material: string;
  /** Overrides of the type defaults */
  formality?: number;
  warmth?: number;
  rain?: boolean;
  /** Needs ironing. Shirts do unless told otherwise */
  iron?: boolean;
  /** Shoes with enough grip for a hike, set by hand */
  trail?: boolean;
  /** Kept for sports, hikes and the sofa, too worn or too sporty for the rest */
  active?: boolean;
  favorite?: boolean;
}

export const info = (p: { type: TypeId }): TypeInfo => TYPES[p.type];
export const formalityOf = (p: Piece) => p.formality ?? (
  p.type === 'rock' && p.material === 'Denim' ? 2.2
  // Leather makes a trainer presentable, canvas and mesh keep it at the beach
  : p.type === 'sneaker' ? (p.material === 'Leder' ? 2.7 : p.material === 'Wildleder' ? 2.5 : 2.1)
  : TYPES[p.type].formality);
export const warmthOf = (p: Piece) => p.warmth ?? (TYPES[p.type].warmth + (p.type === 'kleid' && ['Strick', 'Wolle', 'Merino'].includes(p.material) ? 1.2 : 0));
/** Good enough underfoot for a hike */
export const hikes = (p: Piece) => p.trail ?? (p.type === 'wanderschuhe' || p.type === 'boots');
/** Fabric that dries fast or warms when damp */
export const performs = (p: Piece) => ['Merino', 'Wolle', 'Funktionsstoff', 'Synthetik', 'Fleece'].includes(p.material);
export const needsIron = (p: Piece) => p.iron ?? (p.type === 'hemd' || p.type === 'kurzarmhemd');
export const rainproof = (p: Piece) => p.rain ?? info(p).rain ?? false;
