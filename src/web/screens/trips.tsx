import { useState } from 'react';
import { ArrowLeft, Ban, CloudRain, Pin, PinOff, Plus, Trash2 } from 'lucide-react';
import type { SavedTrip, TripData } from '../../shared.ts';
import { SLOTS, TYPES } from '../../style/catalog.ts';
import { OCCASIONS, type OccasionId } from '../../style/score.ts';
import type { Weather } from '../api.ts';
import { useCompute } from '../compute.ts';
import { Mat, Picture } from '../mat.tsx';
import { PlaceField } from '../place.tsx';
import { activeItems, api, attempt, getData, go, goBack, isoDate, itemMap, pieces, taste, toast, update, useData } from '../state.ts';
import { Button, Chips, Dialog, Empty, Field, Page, Stepper, Toggle } from '../ui.tsx';

const TRIP_ACTIVITIES: OccasionId[] = ['alltag', 'strand', 'wandern', 'ausgehen', 'arbeit', 'feier', 'sport'];
const LABEL: Partial<Record<OccasionId, string>> = { alltag: 'Stadt und Sightseeing', ausgehen: 'Abends ausgehen' };
const dayLabel = (start: string | undefined, day: number) => (start ? new Date(Date.parse(start) + day * 864e5).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' }) : `Tag ${day + 1}`);

async function store(id: string, data: TripData) {
  const before = getData().trips;
  update((d) => ({ trips: d.trips.some((t) => t.id === id) ? d.trips.map((t) => (t.id === id ? { id, data } : t)) : [{ id, data }, ...d.trips] }));
  const r = await attempt(() => api.saveTrip(id, data));
  if (!r) update(() => ({ trips: before }));
  return r;
}

export function Trips() {
  const { trips } = useData();
  return (
    <Page title="Reisen" actions={trips.length > 0 && <a className="btn btn-primary" href="#/reise/neu"><Plus />Neue Reise</a>}>
      {!trips.length && <Empty title="Wohin geht es?" action={<a className="btn btn-primary" href="#/reise/neu">Reise planen</a>}>Sag, wie lange du weg bist, was du vorhast und wie das Wetter wird. Du bekommst die kleinste Packliste, die für jeden Tag ein gutes Outfit ergibt.</Empty>}
      <ul className="triplist">{trips.map((t) => (
        <li key={t.id}><a href={`#/reise/${t.id}`}><b>{t.data.name}</b><span>{t.data.days} {t.data.days === 1 ? 'Tag' : 'Tage'}, {t.data.tMin} bis {t.data.tMax}°{t.data.rain && ', Regen möglich'}{t.data.start && `, ab ${new Date(t.data.start).toLocaleDateString('de-DE')}`}</span></a></li>))}
      </ul>
    </Page>
  );
}

function TripForm({ initial, onSave, onCancel }: { initial?: TripData; onSave: (d: TripData) => void; onCancel: () => void }) {
  const [d, setD] = useState<TripData>(initial ?? { name: '', days: 4, tMin: 12, tMax: 21, rain: false, laundry: false, luggage: 'leicht', activities: { alltag: 4 }, packed: [] });
  const [from, setFrom] = useState<Weather['source']>();
  const [place, setPlace] = useState<{ lat: number; lon: number }>();
  const patch = (p: Partial<TripData>) => setD((o) => ({ ...o, ...p }));
  const weather = async (pl: { lat: number; lon: number } | undefined, start: string | undefined, days: number) => {
    if (!pl || !start) return;
    const w = await attempt(() => api.weather(pl.lat, pl.lon, start, days));
    if (w) { patch({ tMin: w.tMin, tMax: w.tMax, rain: w.rain }); setFrom(w.source); }
  };
  // Sightseeing takes the days that nothing else claims, until it is set by hand
  const [auto, setAuto] = useState(!initial);
  const fill = (a: TripData['activities'], n: number, on = auto) => {
    if (!on) return a;
    const rest = n - (['strand', 'wandern', 'arbeit', 'sport'] as const).reduce((s, k) => s + (a[k] ?? 0), 0);
    const { alltag: _, ...others } = a;
    return rest > 0 ? { ...others, alltag: rest } : others;
  };
  const days = (n: number) => {
    patch({ days: n, activities: fill(Object.fromEntries(Object.entries(d.activities).map(([k, v]) => [k, Math.min(v!, n)])), n) });
    void weather(place, d.start, n);
  };
  const planned = Object.values(d.activities).reduce((a, b) => a + (b ?? 0), 0);
  return (
    <form className="tripform" onSubmit={(e) => { e.preventDefault(); onSave({ ...d, name: d.name.trim() || 'Reise' }); }}>
      <PlaceField label="Ziel" value={d.name} hint="Mit Datum holen wir das Wetter dazu." onText={(name) => patch({ name })} onPick={(p) => { patch({ name: p.name.split(',')[0] }); setPlace(p); void weather(p, d.start, d.days); }} />
      <Field label="Abreise">{(id) => <input id={id} type="date" min={isoDate()} value={d.start ?? ''} onChange={(e) => { const start = e.target.value || undefined; patch({ start }); void weather(place, start, d.days); }} />}</Field>
      <Stepper label="Tage" value={d.days} min={1} max={30} onChange={days} />
      <fieldset>
        <legend>Wetter</legend>
        <Stepper label="Morgens" unit="°" value={d.tMin} min={-25} max={35} onChange={(tMin) => { patch({ tMin, tMax: Math.max(tMin, d.tMax) }); setFrom(undefined); }} />
        <Stepper label="Mittags" unit="°" value={d.tMax} min={-20} max={45} onChange={(tMax) => { patch({ tMax, tMin: Math.min(tMax, d.tMin) }); setFrom(undefined); }} />
        <Toggle label="Regen möglich" checked={d.rain} onChange={(rain) => patch({ rain })} />
        {from && <p className="hint">{from === 'vorhersage' ? 'Aus der Vorhersage' : 'Durchschnitt der letzten drei Jahre um diese Zeit'}</p>}
      </fieldset>
      <fieldset>
        <legend>Was hast du vor? An wie vielen Tagen?</legend>
        {TRIP_ACTIVITIES.map((id) => <Stepper key={id} label={LABEL[id] ?? OCCASIONS[id].label} value={d.activities[id] ?? 0} min={0} max={d.days} onChange={(n) => { const a = { ...d.activities }; if (n) a[id] = n; else delete a[id]; if (id === 'alltag') setAuto(false); patch({ activities: id === 'alltag' ? a : fill(a, d.days) }); }} />)}
      </fieldset>
      <fieldset>
        <legend>Gepäck</legend>
        <Chips multi label="Gepäck" value={d.luggage} onChange={(luggage) => patch({ luggage })} options={[{ id: 'leicht', label: 'So wenig wie möglich' }, { id: 'bequem', label: 'Etwas mehr Auswahl' }]} />
        <Toggle label="Unterwegs kann ich waschen" checked={d.laundry} onChange={(laundry) => patch({ laundry })} />
      </fieldset>
      <div className="actions actions-stick"><Button type="submit" kind="primary" disabled={!planned}>Packliste berechnen</Button><Button kind="quiet" onClick={onCancel}>Abbrechen</Button></div>
    </form>
  );
}

export function TripPage({ id }: { id: string }) {
  const { trips } = useData();
  const [edit, setEdit] = useState(false);
  const trip = trips.find((t) => t.id === id);
  if (id === 'neu' || (trip && edit)) {
    return (
      <Page title={trip ? 'Reise ändern' : 'Neue Reise'}>
        <TripForm initial={trip?.data} onCancel={() => (trip ? setEdit(false) : goBack('reisen'))}
          onSave={async (d) => { const key = trip?.id ?? `reise-${Date.now().toString(36)}`; if (await store(key, { ...d, packed: trip?.data.packed ?? [] })) { setEdit(false); go(`reise/${key}`); } }} />
      </Page>
    );
  }
  if (!trip) return <Page title="Reise"><Empty title="Diese Reise gibt es nicht mehr" action={<a className="btn btn-primary" href="#/reisen">Zu den Reisen</a>} /></Page>;
  return <PackingList trip={trip} onEdit={() => setEdit(true)} />;
}

function PackingList({ trip, onEdit }: { trip: SavedTrip; onEdit: () => void }) {
  const { items, settings, ratings } = useData();
  const [ask, setAsk] = useState(false);
  const { id, data: d } = trip;
  const map = itemMap(items), wardrobe = pieces(items);
  const { packed, name: _name, ...plan } = d;
  const { result, busy } = useCompute({ kind: 'trip' as const, wardrobe, trip: { ...plan, styles: settings.styles, taste: taste(ratings) } }, JSON.stringify([plan, activeItems(items).map((i) => [i.id, i.attrs.type, i.attrs.colors[0]?.hex, i.attrs.formality, i.attrs.warmth, i.attrs.rain]), settings.styles, ratings.length]));
  const save = (p: Partial<TripData>) => void store(id, { ...d, ...p });
  const tick = (key: string) => save({ packed: packed.includes(key) ? packed.filter((x) => x !== key) : [...packed, key] });
  const pinned = d.pinned ?? [], excluded = d.excluded ?? [];
  const p = result?.plan;
  const all = p ? [...p.pieces.map((x) => x.id), ...p.essentials.map((e) => e.name)] : [];
  const done = all.filter((x) => packed.includes(x)).length;
  const groups = p ? SLOTS.map((s) => ({ ...s, list: p.pieces.filter((x) => TYPES[x.type].slot === s.id) })).filter((g) => g.list.length) : [];

  return (
    <Page wide title={d.name} actions={<><Button kind="quiet" className="back" icon={<ArrowLeft />} aria-label="Zurück" onClick={() => go('reisen')} /><Button onClick={onEdit}>Ändern</Button><Button kind="quiet" icon={<Trash2 />} aria-label="Reise löschen" onClick={() => setAsk(true)} /></>}>
      <p className="lead">{d.days} {d.days === 1 ? 'Tag' : 'Tage'}, {d.tMin} bis {d.tMax}°{d.rain && <>, <CloudRain aria-hidden />Regen möglich</>}{p && <>. <b>{p.pieces.length} Teile ergeben {p.combos} gute Outfits.</b></>}</p>
      {!p ? <p className="hint" role="status">Der Koffer wird gepackt.</p> : <div aria-busy={busy}>
        {p.warnings.map((w) => <p key={w} className="problem">{w}</p>)}
        {!!result.washed && result.washed > 1 && <p className="notice notice-row">Einmal unterwegs waschen spart {result.washed} Teile.<Button kind="quiet" onClick={() => save({ laundry: true })}>So planen</Button></p>}
        <section className="rail">
          <h2>Deine Tage</h2>
          <div className="days">{p.events.map((e, n) => (
            <article key={n}>
              {e.outfit ? <a href={`#/kombinieren/${e.outfit.pieces.map((x) => x.id).join('+')}`} aria-label={`${dayLabel(d.start, e.day)}, ${OCCASIONS[e.occasion].label}`}><Mat items={e.outfit.pieces.map((x) => map.get(x.id)!).filter(Boolean)} /></a> : <Mat items={[]} label="Kein Outfit" />}
              <h3>{dayLabel(d.start, e.day)}<small>{LABEL[e.occasion] ?? OCCASIONS[e.occasion].label}</small></h3>
            </article>))}
          </div>
        </section>
        <section className="rail">
          <h2>Packliste<small>{done} von {all.length} eingepackt</small></h2>
          <div className="pack">
            {groups.map((g) => (
              <div key={g.id} className="pack-group">
                <h3>{g.label}</h3>
                <ul>{g.list.map((x) => {
                  const i = map.get(x.id)!, isPinned = pinned.includes(x.id);
                  return (
                    <li key={x.id}>
                      <label><input type="checkbox" checked={packed.includes(x.id)} onChange={() => tick(x.id)} /><span className="pack-pic"><Picture item={i} /></span><span>{i.attrs.name}{p.wear.includes(x.id) && <small>für die Anreise anziehen</small>}{isPinned && <small>kommt auf jeden Fall mit</small>}</span></label>
                      <Button kind="quiet" icon={isPinned ? <PinOff /> : <Pin />} aria-label={isPinned ? `${i.attrs.name} nicht mehr festhalten` : `${i.attrs.name} auf jeden Fall mitnehmen`} onClick={() => save({ pinned: isPinned ? pinned.filter((y) => y !== x.id) : [...pinned, x.id] })} />
                      <Button kind="quiet" icon={<Ban />} aria-label={`${i.attrs.name} zu Hause lassen`} onClick={() => save({ excluded: [...excluded, x.id], pinned: pinned.filter((y) => y !== x.id) })} />
                    </li>
                  );
                })}</ul>
              </div>
            ))}
            <div className="pack-group">
              <h3>Außerdem</h3>
              <ul>{p.essentials.map((e) => <li key={e.name}><label><input type="checkbox" checked={packed.includes(e.name)} onChange={() => tick(e.name)} /><span>{e.count ? `${e.count} × ` : ''}{e.name}</span></label></li>)}</ul>
            </div>
          </div>
          {excluded.length > 0 && <p className="hint">Bleibt zu Hause: {excluded.map((x) => map.get(x)?.attrs.name).filter(Boolean).join(', ')}. <button type="button" className="linklike" onClick={() => save({ excluded: [] })}>Wieder zulassen</button></p>}
        </section>
      </div>}
      {ask && <Dialog title="Reise löschen?" onClose={() => setAsk(false)}><p>Die Packliste für „{d.name}“ wird gelöscht.</p><div className="row row-end"><Button onClick={() => setAsk(false)}>Behalten</Button><Button kind="danger" onClick={async () => { if ((await attempt(() => api.removeTrip(id).then(() => true))) !== undefined) { go('reisen'); update((x) => ({ trips: x.trips.filter((t) => t.id !== id) })); toast('Reise gelöscht'); } }}>Löschen</Button></div></Dialog>}
    </Page>
  );
}
