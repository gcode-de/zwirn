import { useSyncExternalStore } from 'react';
import { toPiece, type Item, type State } from '../shared.ts';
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
addEventListener('hashchange', () => { route = readRoute(); routeListeners.forEach((l) => l()); scrollTo(0, 0); });
export const useRoute = () => useSyncExternalStore((l) => { routeListeners.add(l); return () => routeListeners.delete(l); }, () => route);
export const go = (to: string) => { location.hash = `/${to}`; };
export const goBack = (fallback: string) => (history.length > 1 ? history.back() : go(fallback));

export const remember = {
  get<T>(key: string): T | undefined { try { return JSON.parse(localStorage.getItem(`sk:${key}`) ?? 'null') ?? undefined; } catch { return undefined; } },
  set(key: string, value: unknown) { try { localStorage.setItem(`sk:${key}`, JSON.stringify(value)); } catch { /* private mode */ } },
};
