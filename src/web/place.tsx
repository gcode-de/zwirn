import { useEffect, useState } from 'react';
import type { Place } from './api.ts';
import { api } from './state.ts';
import { Field } from './ui.tsx';

export function PlaceField({ label, value, onPick, onText, hint }: { label: string; value: string; onPick: (p: Place) => void; onText?: (t: string) => void; hint?: string }) {
  const [q, setQ] = useState(value);
  const [start] = useState(value);
  const [list, setList] = useState<Place[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2 || q === start) return setList([]);
    let on = true;
    const t = setTimeout(() => api.places(q).then((l) => { if (on) { setList(l); setFailed(false); } }).catch(() => on && setFailed(true)), 300);
    return () => { on = false; clearTimeout(t); };
  }, [q, start]);
  return (
    <div className="place">
      <Field label={label} hint={failed ? 'Die Ortssuche ist gerade nicht erreichbar.' : hint}>{(id) => <input id={id} value={q} autoComplete="off" placeholder="Stadt eingeben" onChange={(e) => { setQ(e.target.value); onText?.(e.target.value); }} />}</Field>
      {list.length > 0 && <ul className="suggest">{list.map((p) => <li key={`${p.lat}${p.lon}`}><button type="button" onClick={() => { onPick(p); setQ(p.name.split(',')[0]); setList([]); }}>{p.name}</button></li>)}</ul>}
    </div>
  );
}
