// The trousers somebody keeps on for several days: suggestions start with them.
import { useState } from 'react';
import { ChevronRight, X } from 'lucide-react';
import type { Item, State } from '../shared.ts';
import { TYPES } from '../style/catalog.ts';
import { Picture } from './mat.tsx';
import { getData, isoDate, saveSettings, useData, wearStats } from './state.ts';
import { Button, Dialog } from './ui.tsx';

const isBottom = (i: Item) => i.status === 'active' && TYPES[i.attrs.type].slot === 'bottom' && i.attrs.type !== 'rock';
export const wearing = (d: State) => d.items.find((i) => i.id === d.settings.trousers?.id && isBottom(i));

export const wearTrousers = (id?: string) => saveSettings({ trousers: id ? { id, since: isoDate() } : null });

export function since(d: State) {
  const t = d.settings.trousers;
  const days = t ? Math.round((Date.parse(isoDate()) - Date.parse(t.since)) / 864e5) : 0;
  return days < 1 ? 'seit heute' : days === 1 ? 'seit gestern' : `seit ${days} Tagen`;
}

export function TrousersBar({ onChange, hint }: { onChange: (id?: string) => void; hint?: string }) {
  const data = useData();
  const [open, setOpen] = useState(false);
  const now = wearing(data), stats = wearStats(data.wears);
  const all = data.items.filter(isBottom).sort((a, b) => Number(b === now) - Number(a === now) || (stats.get(b.id)?.last ?? '').localeCompare(stats.get(a.id)?.last ?? '') || a.attrs.type.localeCompare(b.attrs.type));
  if (all.length < 2) return null;
  const choose = (id?: string) => { setOpen(false); if (id !== now?.id) { void wearTrousers(id); onChange(id); } };
  return (
    <div className="trousers">
      <button type="button" className="weather" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {now && <Picture item={now} />}
        <span>{now ? <><b>{now.attrs.name}</b><small>{hint ?? `Trägst du ${since(getData())}`}</small></> : 'Welche Hose trägst du gerade?'}</span>
        {!now && <ChevronRight />}
      </button>
      {now && <Button kind="quiet" icon={<X />} aria-label="Hose nicht mehr vormerken" onClick={() => choose()} />}
      {open && (
        <Dialog title="Welche Hose trägst du gerade?" onClose={() => setOpen(false)}>
          <p className="hint">Die ersten fünf Vorschläge bauen dann auf ihr auf, bis du wechselst.</p>
          <div className="pegs">
            {all.map((i) => <button key={i.id} type="button" className="peg" aria-pressed={i === now} onClick={() => choose(i.id)}><Picture item={i} /><small>{i.attrs.name}</small></button>)}
          </div>
        </Dialog>
      )}
    </div>
  );
}
