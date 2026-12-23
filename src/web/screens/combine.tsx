import { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Check, Lock, LockOpen, Shuffle } from 'lucide-react';
import { slotsFor, TYPES, type Piece, type Slot } from '../../style/catalog.ts';
import { coatFor, diverse, generate, outfitKey, rankPartners } from '../../style/outfits.ts';
import { scoreOutfit } from '../../style/score.ts';
import { ConditionsBar, useConditions } from '../conditions.tsx';
import { wearing } from '../trousers.tsx';
import { Mat, Picture } from '../mat.tsx';
import { go, itemMap, pieces, toast, useData } from '../state.ts';
import { Button, Empty, Page, Reasons, Score, Tape } from '../ui.tsx';
import { saveOutfit, wearToday } from './today.tsx';

type Pick = Partial<Record<Slot, string>>;
const OPTIONAL: Slot[] = ['coat', 'jacket', 'mid', 'dress', 'glasses', 'extra'];
/** A dress and what it replaces cannot be on at the same time. */
const instead = (s: Slot): Slot[] => (s === 'dress' ? ['top', 'bottom'] : s === 'top' || s === 'bottom' ? ['dress'] : []);

export function Combine({ start }: { start: string[] }) {
  const data = useData();
  const c = useConditions();
  const wardrobe = pieces(data.items), map = itemMap(data.items);
  const slotOf = (id: string) => TYPES[map.get(id)!.attrs.type].slot;
  const own = wearing(data)?.id;
  // Nothing chosen yet: start from the trousers that are on anyway
  const given = start.length ? start.filter((id) => map.get(id)?.status === 'active') : own ? [own] : [];
  const toPick = (ids: string[]): Pick => Object.fromEntries(ids.map((id) => [slotOf(id), id]));

  const withCoat = (parts: Piece[]) => { const { coat } = coatFor(parts, wardrobe, c.ctx); return coat && !parts.some((p) => TYPES[p.type].slot === 'coat') ? [...parts, coat] : parts; };

  const [locked, setLocked] = useState<Slot[]>(() => (given.length === 1 ? [slotOf(given[0])] : []));
  const [pick, setPick] = useState<Pick>(() => {
    if (given.length > 1) return toPick(given);
    const best = generate(wardrobe, { ctx: c.ctx, fixed: given })[0];
    return toPick(best ? withCoat(best.pieces).map((p) => p.id) : given);
  });
  const seen = useRef<string[]>([]);

  const chosen = wardrobe.filter((p) => Object.values(pick).includes(p.id));
  const items = chosen.map((p) => map.get(p.id)!);
  const dressed = !!pick.shoes && !!(pick.dress || (pick.bottom && (pick.top || pick.mid)));
  const verdict = useMemo(() => scoreOutfit(chosen, c.ctx), [chosen.map((p) => p.id).join(), c.ctx]);

  const shuffle = () => {
    const fixed = locked.map((s) => pick[s]).filter((x): x is string => !!x);
    // A locked empty slot stays empty
    const barred = new Set(locked.filter((s) => !pick[s]));
    const pool = generate(wardrobe.filter((p) => !barred.has(TYPES[p.type].slot)), { ctx: c.ctx, fixed, minScore: 60 });
    const options = diverse(pool.length ? pool : generate(wardrobe, { ctx: c.ctx, fixed }).slice(0, 40), 16, 40);
    const fresh = options.filter((o) => !seen.current.includes(outfitKey(o.pieces.map((p) => p.id))));
    const from = fresh.length ? fresh : options;
    if (!from.length) return toast('Mit den festgehaltenen Teilen geht keine Kombination auf.');
    const o = from[Math.floor(Math.random() * Math.min(5, from.length))];
    seen.current = [...(fresh.length ? seen.current : []), outfitKey(o.pieces.map((p) => p.id))];
    setPick((old) => ({ ...toPick((barred.has('coat') ? o.pieces : withCoat(o.pieces)).map((p) => p.id)), ...(old.glasses && !barred.has('glasses') && { glasses: old.glasses }), ...(old.extra && { extra: old.extra }) }));
  };

  const rows = slotsFor(data.settings.fashion).filter((s) => wardrobe.some((p) => TYPES[p.type].slot === s.id));
  if (!wardrobe.length) return <Page title="Kombinieren"><Empty title="Hier brauchst du Teile im Schrank" action={<a className="btn btn-primary" href="#/aufnehmen">Teile aufnehmen</a>} /></Page>;

  return (
    <Page wide title="Kombinieren">
      <div className="stage stage-combine">
        <div className="stage-mat"><Mat items={items} onPick={(i) => go(`teil/${i.id}`)} /></div>
        <div className="stage-side">
          <ConditionsBar c={c} />
          <div className="racks">
            {rows.map((s) => <Rack key={s.id} slot={s.id} label={s.label} value={pick[s.id]} locked={locked.includes(s.id)}
              ranked={rankPartners(wardrobe, chosen, s.id, c.ctx)}
              onLock={() => setLocked((l) => (l.includes(s.id) ? l.filter((x) => x !== s.id) : [...l, s.id]))}
              onPick={(id) => setPick((p) => { const n = { ...p }; if (id) { n[s.id] = id; for (const x of instead(s.id)) delete n[x]; } else delete n[s.id]; return n; })} />)}
          </div>
          <div className="dock">
            {dressed ? <Score value={verdict.score} /> : <p className="hint">Es fehlt noch {[!pick.dress && !(pick.top || pick.mid) && 'ein Oberteil', !pick.dress && !pick.bottom && (data.settings.fashion === 'herren' ? 'eine Hose' : 'Hose oder Rock'), !pick.shoes && 'Schuhe'].filter(Boolean).join(', ')}.</p>}
            <div className="actions">
              <Button kind="primary" icon={<Shuffle />} onClick={shuffle}>Neu mischen</Button>
              <Button icon={<Bookmark />} disabled={!dressed} onClick={() => saveOutfit(items)}>Speichern</Button>
              <Button kind="quiet" icon={<Check />} aria-label="Heute anziehen" disabled={!dressed} onClick={() => { void wearToday(items.map((i) => i.id)); toast('Für heute eingetragen'); }} />
            </div>
          </div>
          {dressed && <Reasons list={verdict.reasons} max={5} />}
        </div>
      </div>
    </Page>
  );
}

