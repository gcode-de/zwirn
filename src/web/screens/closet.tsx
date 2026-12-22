import { useMemo, useState } from 'react';
import { Heart, Search, X } from 'lucide-react';
import type { Item } from '../../shared.ts';
import { SLOTS, TYPES, type Slot } from '../../style/catalog.ts';
import { colorName, lch, SWATCHES, type ColorName } from '../../style/color.ts';
import { Picture, Placeholder } from '../mat.tsx';
import { remember, useData, wearStats } from '../state.ts';
import { Chips, Empty, Page } from '../ui.tsx';

type Sort = 'art' | 'neu' | 'farbe' | 'selten';
const SORTS: Record<Sort, string> = { art: 'Nach Art', neu: 'Neueste zuerst', farbe: 'Nach Farbe', selten: 'Selten getragen' };
interface Filter { slot: Slot | 'alle'; color?: ColorName; q: string; sort: Sort; fav: boolean; archived: boolean }

const hueKey = (i: Item) => { const c = lch(i.attrs.colors[0].hex); return c.c < 0.035 ? 1000 + (1 - c.l) * 100 : (c.h + 330) % 360 + (1 - c.l) * 10; };

export const Tile = ({ item, sub }: { item: Item; sub?: string }) => (
  <a className="tile" href={`#/teil/${item.id}`}>
    <span className="tile-pic">{item.status === 'processing' ? <span className="working"><Placeholder type={item.attrs.type} /></span> : <Picture item={item} />}{item.attrs.favorite && <Heart className="tile-heart" aria-label="Lieblingsteil" />}</span>
    <span className="tile-name">{item.attrs.name}</span>
    {(sub ?? item.attrs.brand) && <span className="tile-sub">{sub ?? item.attrs.brand}</span>}
  </a>
);

export function Closet() {
  const { items, wears } = useData();
  const [f, setF] = useState<Filter>(() => ({ slot: 'alle', q: '', sort: remember.get<Sort>('sort') ?? 'art', fav: false, archived: false }));
  const patch = (p: Partial<Filter>) => setF((o) => ({ ...o, ...p }));
  const stats = wearStats(wears);
  const pool = useMemo(() => items.filter((i) => i.status === (f.archived ? 'archived' : 'active')), [items, f.archived]);
  const archived = items.filter((i) => i.status === 'archived').length;
  const counts = new Map<Slot, number>();
  for (const i of pool) counts.set(TYPES[i.attrs.type].slot, (counts.get(TYPES[i.attrs.type].slot) ?? 0) + 1);
  const inSlot = pool.filter((i) => f.slot === 'alle' || TYPES[i.attrs.type].slot === f.slot);
  const colors = (Object.keys(SWATCHES) as ColorName[]).filter((c) => inSlot.some((i) => i.attrs.colors.some((x) => colorName(x.hex) === c)));
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = inSlot.filter((i) => {
    if (f.fav && !i.attrs.favorite) return false;
    if (f.color && !i.attrs.colors.some((c, n) => colorName(c.hex) === f.color && (n === 0 || c.share >= 0.2))) return false;
    const text = [i.attrs.name, i.attrs.brand, TYPES[i.attrs.type].label, i.attrs.material, i.attrs.pattern, i.attrs.note, ...i.attrs.colors.map((c) => colorName(c.hex))].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const worn = (i: Item) => stats.get(i.id)?.count ?? 0;
  if (f.sort === 'farbe') list.sort((a, b) => hueKey(a) - hueKey(b));
  if (f.sort === 'selten') list.sort((a, b) => worn(a) - worn(b) || (stats.get(a.id)?.last ?? '').localeCompare(stats.get(b.id)?.last ?? ''));
  const groups = f.sort === 'art'
    ? SLOTS.map((s) => ({ title: s.label, list: list.filter((i) => TYPES[i.attrs.type].slot === s.id).sort((a, b) => a.attrs.type.localeCompare(b.attrs.type) || hueKey(a) - hueKey(b)) })).filter((g) => g.list.length)
    : [{ title: '', list }];
  const filtered = f.slot !== 'alle' || f.color || f.q || f.fav;

  return (
    <Page title={f.archived ? 'Aussortiert' : 'Schrank'} wide>
      {!items.length ? <Empty title="Noch hängt hier nichts" action={<a className="btn btn-primary" href="#/aufnehmen">Teile aufnehmen</a>}>Ein Foto pro Teil genügt. Freistellen und Einsortieren passiert von allein.</Empty> : <>
        <div className="filters">
          <div className="search"><Search /><input type="search" placeholder="Suchen" aria-label="Schrank durchsuchen" value={f.q} onChange={(e) => patch({ q: e.target.value })} /></div>
          <select aria-label="Sortierung" value={f.sort} onChange={(e) => { remember.set('sort', e.target.value); patch({ sort: e.target.value as Sort }); }}>{Object.entries(SORTS).map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
          <Chips label="Art" value={f.slot} onChange={(slot) => patch({ slot: slot === f.slot ? 'alle' : slot, color: undefined })}
            options={[{ id: 'alle' as const, label: `Alles ${pool.length}` }, ...SLOTS.filter((s) => counts.get(s.id)).map((s) => ({ id: s.id, label: `${s.label} ${counts.get(s.id)}` }))]} />
          <div className="swatches" role="group" aria-label="Farbe">
            {colors.map((c) => <button key={c} type="button" className="swatch" style={{ background: SWATCHES[c] }} title={c} aria-label={c} aria-pressed={f.color === c} onClick={() => patch({ color: f.color === c ? undefined : c })} />)}
            <button type="button" className="chip" aria-pressed={f.fav} onClick={() => patch({ fav: !f.fav })}><Heart />Lieblinge</button>
            {filtered && <button type="button" className="chip chip-quiet" onClick={() => patch({ slot: 'alle', color: undefined, q: '', fav: false })}><X />Filter löschen</button>}
          </div>
        </div>
        {!list.length && <Empty title="Nichts gefunden">{filtered ? 'Mit diesen Filtern hängt nichts im Schrank.' : f.archived ? 'Du hast noch nichts aussortiert.' : 'Neue Teile warten noch auf deine Bestätigung.'}</Empty>}
        {groups.map((g) => (
          <section key={g.title} className="rail">
            {g.title && <h2>{g.title}<small>{g.list.length}</small></h2>}
            <div className="tiles">{g.list.map((i) => <Tile key={i.id} item={i} sub={f.sort === 'selten' ? (worn(i) ? `${worn(i)} mal getragen` : 'noch nie getragen') : undefined} />)}</div>
          </section>
        ))}
        {(archived > 0 || f.archived) && <button type="button" className="linklike" onClick={() => patch({ archived: !f.archived, slot: 'alle', color: undefined })}>{f.archived ? 'Zurück zum Schrank' : `Aussortierte Teile ansehen (${archived})`}</button>}
      </>}
    </Page>
  );
}
