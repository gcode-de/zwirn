import { useState } from 'react';
import { Check, Pencil, Trash2 } from 'lucide-react';
import type { SavedOutfit } from '../../shared.ts';
import { Mat } from '../mat.tsx';
import { api, attempt, itemMap, toast, update, useData } from '../state.ts';
import { Button, Dialog, Empty, Field, Page } from '../ui.tsx';
import { wearToday } from './today.tsx';

export function Outfits() {
  const data = useData(), map = itemMap(data.items);
  const [edit, setEdit] = useState<SavedOutfit>();
  const [name, setName] = useState('');
  const remove = async (o: SavedOutfit) => {
    update((d) => ({ outfits: d.outfits.filter((x) => x.id !== o.id) }));
    if ((await attempt(() => api.removeOutfit(o.id).then(() => true))) === undefined) return update((d) => ({ outfits: [o, ...d.outfits] }));
    toast('Outfit gelöscht', async () => { const again = await attempt(() => api.saveOutfit(o.name, o.itemIds)); if (again) update((d) => ({ outfits: [again, ...d.outfits] })); });
  };
  return (
    <Page wide title="Outfits">
      {!data.outfits.length && <Empty title="Noch nichts gespeichert" action={<a className="btn btn-primary" href="#/kombinieren">Outfit bauen</a>}>Gefällt dir ein Vorschlag, tipp auf das Lesezeichen. Dann findest du ihn hier wieder.</Empty>}
      <div className="lookbook">
        {data.outfits.map((o) => {
          const items = o.itemIds.map((id) => map.get(id)!).filter(Boolean);
          return (
            <article key={o.id}>
              <a href={`#/kombinieren/${o.itemIds.join('+')}`} aria-label={`${o.name} öffnen`}><Mat items={items} label={o.name} /></a>
              <h2>{o.name}</h2>
              <div className="row">
                <Button kind="quiet" icon={<Check />} onClick={() => { void wearToday(o.itemIds); toast('Für heute eingetragen'); }}>Heute</Button>
                <Button kind="quiet" icon={<Pencil />} aria-label={`${o.name} umbenennen`} onClick={() => { setEdit(o); setName(o.name); }} />
                <Button kind="quiet" icon={<Trash2 />} aria-label={`${o.name} löschen`} onClick={() => remove(o)} />
              </div>
            </article>
          );
        })}
      </div>
      {edit && (
        <Dialog title="Outfit umbenennen" onClose={() => setEdit(undefined)}>
          <form onSubmit={async (e) => {
            e.preventDefault();
            const n = name.trim();
            if (n && (await attempt(() => api.renameOutfit(edit.id, n))) !== undefined) { update((d) => ({ outfits: d.outfits.map((x) => (x.id === edit.id ? { ...x, name: n } : x)) })); setEdit(undefined); }
          }}>
            <Field label="Name">{(id) => <input id={id} autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />}</Field>
            <div className="row row-end"><Button type="submit" kind="primary">Speichern</Button></div>
          </form>
        </Dialog>
      )}
    </Page>
  );
}
