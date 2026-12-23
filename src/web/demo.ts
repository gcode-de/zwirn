// The demo build: everything lives in memory, the data comes from the demo folder.
import { cleanTrip, DEFAULT_SETTINGS, patchAttrs, patchSettings, type Item, type State } from '../shared.ts';
import { ApiError, type Api } from './api.ts';

let s: State;
const clone = <T,>(v: T): T => structuredClone(v);
const later = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const find = (id: string) => { const i = s.items.find((x) => x.id === id); if (!i) throw new ApiError(404, 'Das gibt es nicht mehr.'); return i; };
const uid = () => Math.random().toString(36).slice(2, 12);
const local = new Map<string, string>();
const only = (what: string): never => { throw new ApiError(422, `${what} gibt es nur in der echten App.`); };

export const demoApi: Api = {
  login: async () => ({}), logout: async () => ({}), password: async () => ({}),
  invite: async () => only('Einladungen'), join: async () => only('Einladungen'), deleteAccount: async () => only('Konten'), accounts: async () => only('Konten'),
  addInvite: async () => only('Einladungen'), removeInvite: async () => only('Einladungen'), resetLink: async () => only('Konten'), removeUser: async () => only('Konten'),
  state: async () => { s ??= await (await fetch('./demo/state.json')).json(); return { ...clone(s), settings: { ...DEFAULT_SETTINGS, ...s.settings } }; },
  items: async () => clone(s.items),
  upload: async (files) => {
    const added: Item[] = files.map((f) => {
      const id = uid();
      local.set(id, URL.createObjectURL(f));
      return { id, status: 'processing', attrs: { type: 'tshirt', name: 'Neues Teil', colors: [{ hex: '#8d9094', share: 1 }], pattern: 'uni', fit: 'normal', material: 'Baumwolle' }, images: { use: 'original', original: 'x', ratio: 0.8 }, createdAt: new Date().toISOString() };
    });
    s.items.unshift(...added);
    void later(2500).then(() => { for (const i of added) { i.status = 'review'; i.problem = 'In der Demo wird nichts freigestellt. In der echten App passiert das hier automatisch.'; } });
    return clone(added);
  },
  addLink: async () => only('Das Holen von Shop-Links'),
  patchItem: async (id, b) => { const i = find(id); if (b.attrs) i.attrs = { ...patchAttrs(i.attrs, b.attrs), unsure: undefined }; if (b.status) i.status = b.status as Item['status']; return clone(i); },
  removeItem: async (id) => { s.items = s.items.filter((i) => i.id !== id); },
  rotate: async () => only('Das Drehen'),
  useImage: async (id, use) => { const i = find(id); i.images.use = use; return clone(i); },
  studio: async () => only('Die KI-Frontalansicht'),
  studioMany: async () => only('Die KI-Frontalansicht'), studioStop: async () => clone(s.items), imageLink: async () => only('Das Holen von Bildern'),
  replaceImage: async () => only('Das Ersetzen von Bildern'),
  saveOutfit: async (name, itemIds) => { const o = { id: uid(), name, itemIds, createdAt: new Date().toISOString() }; s.outfits.unshift(o); return clone(o); },
  renameOutfit: async (id, name) => { const o = s.outfits.find((x) => x.id === id); if (o) o.name = name; },
  removeOutfit: async (id) => { s.outfits = s.outfits.filter((o) => o.id !== id); },
  rate: async () => {}, wear: async () => {},
  saveTrip: async (id, d) => { const data = cleanTrip(d)!; s.trips = [{ id, data }, ...s.trips.filter((t) => t.id !== id)]; return { id, data }; },
  removeTrip: async (id) => { s.trips = s.trips.filter((t) => t.id !== id); },
  settings: async (p) => (s.settings = patchSettings({ ...DEFAULT_SETTINGS, ...s.settings }, p)),
  aiKey: async () => only('Ein KI-Zugang'), addToken: async () => only('Zugänge'), removeToken: async () => {},
  places: async () => only('Die Ortssuche'), weather: async () => only('Das Wetter'),
  img: (i, kind) => {
    const mine = local.get(i.id);
    if (mine) return mine;
    const f = kind === 'thumb' ? (i.images.use === 'original' ? i.images.original : i.images.thumb) : i.images[kind === 'full' ? i.images.use : kind];
    return f ? `./demo/${f}` : '';
  },
};
