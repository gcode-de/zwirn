// Occasion and weather for a day: from the forecast, by hand, or a seasonal guess.
import { useEffect, useMemo, useState } from 'react';
import { CloudRain, SlidersHorizontal, Thermometer } from 'lucide-react';
import { OCCASIONS, type Context, type OccasionId } from '../style/score.ts';
import type { Weather } from './api.ts';
import { api, isoDate, remember, taste, useData } from './state.ts';
import { Button, Chips, Stepper, Toggle } from './ui.tsx';

/** Mean low and high in Central Europe per month, only until a place or own values are set. */
const SEASON: [number, number][] = [[-1, 4], [-1, 6], [2, 11], [5, 15], [9, 20], [12, 23], [14, 25], [14, 25], [10, 20], [6, 14], [2, 8], [0, 5]];
interface Manual { date: string; tMin: number; tMax: number; rain: boolean }

export interface Conditions { occasion: OccasionId; tMin: number; tMax: number; rain: boolean; source: 'vorhersage' | 'eigene' | 'jahreszeit' }

export function useConditions() {
  const { settings, ratings } = useData();
  const today = isoDate();
  const [occasion, setOccasionState] = useState<OccasionId>(() => remember.get<OccasionId>('occasion') ?? 'alltag');
  const [manual, setManualState] = useState<Manual | undefined>(() => { const m = remember.get<Manual>('weather'); return m?.date === today ? m : undefined; });
  const [live, setLive] = useState<Weather>();
  const place = settings.place;
  useEffect(() => {
    if (!place) return setLive(undefined);
    let on = true;
    api.weather(place.lat, place.lon, today, 1).then((w) => on && setLive(w)).catch(() => { /* the season is good enough */ });
    return () => { on = false; };
  }, [place?.lat, place?.lon, today]);
  const [lo, hi] = SEASON[new Date().getMonth()];
  const cond: Conditions = manual ? { occasion, tMin: manual.tMin, tMax: manual.tMax, rain: manual.rain, source: 'eigene' }
    : live ? { occasion, tMin: live.tMin, tMax: live.tMax, rain: live.rain, source: 'vorhersage' } : { occasion, tMin: lo, tMax: hi, rain: false, source: 'jahreszeit' };
  const ctx: Context = useMemo(() => ({ occasion: cond.occasion, tMin: cond.tMin, tMax: cond.tMax, rain: cond.rain, styles: settings.styles, taste: taste(ratings) }),
    [cond.occasion, cond.tMin, cond.tMax, cond.rain, settings.styles, ratings]);
  return {
    cond, ctx, place,
    setOccasion: (o: OccasionId) => { remember.set('occasion', o); setOccasionState(o); },
    setManual: (m?: Omit<Manual, 'date'>) => { const v = m && { ...m, date: today }; remember.set('weather', v ?? null); setManualState(v); },
  };
}
export type UseConditions = ReturnType<typeof useConditions>;

export function ConditionsBar({ c }: { c: UseConditions }) {
  const [open, setOpen] = useState(false);
  const { cond, place } = c;
  const set = (p: Partial<Conditions>) => {
    const n = { tMin: cond.tMin, tMax: cond.tMax, rain: cond.rain, ...p };
    if (p.tMin !== undefined) n.tMax = Math.max(n.tMax, n.tMin);
    if (p.tMax !== undefined) n.tMin = Math.min(n.tMin, n.tMax);
    c.setManual(n);
  };
  const from = { vorhersage: place?.name.split(',')[0], eigene: 'von dir eingestellt', jahreszeit: 'typisch für die Jahreszeit' }[cond.source];
  return (
    <section className="conditions" aria-label="Anlass und Wetter">
      <button type="button" className="weather" aria-expanded={open} onClick={() => setOpen(!open)}>
        {cond.rain ? <CloudRain /> : <Thermometer />}
        <span><b>{cond.tMin} bis {cond.tMax}°</b>{cond.rain ? ', Regen' : ''}<small>{from}</small></span>
        <SlidersHorizontal />
      </button>
      {open && (
        <div className="weather-edit">
          <Stepper label="Morgens" unit="°" value={cond.tMin} min={-20} max={35} onChange={(tMin) => set({ tMin })} />
          <Stepper label="Mittags" unit="°" value={cond.tMax} min={-15} max={42} onChange={(tMax) => set({ tMax })} />
          <Toggle label="Regen" checked={cond.rain} onChange={(rain) => set({ rain })} />
          <div className="row">
            {cond.source === 'eigene' && <Button kind="quiet" onClick={() => c.setManual()}>Zurücksetzen</Button>}
            {!place && <a className="btn btn-quiet" href="#/einstellungen">Ort für die Vorhersage festlegen</a>}
          </div>
        </div>
      )}
      <Chips label="Anlass" value={cond.occasion} onChange={c.setOccasion} options={(Object.keys(OCCASIONS) as OccasionId[]).map((id) => ({ id, label: OCCASIONS[id].label }))} />
    </section>
  );
}
