import { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Check, ChevronLeft, ChevronRight, Settings, Shuffle, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import type { Item } from '../../shared.ts';
import { FEEL } from '../../shared.ts';
import { needsIron, TYPES, type TypeId } from '../../style/catalog.ts';
import { addAccessories, coatFor, freshen, generate, lineup, missingFor, outfitKey, type Outfit } from '../../style/outfits.ts';
import { OCCASIONS } from '../../style/score.ts';
import { ConditionsBar, useConditions } from '../conditions.tsx';
import { TrousersBar, wearing } from '../trousers.tsx';
import { Mat } from '../mat.tsx';
import { api, attempt, getData, go, isoDate, itemMap, pieces, saveSettings, toast, update, useData, wearStats } from '../state.ts';
import { Button, Chips, Empty, Page, Reasons, Score } from '../ui.tsx';

/** Worn for days in a row, unlike sweatpants or swim shorts */
const STAY: TypeId[] = ['jeans', 'chino', 'stoffhose', 'shorts', 'jeansshorts'];
export async function wearToday(ids: string[]) {
  const date = isoDate(), before = getData().wears;
  const next = [{ date, itemIds: ids }, ...before.filter((w) => w.date !== date)].filter((w) => w.itemIds.length);
  update(() => ({ wears: next }));
  // Trousers stay on for days, so the next suggestions start from them
  const map = itemMap(getData().items), own = ids.map((id) => map.get(id)).find((i) => i && STAY.includes(i.attrs.type));
  if (own && wearing(getData())?.id !== own.id) void saveSettings({ trousers: { id: own.id, since: date } });
  if ((await attempt(() => api.wear(date, ids).then(() => true))) === undefined) update(() => ({ wears: before }));
}
export async function rate(ids: string[], value: 1 | -1 | 0) {
  const key = outfitKey(ids), before = getData().ratings;
  update((d) => ({ ratings: [...d.ratings.filter((r) => outfitKey(r.ids) !== key), ...(value ? [{ ids, value }] : [])] }));
  if ((await attempt(() => api.rate(ids, value).then(() => true))) === undefined) update(() => ({ ratings: before }));
}
/** A name a person would give: the two pieces that define the look. */
export function nameFor(items: Item[]): string {
  const of = (s: string) => items.find((i) => TYPES[i.attrs.type].slot === s)?.attrs.name;
  return [of('jacket') ?? of('mid') ?? of('top') ?? of('dress'), of('bottom') ?? (of('jacket') || of('mid') ? of('dress') : undefined)].filter(Boolean).join(' und ') || 'Outfit';
}
export async function saveOutfit(items: Item[]) {
  const o = await attempt(() => api.saveOutfit(nameFor(items), items.map((i) => i.id)));
  if (!o) return;
  update((d) => ({ outfits: [o, ...d.outfits] }));
  toast('Gespeichert unter „Outfits“');
}

/** Turns a dislike into a preference, right where it comes up. */
function Why({ items, onDone }: { items: Item[]; onDone: () => void }) {
  const s = getData().settings;
  const types = [...new Set(items.filter((i) => ['jacket', 'mid', 'top', 'dress', 'bottom', 'shoes'].includes(TYPES[i.attrs.type].slot)).map((i) => i.attrs.type))].filter((t) => !s.prefs[t]);
  const options: { id: string; label: string; patch: Parameters<typeof saveSettings>[0] }[] = [
    ...(s.feel < 7 ? [{ id: 'warm', label: 'Zu warm', patch: { feel: Math.min(FEEL.max, s.feel < 0 ? 0 : s.feel < 4 ? 4 : 7) } }] : []),
    ...(s.feel > -4 ? [{ id: 'kalt', label: 'Zu kalt', patch: { feel: Math.max(FEEL.min, s.feel > 4 ? 4 : s.feel > 0 ? 0 : -4) } }] : []),
    ...(!s.noIron && items.some((i) => needsIron({ id: i.id, ...i.attrs })) ? [{ id: 'iron', label: 'Will nicht bügeln', patch: { noIron: true } }] : []),
    ...types.map((t: TypeId) => ({ id: t, label: `${TYPES[t].plural} seltener`, patch: { prefs: { ...s.prefs, [t]: 'selten' as const } } })),
  ];
  const before = { feel: s.feel, noIron: s.noIron, prefs: s.prefs };
  return (
    <section className="why" aria-label="Was hat gestört?">
      <header><h2>Was hat gestört?</h2><Button kind="quiet" icon={<X />} aria-label="Nichts davon" onClick={onDone} /></header>
      <Chips multi label="Was hat gestört?" value={undefined} options={options} onChange={(id) => { void saveSettings(options.find((o) => o.id === id)!.patch); onDone(); toast('Gemerkt, die Vorschläge sind angepasst', () => void saveSettings(before)); }} />
    </section>
  );
}

export function Today() {
  const data = useData();
  const c = useConditions();
  const [at, setAt] = useState(0);
  const map = itemMap(data.items), wardrobe = pieces(data.items), today = isoDate();
  const worn = data.wears.find((w) => w.date === today);

  // Ratings change the order next time, not under the user's finger
  const taste = useRef(c.ctx.taste).current;
  // Marking an outfit as worn may change the trousers, but must not reshuffle what is on screen
  const [bottom, setBottom] = useState(() => wearing(data)?.id);
  const key = JSON.stringify([c.cond, wardrobe.length, bottom, { ...data.settings, place: 0, tuned: 0, trousers: 0 }]);
  const list = useMemo<Outfit[]>(() => {
    const ctx = { ...c.ctx, taste };
    // A mediocre outfit beats an empty page
    const good = generate(wardrobe, { ctx, minScore: 40 }), all = good.length ? good : generate(wardrobe, { ctx, minScore: 12 });
    const mine = bottom ? all.filter((o) => o.pieces.some((p) => p.id === bottom)).slice(0, 1500) : [];
    const past = new Map([...wearStats(data.wears)].filter(([, w]) => w.last !== today));
    return lineup(freshen([...new Set([...mine, ...all.slice(0, 3000)])], past, today), 12, bottom).map((o) => addAccessories(o, wardrobe, ctx));
  }, [key]);
  const i = Math.min(at, Math.max(0, list.length - 1)), o = list[i];
  // Asked once after a thumbs down, answered with one tap or ignored
  const [why, setWhy] = useState<Item[]>();
  useEffect(() => { setAt(0); }, [key]);
  const step = (d: number) => setAt((i + d + list.length) % list.length);

  const hasOwn = (x: Outfit) => x.pieces.some((p) => p.id === bottom), ownFirst = !!list[0] && hasOwn(list[0]);

  const swipe = useRef<number>(undefined);
  const inbox = data.items.filter((x) => x.status === 'review').length;
  const title = new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

  if (!wardrobe.length) {
    return (
      <Page title={title}>
        <Empty title={inbox ? `${inbox} ${inbox === 1 ? 'Teil wartet' : 'Teile warten'} auf dich` : 'Dein Schrank ist noch leer'}
          action={<a className="btn btn-primary" href={inbox ? '#/pruefen' : '#/aufnehmen'}>{inbox ? 'Jetzt prüfen' : 'Erste Teile aufnehmen'}</a>}>
          {inbox ? 'Bestätige kurz, was erkannt wurde. Danach schlägt dir Zwirn Outfits vor.' : `Fotografier ein paar Oberteile, zwei Hosen und ein Paar Schuhe.${data.settings.fashion === 'herren' ? '' : ' Oder ein Kleid und Schuhe.'} Mehr braucht es nicht für die ersten Vorschläge.`}
        </Empty>
      </Page>
    );
  }
  const missing = !o && missingFor(wardrobe, c.ctx);
  const lacks = o && coatFor(o.pieces.filter((p) => TYPES[p.type].slot !== 'coat'), wardrobe, c.ctx).lacks;
  const items = o ? o.pieces.map((p) => map.get(p.id)!).filter(Boolean) : [];
  const ids = items.map((x) => x.id);
  const coat = c.ctx.inside ? items.find((x) => TYPES[x.attrs.type].slot === 'coat') : undefined;
  const rating = o && data.ratings.find((r) => outfitKey(r.ids) === outfitKey(ids))?.value;
  const isWorn = worn && outfitKey(worn.itemIds) === outfitKey(ids);

  return (
    <Page title={title} wide actions={<a className="btn btn-quiet btn-icon only-mobile" href="#/einstellungen" aria-label="Einstellungen"><Settings /></a>}>
      <div className="stage">
        <div className="stage-mat" onPointerDown={(e) => { if (e.pointerType === 'touch') swipe.current = e.clientX; }}
          onPointerUp={(e) => { const dx = e.clientX - (swipe.current ?? e.clientX); swipe.current = undefined; if (Math.abs(dx) > 45 && list.length > 1) step(dx < 0 ? 1 : -1); }}>
          <Mat items={items} onPick={(x) => go(`teil/${x.id}`)}>
            {!o && <Empty title="Dafür fehlt dir noch etwas" action={<a className="btn btn-primary" href="#/luecken">Zeig mir, was fehlt</a>}>{missing ? `Für „${OCCASIONS[c.cond.occasion].label}“ hast du noch ${missing === 'Hose' ? 'keine passende Hose' : missing === 'Schuhe' ? 'keine passenden Schuhe' : 'kein passendes Oberteil'} im Schrank.` : 'Kein Outfit passt zu diesem Anlass und Wetter.'}</Empty>}
          </Mat>
          {list.length > 1 && (
            <div className="stage-nav">
              <Button kind="quiet" icon={<ChevronLeft />} aria-label="Voriger Vorschlag" onClick={() => step(-1)} />
              <span aria-live="polite">Vorschlag {i + 1} von {list.length}{ownFirst && (hasOwn(o) ? ', mit deiner Hose' : ', andere Hose')}</span>
              <Button kind="quiet" icon={<ChevronRight />} aria-label="Nächster Vorschlag" onClick={() => step(1)} />
            </div>
          )}
        </div>
        <div className="stage-side">
          <ConditionsBar c={{ ...c, setOccasion: (x) => { setAt(0); c.setOccasion(x); }, setManual: (m) => { setAt(0); c.setManual(m); } }} />
          <TrousersBar onChange={(id) => { setBottom(id); setAt(0); }} hint={bottom && bottom === wearing(data)?.id && !ownFirst ? 'Passt nicht zu Anlass oder Wetter' : undefined} />
          {o && <>
            <Score value={o.score} />
            <Reasons list={o.reasons} />
            {(coat || lacks) && <p className="hint">{coat && `Für draußen drüber: ${coat.attrs.name}. `}{lacks && (lacks === 'warm' ? 'Eine wärmere Jacke fehlt dir noch.' : lacks === 'schirm' ? 'Nimm einen Schirm mit, eine Regenjacke wäre hier zu sportlich.' : 'Eine wasserdichte Jacke fehlt dir noch.')}</p>}
            {why && <Why items={why} onDone={() => setWhy(undefined)} />}
            <div className="actions actions-stick actions-today">
              <Button kind="primary" icon={<Check />} aria-pressed={!!isWorn} onClick={() => { void wearToday(isWorn ? [] : ids); if (!isWorn) toast('Für heute eingetragen'); }}>{isWorn ? 'Heute getragen' : 'Das ziehe ich an'}</Button>
              <Button className="only-wide" icon={<Shuffle />} onClick={() => go(`kombinieren/${ids.join('+')}`)}>Abwandeln</Button>
              <div className="actions-icons">
                <Button kind="quiet" className="only-narrow" icon={<Shuffle />} aria-label="Abwandeln" onClick={() => go(`kombinieren/${ids.join('+')}`)} />
                <Button kind="quiet" icon={<ThumbsUp />} aria-label="Gefällt mir" aria-pressed={rating === 1} onClick={() => rate(ids, rating === 1 ? 0 : 1)} />
                <Button kind="quiet" icon={<ThumbsDown />} aria-label="Gefällt mir nicht" aria-pressed={rating === -1} onClick={() => { void rate(ids, rating === -1 ? 0 : -1); setWhy(rating === -1 ? undefined : items); if (rating !== -1 && list.length > 1) step(1); }} />
                <Button kind="quiet" icon={<Bookmark />} aria-label="Outfit speichern" onClick={() => saveOutfit(items)} />
              </div>
            </div>
          </>}
          {!data.settings.tuned && <a className="notice notice-row notice-go" href="#/vorlieben">Vorschläge auf dich einstellen<ChevronRight /></a>}
          {inbox > 0 && <a className="notice" href="#/pruefen">{inbox} {inbox === 1 ? 'neues Teil' : 'neue Teile'} prüfen<ChevronRight /></a>}
        </div>
      </div>
    </Page>
  );
}
