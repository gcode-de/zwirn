// Types and validation shared by server and web app.
import { FITS, isTypeId, PATTERNS, TYPES, type Fashion, type Fit, type ItemColor, type Pattern, type Piece, type StyleTag, type TypeId } from './style/catalog.ts';
import { colorName, isHex } from './style/color.ts';
import { OCCASIONS, type Context, type OccasionId, type Pref, type Prefs } from './style/score.ts';
import type { Trip } from './style/trip.ts';

export interface Attrs extends Omit<Piece, 'id'> {
  name: string;
  brand?: string;
  size?: string;
  price?: number;
  note?: string;
  favorite?: boolean;
  /** Who filled in the attributes last */
  by?: 'lokal' | 'ki' | 'du';
  /** The local model was undecided between two types */
  unsure?: boolean;
}

export type ImageUse = 'cutout' | 'studio' | 'original';
export interface Images {
  use: ImageUse;
  /** File names. They change with every edit, so browsers may cache them forever. */
  original?: string;
  cutout?: string;
  studio?: string;
  thumb?: string;
  /** Longest side of the photo in pixels. Small ones look blurred */
  px?: number;
  /** Width divided by height of the image in use */
  ratio: number;
}

/** Below this a picture looks soft on a phone. */
export const SHARP = 1100;
export const blurred = (i: Images) => !i.studio && !!i.px && i.px < SHARP;

export type ItemStatus = 'processing' | 'review' | 'active' | 'archived';
export interface Item {
  id: string;
  status: ItemStatus;
  attrs: Attrs;
  images: Images;
  /** Plain sentence when something did not work */
  problem?: string;
  /** A front view is being made right now */
  studioRunning?: boolean;
  createdAt: string;
}

export interface SavedOutfit { id: string; name: string; itemIds: string[]; createdAt: string }
export type TripData = Omit<Trip, 'taste' | 'styles'> & { name: string; start?: string; packed: string[] };
export interface SavedTrip { id: string; data: TripData }
export interface Settings { styles: StyleTag[]; place?: { name: string; lat: number; lon: number }; autoDescribe: boolean;
  /** Degrees the wearer feels warmer than most */
  feel: number;
  /** Dress for the room, coat on top */
  inside: boolean;
  noIron: boolean;
  /** Which kinds of clothes are recognised and suggested */
  fashion: Fashion;
  prefs: Prefs;
  /** The pair of trousers worn for several days in a row, and since when */
  trousers?: { id: string; since: string };
  /** The wearer has looked at the preferences once */
  tuned?: boolean;
}
export type { Fashion };
export const FASHION: Record<Fashion, string> = { damen: 'Damenmode', herren: 'Herrenmode', alle: 'Beides' };
export const FEEL = { min: -4, max: 8 };
export const PREFS: Record<Pref, string> = { nie: 'Nie', selten: 'Selten', gern: 'Gern' };

/** The part of a rating context that belongs to the person, not to the day. */
export const personal = (s: Settings, taste?: Context['taste']) => ({ styles: s.styles, feel: s.feel, inside: s.inside, noIron: s.noIron, prefs: s.prefs, fashion: s.fashion, taste });

export interface ApiToken { id: string; label: string; createdAt: string; lastUsedAt?: string }

export interface Account { id: string; name: string; admin: boolean; items: number; createdAt: string }
/** An open link: for a new account, or with `reset` for a new password */
export interface Invite { id: string; label: string; reset: boolean; expiresAt: string }

/** What somebody sees who opens such a link. `name` is set when it is about a new password. */
export interface InviteInfo { name?: string; host: string; sharedAi: boolean }

export interface State {
  user: { name: string; mustChange: boolean; admin: boolean };
  settings: Settings;
  ai: { ready: boolean; own: boolean };
  items: Item[];
  outfits: SavedOutfit[];
  ratings: { ids: string[]; value: 1 | -1 }[];
  wears: { date: string; itemIds: string[] }[];
  trips: SavedTrip[];
  tokens: ApiToken[];
  revision: string;
}

export const DEFAULT_SETTINGS: Settings = { styles: ['casual', 'smart'], autoDescribe: true, feel: 0, inside: true, noIron: false, fashion: 'herren', prefs: {} };

export const toPiece = (i: Item): Piece => ({ id: i.id, ...i.attrs });
export const autoName = (type: TypeId, colors: ItemColor[]) => `${TYPES[type].label} ${colors[0] ? colorName(colors[0].hex) : ''}`.trim();

// ---------- Validation of everything that comes from outside ----------

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : undefined);
const has = <K extends string>(o: Record<K, unknown>, v: unknown): v is K => typeof v === 'string' && Object.hasOwn(o, v);

