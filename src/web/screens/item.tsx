import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArchiveRestore, ArrowLeft, Check, Heart, Plus, Link2, RotateCcw, RotateCw, Search, Shuffle, Sparkles, Trash2, Upload, X } from 'lucide-react';
import type { Attrs, ImageUse, Item } from '../../shared.ts';
import { toPiece } from '../../shared.ts';
import { FITS, formalityOf, hikes, info, MATERIALS, needsIron, PATTERNS, rainproof, SLOTS, slotsFor, suits, TYPE_IDS, TYPES, warmthOf, type Fit, type Pattern, type TypeId } from '../../style/catalog.ts';
import { colorName, SWATCHES } from '../../style/color.ts';
import { rankPartners } from '../../style/outfits.ts';
import { Picture } from '../mat.tsx';
import { wearing, wearTrousers } from '../trousers.tsx';
import { api, attempt, DEMO, getData, go, goBack, itemMap, me, meKey, pieces, putItem, toast, update, useData, wearStats } from '../state.ts';
import { Button, Chips, Dialog, Empty, Field, Page, Toggle } from '../ui.tsx';
import { Tile } from './closet.tsx';

/** Shows a change at once and saves it shortly after the last keystroke. */
export function useAttrs(item: Item) {
  const pending = useRef<object>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flush = async () => {
    clearTimeout(timer.current);
    const patch = pending.current;
    if (!Object.keys(patch).length) return;
    pending.current = {};
    const saved = await attempt(() => api.patchItem(item.id, { attrs: patch }));
    if (saved && !Object.keys(pending.current).length) putItem(saved);
  };
  const last = useRef(flush);
  last.current = flush;
  useEffect(() => () => void last.current(), [item.id]);
  const change = (patch: { [K in keyof Attrs]?: Attrs[K] | null }) => {
    const now = itemMap(getData().items).get(item.id) ?? item;
    const attrs = { ...now.attrs, ...patch } as Attrs;
    for (const [k, v] of Object.entries(patch)) if (v === null) delete attrs[k as keyof Attrs];
    putItem({ ...now, attrs });
    pending.current = { ...pending.current, ...patch };
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void last.current(), 500);
  };
  return { change, flush };
}

function Colors({ attrs, change }: { attrs: Attrs; change: ReturnType<typeof useAttrs>['change'] }) {
  const [open, setOpen] = useState<number>();
  const put = (n: number, hex: string) => change({ colors: attrs.colors.map((c, i) => (i === n ? { ...c, hex } : c)) });
  return (
    <div className="field">
      <span className="label">Farben, die größte zuerst</span>
      <div className="swatches">
        {attrs.colors.map((c, n) => <button key={n} type="button" className="swatch swatch-big" style={{ background: c.hex }} aria-label={`${colorName(c.hex)} ändern`} aria-expanded={open === n} onClick={() => setOpen(open === n ? undefined : n)} />)}
        {attrs.colors.length < 4 && <Button kind="quiet" icon={<Plus />} aria-label="Farbe hinzufügen" onClick={() => { change({ colors: [...attrs.colors, { hex: SWATCHES.weiß, share: 0.2 }] }); setOpen(attrs.colors.length); }} />}
      </div>
      {open !== undefined && attrs.colors[open] && (
        <div className="picker">
          <div className="swatches">{Object.entries(SWATCHES).map(([name, hex]) => <button key={name} type="button" className="swatch" style={{ background: hex }} title={name} aria-label={name} aria-pressed={colorName(attrs.colors[open].hex) === name} onClick={() => put(open, hex)} />)}</div>
          <div className="row">
            <label className="btn btn-plain">Genauer Ton<input type="color" className="color-input" value={attrs.colors[open].hex} onChange={(e) => put(open, e.target.value)} /></label>
            {attrs.colors.length > 1 && <Button kind="quiet" icon={<X />} onClick={() => { change({ colors: attrs.colors.filter((_, i) => i !== open) }); setOpen(undefined); }}>Entfernen</Button>}
          </div>
        </div>
      )}
    </div>
  );
}

const FORMAL = ['Sofa', 'Freizeit', 'Smart Casual', 'Büro', 'Anzug'];