function Rack({ slot, label, value, locked, ranked, onPick, onLock }: { slot: Slot; label: string; value?: string; locked: boolean; ranked: ReturnType<typeof rankPartners>; onPick: (id?: string) => void; onLock: () => void }) {
  const map = itemMap(useData().items);
  const strip = useRef<HTMLDivElement>(null);
  // The order stays put while you compare, only the marks below the pieces change
  const order = useRef<string[]>([]);
  const ids = ranked.map((r) => r.piece.id);
  order.current = [...order.current.filter((id) => ids.includes(id)), ...ids.filter((id) => !order.current.includes(id))];
  const score = new Map(ranked.map((r) => [r.piece.id, r.score]));
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (el && strip.current) strip.current.scrollTo({ left: el.offsetLeft - (strip.current.clientWidth - el.clientWidth) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [value]);
  return (
    <section className="rack" data-slot={slot}>
      <header>
        <h2>{label}</h2>
        <button type="button" className="lock" aria-pressed={locked} aria-label={`${label} festhalten, gerade ${locked ? 'fest' : 'frei'}`} onClick={onLock}>{locked ? <Lock /> : <LockOpen />}<span>{locked ? 'fest' : 'frei'}</span></button>
      </header>
      <div className="strip" ref={strip}>
        {OPTIONAL.includes(slot) && <button type="button" className="peg peg-none" aria-pressed={!value} onClick={() => onPick()}>ohne</button>}
        {order.current.map((id) => {
          const i = map.get(id)!;
          return (
            <button key={id} type="button" className="peg" aria-pressed={value === id} aria-label={i.attrs.name} title={i.attrs.name} onClick={() => onPick(value === id && OPTIONAL.includes(slot) ? undefined : id)}>
              <Picture item={i} /><Tape small value={score.get(id) ?? 0} />
            </button>
          );
        })}
      </div>
    </section>
  );
}
