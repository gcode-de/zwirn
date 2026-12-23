import { useSyncExternalStore } from 'react';
import { personal, toPiece, type Item, type State } from '../shared.ts';
import type { Piece } from '../style/catalog.ts';
import { learnTaste } from '../style/outfits.ts';
import { ApiError, httpApi, type Api } from './api.ts';

export const DEMO = import.meta.env.MODE === 'demo';
export const api: Api = DEMO ? (await import('./demo.ts')).demoApi : httpApi;

interface Ui { phase: 'loading' | 'login' | 'ready' | 'offline'; data?: State; toast?: { text: string; undo?: () => void; id: number } }
let ui: Ui = { phase: 'loading' };
const listeners = new Set<() => void>();
const set = (patch: Partial<Ui>) => { ui = { ...ui, ...patch }; listeners.forEach((l) => l()); };
const sub = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

export const useUi = () => useSyncExternalStore(sub, () => ui);
/** Only call below the shell, where data is loaded. */
export const useData = () => useSyncExternalStore(sub, () => ui.data!);
export const getData = () => ui.data!;
export const update = (fn: (d: State) => Partial<State>) => ui.data && set({ data: { ...ui.data, ...fn(ui.data) } });

let toastId = 0;
export function toast(text: string, undo?: () => void) {
  const id = ++toastId;
  set({ toast: { text, undo, id } });
  setTimeout(() => ui.toast?.id === id && set({ toast: undefined }), undo ? 7000 : 4500);
}
export const closeToast = () => set({ toast: undefined });

/** Runs an action, shows failures in words and reports whether it worked. */
export async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) set({ phase: 'login', data: undefined });
    else toast(e instanceof ApiError ? e.message : 'Das hat nicht geklappt.');
    if (!(e instanceof ApiError)) console.error(e);
    return undefined;
  }
}

export async function load() {
  try {
    set({ data: await api.state(), phase: 'ready' });
    poll();
  } catch (e) {
    set({ phase: e instanceof ApiError && e.status === 401 ? 'login' : 'offline' });
  }
}

const busy = (d?: State) => d?.items.some((i) => i.status === 'processing' || i.studioRunning);
let polling = false;
/** Looks for finished photos as long as something is being worked on. */
export async function poll() {
  if (polling) return;
  polling = true;
  while (busy(ui.data)) {
    await new Promise((ok) => setTimeout(ok, 1800));
    if (document.hidden) continue;
    try { const items = await api.items(); update(() => ({ items })); } catch { /* the next round tries again */ }
  }
  polling = false;
}

export function putItem(item: Item) {
  update((d) => ({ items: d.items.some((i) => i.id === item.id) ? d.items.map((i) => (i.id === item.id ? item : i)) : [item, ...d.items] }));
  if (busy(ui.data)) void poll();
}

// Derived values, computed once per change of their source
const memo = <A, R>(fn: (a: A) => R) => { let last: { a: A; r: R } | undefined; return (a: A) => (last && last.a === a ? last.r : (last = { a, r: fn(a) }).r); };
export const activeItems = memo((items: Item[]) => items.filter((i) => i.status === 'active'));
export const pieces = memo((items: Item[]): Piece[] => activeItems(items).map(toPiece));
export const itemMap = memo((items: Item[]) => new Map(items.map((i) => [i.id, i])));
export const taste = memo((r: State['ratings']) => learnTaste(r));
/** What ratings need to know about the person. */
export const me = (d: State) => personal(d.settings, taste(d.ratings));
/** Changes when anything does that `me` depends on. */
export const meKey = (d: State) => JSON.stringify([d.settings.styles, d.settings.feel, d.settings.inside, d.settings.noIron, d.settings.fashion, d.settings.prefs, d.ratings.length]);
/** Everything about the wardrobe that can change a rating. */
export const wardrobeKey = memo((items: Item[]) => JSON.stringify(activeItems(items).map((i) => [i.id, i.attrs.type, i.attrs.colors[0]?.hex, i.attrs.formality, i.attrs.warmth, i.attrs.pattern, i.attrs.rain, i.attrs.iron, i.attrs.trail, i.attrs.active, i.attrs.material, i.attrs.favorite])));
export async function saveSettings(p: Parameters<Api['settings']>[0]) {
  const before = getData().settings;
  update((d) => ({ settings: { ...d.settings, ...(p as object) } }));
  const s = await attempt(() => api.settings(p));
  update(() => ({ settings: s ?? before }));
}
/** Last day each piece was worn, and how often. */
export const wearStats = memo((wears: State['wears']) => {
  const m = new Map<string, { last: string; count: number }>();
  for (const w of wears) for (const id of w.itemIds) {
    const s = m.get(id);
    m.set(id, { last: s && s.last > w.date ? s.last : w.date, count: (s?.count ?? 0) + 1 });
  }
  return m;
});

/** Local calendar date, not UTC: at 0:30 it is already the new day. */
export const isoDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// ---------- Routing by hash ----------

const readRoute = () => location.hash.replace(/^#\/?/, '') || 'heute';
let route = readRoute();
const routeListeners = new Set<() => void>();
const changed = () => { route = readRoute(); routeListeners.forEach((l) => l()); };

// Going back finds the page where it was left
const scrolls = new Map<string, number>();
let entry: string = history.state?.k ?? crypto.randomUUID();
history.scrollRestoration = 'manual';
history.replaceState({ k: entry }, '');
addEventListener('scroll', () => scrolls.set(entry, scrollY), { passive: true });
addEventListener('hashchange', () => {
  const known: string | undefined = history.state?.k;
  entry = known ?? crypto.randomUUID();
  if (!known) history.replaceState({ k: entry }, '');
  const y = (known && scrolls.get(known)) || 0;
  changed();
  scrollTo(0, 0);
  if (y) requestAnimationFrame(() => scrollTo(0, y));
});
/** Keeps filters in the address without adding a step to go back through. */
export function setQuery(q: Record<string, string | undefined>) {
  const p = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1]));
  history.replaceState(history.state, '', `#/${route.split('?')[0]}${p.size ? `?${p}` : ''}`);
  changed();
}
export const useRoute = () => useSyncExternalStore((l) => { routeListeners.add(l); return () => routeListeners.delete(l); }, () => route);
export const useQuery = () => new URLSearchParams(useRoute().split('?')[1]);
export const go = (to: string) => { location.hash = `/${to}`; };
export const goBack = (fallback: string) => (history.length > 1 ? history.back() : go(fallback));

export const remember = {
  get<T>(key: string): T | undefined { try { return JSON.parse(localStorage.getItem(`sk:${key}`) ?? 'null') ?? undefined; } catch { return undefined; } },
  set(key: string, value: unknown) { try { localStorage.setItem(`sk:${key}`, JSON.stringify(value)); } catch { /* private mode */ } },
};
