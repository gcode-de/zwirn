// The flat lay: pieces lie on a cutting mat in their true proportions.
import type { ReactNode } from 'react';
import type { Item } from '../shared.ts';
import { TYPES, type Slot, type TypeId } from '../style/catalog.ts';
import { api } from './state.ts';
import { Silhouette } from './silhouette.tsx';

const W = 134, H = 166; // cm

interface Spot { x: number; y: number; w: number; h: number; z: number }

/** Where each piece lies, in centimetres. */
function layout(items: Item[]): Map<string, Spot> {
  const out = new Map<string, Spot>();
  const of = (s: Slot) => items.filter((i) => TYPES[i.attrs.type].slot === s);
  const size = (i: Item, maxW: number, scale = 1) => {
    let h = TYPES[i.attrs.type].cm * scale, w = h * i.images.ratio;
    if (w > maxW) { h *= maxW / w; w = maxW; }
    return { w, h };
  };
  // Upper body from the outside in: the jacket lies at the back, the visible layer in front
  const upper = [...of('coat'), ...of('jacket'), ...of('top'), ...of('mid')];
  const at = [[[3, 12]], [[0, 3], [13, 38]], [[0, 1], [17, 24], [3, 52]], [[0, 1], [22, 14], [3, 36], [16, 56]]][Math.min(upper.length, 4) - 1] ?? [];
  upper.slice(0, 4).forEach((i, k) => out.set(i.id, { x: at[k][0], y: at[k][1], ...size(i, upper.length > 3 ? 72 : upper.length > 1 ? 80 : 88), z: k + 1 }));
  for (const i of of('dress')) {
    const s = size(i, 74);
    // Alone it takes the middle, with a layer it lies to the right like trousers do
    out.set(i.id, { x: upper.length ? W - s.w - 4 : (W - s.w) / 2 + 8, y: Math.max(4, Math.min(upper.length ? 40 : 18, H - s.h - 6)), ...s, z: 5 });
  }
  for (const i of of('bottom')) {
    const s = size(i, 58);
    out.set(i.id, { x: W - s.w - 3, y: Math.min(48, H - s.h - 4), ...s, z: 5 });
  }
  for (const i of of('shoes')) {
    const s = size(i, 46, 1.1);
    out.set(i.id, { x: 10, y: H - s.h - 5, ...s, z: 6 });
  }
  let y = 6;
  for (const i of [...of('extra'), ...of('glasses')].slice(0, 2)) {
    const s = size(i, 26, 1.25);
    out.set(i.id, { x: W - s.w - 8, y, ...s, z: 7 });
    y += s.h + 5;
  }
  return out;
}

export function Mat({ items, onPick, label, children }: { items: Item[]; onPick?: (i: Item) => void; label?: string; children?: ReactNode }) {
  const spots = layout(items);
  return (
    <div className="mat" role={onPick ? 'group' : 'img'} aria-label={label ?? items.map((i) => i.attrs.name).join(', ')}>
      {items.map((i) => {
        const s = spots.get(i.id);
        if (!s) return null;
        const style = { left: `${(s.x / W) * 100}%`, top: `${(s.y / H) * 100}%`, width: `${(s.w / W) * 100}%`, height: `${(s.h / H) * 100}%`, zIndex: s.z };
        const pic = <Picture item={i} kind={onPick ? 'full' : 'thumb'} />;
        return onPick
          ? <button key={i.id} type="button" className="mat-piece" style={style} onClick={() => onPick(i)} aria-label={`${i.attrs.name} öffnen`}>{pic}</button>
          : <span key={i.id} className="mat-piece" style={style}>{pic}</span>;
      })}
      {children}
    </div>
  );
}

export function Picture({ item, kind = 'thumb', alt = '' }: { item: Item; kind?: 'thumb' | 'full'; alt?: string }) {
  const src = api.img(item, kind);
  // A photo that could not be cut out keeps its rectangular frame
  return src ? <img src={src} alt={alt} draggable={false} loading={kind === 'thumb' ? 'lazy' : undefined} className={item.images.use === 'original' ? 'pic pic-photo' : 'pic'} /> : <Placeholder type={item.attrs.type} />;
}
export const Placeholder = ({ type, color = '#c3cbc7' }: { type: TypeId; color?: string }) => <Silhouette type={type} color={color} />;