export function Editor({ item, change, more = false }: { item: Item; change: ReturnType<typeof useAttrs>['change']; more?: boolean }) {
  const a = item.attrs, p = toPiece(item), { fashion } = useData().settings;
  return (
    <div className="editor">
      <Field label="Name">{(id) => <input id={id} value={a.name} maxLength={80} onChange={(e) => change({ name: e.target.value })} />}</Field>
      <Field label="Art" hint={a.unsure ? 'Hier war die Erkennung unsicher.' : undefined}>{(id) => (
        <select id={id} value={a.type} onChange={(e) => change({ type: e.target.value as TypeId, formality: null, warmth: null, rain: null, iron: null, trail: null })}>
          {slotsFor(fashion).map((s) => ({ ...s, types: TYPE_IDS.filter((t) => TYPES[t].slot === s.id && (suits(fashion, t) || t === a.type)) })).filter((s) => s.types.length).map((s) => <optgroup key={s.id} label={s.label}>{s.types.map((t) => <option key={t} value={t}>{TYPES[t].label}</option>)}</optgroup>)}
        </select>)}
      </Field>
      <Colors attrs={a} change={change} />
      <div className="field"><span className="label">Muster</span><Chips multi label="Muster" value={a.pattern} onChange={(pattern: Pattern) => change({ pattern })} options={Object.entries(PATTERNS).map(([id, label]) => ({ id: id as Pattern, label }))} /></div>
      <Field label="Material">{(id) => <select id={id} value={a.material} onChange={(e) => change({ material: e.target.value })}>{[...new Set([a.material, ...MATERIALS])].map((m) => <option key={m}>{m}</option>)}</select>}</Field>
      {['top', 'mid', 'jacket', 'dress', 'bottom'].includes(info(p).slot) && <Toggle label="Nur für Sport, Wandern und Zuhause" checked={!!a.active} onChange={(active) => change({ active })} />}
      {more && <>
        <div className="field"><span className="label">Schnitt</span><Chips multi label="Schnitt" value={a.fit} onChange={(fit: Fit) => change({ fit })} options={Object.entries(FITS).map(([id, label]) => ({ id: id as Fit, label }))} /></div>
        <Field label={`Wie schick? ${FORMAL[Math.round(formalityOf(p)) - 1]}`}>{(id) => <input id={id} type="range" className="tape-range" min="1" max="5" step="0.1" value={formalityOf(p)} onChange={(e) => change({ formality: Number(e.target.value) })} />}</Field>
        {!['glasses'].includes(info(p).slot) && <Field label={`Wie warm? ${warmthOf(p) < 1.5 ? 'luftig' : warmthOf(p) < 3 ? 'normal' : warmthOf(p) < 5 ? 'warm' : 'sehr warm'}`}>{(id) => <input id={id} type="range" className="tape-range" min="0" max="8" step="0.2" value={warmthOf(p)} onChange={(e) => change({ warmth: Number(e.target.value) })} />}</Field>}
        {['top', 'jacket', 'dress', 'bottom'].includes(info(p).slot) && <Toggle label="Muss gebügelt werden" checked={needsIron(p)} onChange={(iron) => change({ iron })} />}
        {['coat', 'jacket', 'shoes'].includes(info(p).slot) && <Toggle label="Hält Regen ab" checked={rainproof(p)} onChange={(rain) => change({ rain })} />}
        {info(p).slot === 'shoes' && <Toggle label="Taugt zum Wandern" checked={hikes(p)} onChange={(trail) => change({ trail })} />}
        <div className="pair">
          <Field label="Marke">{(id) => <input id={id} value={a.brand ?? ''} maxLength={60} onChange={(e) => change({ brand: e.target.value || null })} />}</Field>
          <Field label="Größe">{(id) => <input id={id} value={a.size ?? ''} maxLength={30} onChange={(e) => change({ size: e.target.value || null })} />}</Field>
        </div>
        <Field label="Preis in Euro">{(id) => <input id={id} type="number" inputMode="decimal" min="0" step="0.01" value={a.price ?? ''} onChange={(e) => change({ price: e.target.value === '' ? null : Number(e.target.value) })} />}</Field>
        <Field label="Notiz">{(id) => <textarea id={id} rows={2} maxLength={500} value={a.note ?? ''} onChange={(e) => change({ note: e.target.value || null })} />}</Field>
      </>}
    </div>
  );
}

