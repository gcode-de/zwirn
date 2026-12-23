import type { Account, Fashion, ImageUse, Invite, InviteInfo, Item, SavedOutfit, SavedTrip, Settings, State, TripData } from '../shared.ts';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export interface Weather { tMin: number; tMax: number; rain: boolean; source: 'vorhersage' | 'vorjahre' }
export interface Place { name: string; lat: number; lon: number }

export interface Api {
  login(name: string, password: string): Promise<unknown>;
  logout(): Promise<unknown>;
  invite(token: string): Promise<InviteInfo>;
  join(token: string, body: { name?: string; password: string; fashion?: Fashion }): Promise<unknown>;
  deleteAccount(password: string): Promise<unknown>;
  accounts(): Promise<{ users: Account[]; invites: Invite[] }>;
  addInvite(label: string): Promise<{ token: string }>;
  removeInvite(id: string): Promise<unknown>;
  resetLink(userId: string): Promise<{ token: string }>;
  removeUser(id: string): Promise<unknown>;
  password(old: string, next: string): Promise<unknown>;
  state(): Promise<State>;
  items(): Promise<Item[]>;
  upload(files: Blob[]): Promise<Item[]>;
  addLink(url: string): Promise<Item>;
  patchItem(id: string, body: { attrs?: object; status?: string }): Promise<Item>;
  removeItem(id: string): Promise<unknown>;
  rotate(id: string, degrees: number): Promise<Item>;
  useImage(id: string, use: ImageUse): Promise<Item>;
  studio(id: string): Promise<Item>;
  studioMany(ids: string[]): Promise<Item[]>;
  studioStop(): Promise<Item[]>;
  imageLink(id: string, url: string): Promise<Item>;
  replaceImage(id: string, file: Blob): Promise<Item>;
  saveOutfit(name: string, itemIds: string[]): Promise<SavedOutfit>;
  renameOutfit(id: string, name: string): Promise<unknown>;
  removeOutfit(id: string): Promise<unknown>;
  rate(itemIds: string[], value: 1 | -1 | 0): Promise<unknown>;
  wear(date: string, itemIds: string[]): Promise<unknown>;
  saveTrip(id: string, data: TripData): Promise<SavedTrip>;
  removeTrip(id: string): Promise<unknown>;
  settings(patch: Partial<Omit<Settings, 'place' | 'trousers'>> & { place?: Place | null; trousers?: Settings['trousers'] | null }): Promise<Settings>;
  aiKey(key: string | null): Promise<unknown>;
  addToken(label: string): Promise<{ token: string }>;
  removeToken(id: string): Promise<unknown>;
  places(q: string): Promise<Place[]>;
  weather(lat: number, lon: number, from: string, days: number): Promise<Weather>;
  img(item: Item, kind: 'thumb' | 'full' | ImageUse): string;
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(url, {
      method, credentials: 'same-origin',
      headers: { 'x-zwirn': '1', ...(body !== undefined && !form && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: form ? body : JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, 'Keine Verbindung zum Server.');
  }
  const data = await res.json().catch(() => undefined);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'Der Server antwortet nicht richtig.');
  return data as T;
}
const e = encodeURIComponent;

export const httpApi: Api = {
  login: (name, password) => call('POST', '/api/login', { name, password }),
  logout: () => call('POST', '/api/logout'),
  invite: (token) => call('POST', '/api/invite', { token }),
  join: (token, body) => call('POST', '/api/join', { token, ...body }),
  deleteAccount: (password) => call('DELETE', '/api/account', { password }),
  accounts: () => call('GET', '/api/admin'),
  addInvite: (label) => call('POST', '/api/admin/invites', { label }),
  removeInvite: (id) => call('DELETE', `/api/admin/invites/${e(id)}`),
  resetLink: (id) => call('POST', `/api/admin/users/${e(id)}/reset`, {}),
  removeUser: (id) => call('DELETE', `/api/admin/users/${e(id)}`),
  password: (old, next) => call('POST', '/api/password', { old, next }),
  state: () => call('GET', '/api/state'),
  items: () => call('GET', '/api/items'),
  upload: (files) => {
    const f = new FormData();
    files.forEach((b, i) => f.append('files', b, `foto-${i}.jpg`));
    return call('POST', '/api/items', f);
  },
  addLink: (url) => call('POST', '/api/items/link', { url }),
  patchItem: (id, body) => call('PATCH', `/api/items/${e(id)}`, body),
  removeItem: (id) => call('DELETE', `/api/items/${e(id)}`),
  rotate: (id, degrees) => call('POST', `/api/items/${e(id)}/rotate`, { degrees }),
  useImage: (id, use) => call('POST', `/api/items/${e(id)}/use`, { use }),
  studio: (id) => call('POST', `/api/items/${e(id)}/studio`),
  studioMany: (ids) => call('POST', '/api/studio', { ids }),
  studioStop: () => call('DELETE', '/api/studio'),
  imageLink: (id, url) => call('POST', `/api/items/${e(id)}/image-link`, { url }),
  replaceImage: (id, file) => { const f = new FormData(); f.append('file', file, 'bild'); return call('POST', `/api/items/${e(id)}/image`, f); },
  saveOutfit: (name, itemIds) => call('POST', '/api/outfits', { name, itemIds }),
  renameOutfit: (id, name) => call('PATCH', `/api/outfits/${e(id)}`, { name }),
  removeOutfit: (id) => call('DELETE', `/api/outfits/${e(id)}`),
  rate: (itemIds, value) => call('PUT', '/api/ratings', { itemIds, value }),
  wear: (date, itemIds) => call('PUT', `/api/wears/${date}`, { itemIds }),
  saveTrip: (id, data) => call('PUT', `/api/trips/${e(id)}`, data),
  removeTrip: (id) => call('DELETE', `/api/trips/${e(id)}`),
  settings: (patch) => call('PATCH', '/api/settings', patch),
  aiKey: (key) => call('PUT', '/api/ai-key', { key }),
  addToken: (label) => call('POST', '/api/tokens', { label }),
  removeToken: (id) => call('DELETE', `/api/tokens/${e(id)}`),
  places: (q) => call('GET', `/api/places?q=${e(q)}`),
  weather: (lat, lon, from, days) => call('GET', `/api/weather?lat=${lat}&lon=${lon}&from=${from}&days=${days}`),
  img: (item, kind) => {
    const { images: i } = item;
    const file = kind === 'thumb' ? (i.thumb ?? i[i.use]) : i[kind === 'full' ? i.use : kind];
    return file ? `/img/${item.id}/${file}` : '';
  },
};