/** Applies only known, valid fields. `null` clears an optional one. */
export function patchAttrs(old: Attrs, patch: unknown): Attrs {
  const p = (patch && typeof patch === 'object' ? patch : {}) as Record<string, unknown>;
  const a: Attrs = { ...old };
  if (isTypeId(p.type) && p.type !== a.type) {
    a.type = p.type;
    // Values that described the old type no longer hold
    delete a.formality; delete a.warmth; delete a.rain; delete a.iron; delete a.trail;
  }
  if (Array.isArray(p.colors)) {
    const c = p.colors.filter((x) => isHex(x?.hex)).slice(0, 4).map((x) => ({ hex: String(x.hex).toLowerCase(), share: num(x.share, 0, 1) ?? 0 }));
    if (c.length) a.colors = c;
  }
  if (has(PATTERNS, p.pattern)) a.pattern = p.pattern as Pattern;
  if (has(FITS, p.fit)) a.fit = p.fit as Fit;
  const name = text(p.name, 80);
  if (name) a.name = name;
  const material = text(p.material, 40);
  if (material) a.material = material;
  for (const [k, max] of [['brand', 60], ['size', 30], ['note', 500]] as const) {
    if (p[k] === null || p[k] === '') delete a[k];
    else { const v = text(p[k], max); if (v) a[k] = v; }
  }
  for (const [k, min, max] of [['price', 0, 1e6], ['formality', 1, 5], ['warmth', 0, 10]] as const) {
    if (p[k] === null) delete a[k];
    else { const v = num(p[k], min, max); if (v !== undefined) a[k] = v; }
  }
  for (const k of ['favorite', 'rain', 'iron', 'trail', 'active'] as const) {
    if (p[k] === null) delete a[k];
    else if (typeof p[k] === 'boolean') a[k] = p[k];
  }
  return a;
}

const STYLE_TAGS: StyleTag[] = ['casual', 'smart', 'business', 'sport'];
export function patchSettings(old: Settings, patch: unknown): Settings {
  const p = (patch && typeof patch === 'object' ? patch : {}) as Record<string, unknown>;
  const s = { ...old };
  if (Array.isArray(p.styles)) s.styles = STYLE_TAGS.filter((t) => (p.styles as unknown[]).includes(t));
  for (const k of ['autoDescribe', 'inside', 'noIron', 'tuned'] as const) if (typeof p[k] === 'boolean') s[k] = p[k];
  if (has(FASHION, p.fashion)) s.fashion = p.fashion;
  s.feel = num(p.feel, FEEL.min, FEEL.max) ?? s.feel;
  if (p.prefs && typeof p.prefs === 'object') s.prefs = Object.fromEntries(Object.entries(p.prefs).filter(([t, v]) => isTypeId(t) && has(PREFS, v)));
  if (p.trousers === null) delete s.trousers;
  const tr = p.trousers as Record<string, unknown> | undefined | null;
  if (typeof tr?.id === 'string' && /^[\w-]{1,60}$/.test(tr.id) && typeof tr.since === 'string' && /^\d{4}-\d\d-\d\d$/.test(tr.since) && !Number.isNaN(Date.parse(tr.since))) s.trousers = { id: tr.id, since: tr.since };
  if (p.place === null) delete s.place;
  const pl = p.place as Record<string, unknown> | undefined | null;
  if (pl && typeof pl === 'object') {
    const name = text(pl.name, 80), lat = num(pl.lat, -90, 90), lon = num(pl.lon, -180, 180);
    if (name && lat !== undefined && lon !== undefined) s.place = { name, lat, lon };
  }
  return s;
}

const ids = (v: unknown, max = 200) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length <= 60))].slice(0, max) : []);
export { ids as cleanIds };

export function cleanTrip(v: unknown): TripData | undefined {
  const p = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const name = text(p.name, 80), days = num(p.days, 1, 30), tMin = num(p.tMin, -40, 50), tMax = num(p.tMax, -40, 50);
  if (!name || !days || tMin === undefined || tMax === undefined) return undefined;
  const activities: TripData['activities'] = {};
  for (const [k, n] of Object.entries((p.activities ?? {}) as Record<string, unknown>)) {
    const c = num(n, 0, 30);
    if (has(OCCASIONS, k) && c) activities[k as OccasionId] = Math.round(c);
  }
  return {
    name, days: Math.round(days), tMin: Math.min(tMin, tMax), tMax: Math.max(tMin, tMax), rain: p.rain === true, laundry: p.laundry === true,
    luggage: p.luggage === 'bequem' ? 'bequem' : 'leicht', activities, pinned: ids(p.pinned), excluded: ids(p.excluded), packed: Array.isArray(p.packed) ? p.packed.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 60)).slice(0, 300) : [],
    ...(typeof p.start === 'string' && /^\d{4}-\d\d-\d\d$/.test(p.start) && { start: p.start }),
  };
}