const USES: { id: ImageUse; label: string }[] = [{ id: 'studio', label: 'KI-Ansicht' }, { id: 'cutout', label: 'Freigestellt' }, { id: 'original', label: 'Foto' }];

export function PictureTools({ item }: { item: Item }) {
  const { ai } = useData();
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<Item>) => { setBusy(true); const r = await attempt(fn); if (r) putItem(r); setBusy(false); };
  const [link, setLink] = useState<string>();
  const search = `https://www.google.com/search?udm=2&q=${encodeURIComponent([item.attrs.brand, item.attrs.name].filter(Boolean).join(' '))}`;
  const have = USES.filter((u) => item.images[u.id]);
  return (
    <div className="picture-tools" aria-busy={busy}>
      <div className="row">
        {have.length > 1 && <Chips label="Bild auswählen" multi value={item.images.use} onChange={(use) => use !== item.images.use && act(() => api.useImage(item.id, use))} options={have} />}
        <span className="turn">
        <Button kind="quiet" disabled={busy} icon={<RotateCcw />} aria-label="Etwas nach links drehen" onClick={() => act(() => api.rotate(item.id, -4))} />
        <Button kind="quiet" disabled={busy} icon={<RotateCw />} aria-label="Etwas nach rechts drehen" onClick={() => act(() => api.rotate(item.id, 4))} />
        <Button kind="quiet" disabled={busy} aria-label="Um 90 Grad drehen" onClick={() => act(() => api.rotate(item.id, 90))}>90°</Button>
        </span>
      </div>
      <div className="row">
        {ai.ready || DEMO
          ? <Button disabled={busy || item.studioRunning} icon={<Sparkles />} onClick={() => act(() => api.studio(item.id))}>{item.studioRunning ? 'KI arbeitet, etwa 30 Sekunden' : item.images.studio ? 'Neue Frontalansicht' : 'Frontalansicht erzeugen'}</Button>
          : <a className="btn btn-quiet" href="#/einstellungen"><Sparkles />Frontalansicht</a>}
        <label className="btn btn-quiet"><Upload />Eigenes Bild<input type="file" className="sr" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void act(() => api.replaceImage(item.id, f)); }} /></label>
        <Button kind="quiet" icon={<Link2 />} aria-expanded={link !== undefined} onClick={() => setLink(link === undefined ? '' : undefined)}>Bild aus dem Netz</Button>
      </div>
      {link !== undefined && (
        <form className="linkform" onSubmit={async (e) => { e.preventDefault(); await act(async () => { const r = await api.imageLink(item.id, link); setLink(undefined); return r; }); }}>
          <div className="search"><Link2 /><input type="url" placeholder="Link zum Bild oder zum Artikel" aria-label="Link zum Bild oder zum Artikel" value={link} onChange={(e) => setLink(e.target.value)} /></div>
          <Button type="submit" disabled={busy || !link.trim()}>{busy ? 'Lädt' : 'Holen'}</Button>
        </form>
      )}
      {link !== undefined && <a className="btn btn-quiet self-start" href={search} target="_blank" rel="noreferrer"><Search />Im Netz danach suchen</a>}
    </div>
  );
}

export async function removeItem(item: Item) {
  if ((await attempt(() => api.removeItem(item.id).then(() => true))) !== undefined) {
    update((d) => ({
      items: d.items.filter((i) => i.id !== item.id),
      outfits: d.outfits.map((o) => ({ ...o, itemIds: o.itemIds.filter((x) => x !== item.id) })).filter((o) => o.itemIds.length > 1),
    }));
    return true;
  }
  return false;
}

export function ItemPage({ id }: { id: string }) {
  const data = useData();
  const item = itemMap(data.items).get(id);
  return item ? <ItemView key={id} item={item} /> : <Page title="Teil"><Empty title="Dieses Teil gibt es nicht mehr" action={<a className="btn btn-primary" href="#/schrank">Zum Schrank</a>} /></Page>;
}

function ItemView({ item }: { item: Item }) {
  const data = useData();
  const { change, flush } = useAttrs(item);
  const [ask, setAsk] = useState(false);
  const stats = wearStats(data.wears).get(item.id);
  const wardrobe = pieces(data.items), map = itemMap(data.items);
  const slot = TYPES[item.attrs.type].slot;
  const on = wearing(data)?.id === item.id;
  const partners = useMemo(() => {
    const self = toPiece(item), ctx = me(data);
    // Two of every kind, so the strip shows combinations and not eight trousers
    return SLOTS.filter((s) => s.id !== slot && s.id !== 'extra').flatMap((s) => rankPartners(wardrobe, [self], s.id, ctx).filter((r) => r.score >= 60).slice(0, 2)).sort((a, b) => b.score - a.score).slice(0, 8);
  }, [item.attrs, wardrobe, meKey(data)]);
  const setStatus = async (status: 'active' | 'archived') => {
    await flush();
    const r = await attempt(() => api.patchItem(item.id, { status }));
    if (r) { putItem(r); toast(status === 'archived' ? 'Aussortiert' : 'Hängt wieder im Schrank'); }
  };
  const facts = [
    stats ? `${stats.count} mal getragen, zuletzt am ${new Date(stats.last).toLocaleDateString('de-DE')}` : 'Noch nicht als getragen eingetragen',
    item.attrs.price && stats ? `${(item.attrs.price / stats.count).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })} pro Tragen` : '',
  ].filter(Boolean);

  return (
    <Page wide title={item.attrs.name} actions={<>
      <Button kind="quiet" icon={<ArrowLeft />} aria-label="Zurück" className="back" onClick={() => goBack('schrank')} />
      <Button kind="quiet" icon={<Heart />} aria-label="Lieblingsteil" aria-pressed={!!item.attrs.favorite} className="heart" onClick={() => change({ favorite: !item.attrs.favorite })} />
    </>}>
      <div className="stage">
        <div className="stage-mat">
          <div className="mat mat-single"><Picture item={item} kind="full" alt={item.attrs.name} /></div>
          {item.problem && <p className="problem">{item.problem}</p>}
          <PictureTools item={item} />
        </div>
        <div className="stage-side">
          <p className="facts">{facts.join('. ')}</p>
          <div className="actions"><Button kind="primary" icon={<Shuffle />} onClick={() => go(`kombinieren/${item.id}`)}>Outfit damit bauen</Button>
            {slot === 'bottom' && item.attrs.type !== 'rock' && item.status === 'active' && <Button icon={<Check />} aria-pressed={on} onClick={() => { void wearTrousers(on ? undefined : item.id); if (!on) toast('Gemerkt, die Vorschläge bauen jetzt darauf auf'); }}>Trage ich gerade</Button>}
          </div>
          <Editor item={item} change={change} more />
          <div className="row row-end">
            {item.status === 'archived' ? <Button kind="quiet" icon={<ArchiveRestore />} onClick={() => setStatus('active')}>Zurück in den Schrank</Button> : <Button kind="quiet" icon={<Archive />} onClick={() => setStatus('archived')}>Aussortieren</Button>}
            <Button kind="quiet" icon={<Trash2 />} onClick={() => setAsk(true)}>Löschen</Button>
          </div>
        </div>
      </div>
      {partners.length > 0 && <section className="rail"><h2>Passt gut dazu</h2><div className="tiles tiles-row">{partners.map((p) => <Tile key={p.piece.id} item={map.get(p.piece.id)!} sub="" />)}</div></section>}
      {ask && (
        <Dialog title="Teil löschen?" onClose={() => setAsk(false)}>
          <p>„{item.attrs.name}“ verschwindet mit allen Bildern und aus gespeicherten Outfits. Das lässt sich nicht rückgängig machen. Zum Weglegen reicht „Aussortieren“.</p>
          <div className="row row-end"><Button onClick={() => setAsk(false)}>Behalten</Button><Button kind="danger" onClick={async () => { if (await removeItem(item)) { go('schrank'); toast('Gelöscht'); } }}>Löschen</Button></div>
        </Dialog>
      )}
    </Page>
  );
}
