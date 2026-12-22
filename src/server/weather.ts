// Weather from Open-Meteo. Free, no key, only coordinates are sent.
import { FetchError } from './fetch-safe.ts';

export interface Place { name: string; lat: number; lon: number }
export interface Forecast { tMin: number; tMax: number; rain: boolean; source: 'vorhersage' | 'vorjahre' }

const cache = new Map<string, { at: number; value: unknown }>();
async function json<T>(url: string, minutes: number): Promise<T> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < minutes * 60e3) return hit.value as T;
  let res: Response;
  try { res = await fetch(url, { signal: AbortSignal.timeout(8000) }); } catch { throw new FetchError('Der Wetterdienst ist nicht erreichbar.'); }
  if (!res.ok) throw new FetchError('Der Wetterdienst antwortet gerade nicht.');
  const value = await res.json();
  if (cache.size > 300) cache.clear();
  cache.set(url, { at: Date.now(), value });
  return value as T;
}

export async function findPlaces(q: string): Promise<Place[]> {
  const r = await json<{ results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] }>(
    `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: q, count: '6', language: 'de' })}`, 1440);
  return (r.results ?? []).map((p) => ({ name: [p.name, p.admin1, p.country].filter((v, i, a) => v && a.indexOf(v) === i).join(', '), lat: p.latitude, lon: p.longitude }));
}

interface Daily { daily?: { time: string[]; temperature_2m_max: (number | null)[]; temperature_2m_min: (number | null)[]; precipitation_sum: (number | null)[] } }
const DAY = 864e5;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Forecast for the next two weeks, otherwise the average of the same dates in the last three years. */
export async function forecast(lat: number, lon: number, from: string, days: number): Promise<Forecast> {
  const start = Date.parse(from), today = Date.parse(iso(Date.now()));
  const ahead = (start - today) / DAY + days;
  const q = (a: number) => new URLSearchParams({
    latitude: String(lat), longitude: String(lon), daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum', timezone: 'auto', start_date: iso(a), end_date: iso(a + (days - 1) * DAY),
  });
  const live = start >= today && ahead <= 15;
  const series = live
    ? [await json<Daily>(`https://api.open-meteo.com/v1/forecast?${q(start)}`, 60)]
    : await Promise.all([1, 2, 3].map((n) => {
      const d = new Date(start);
      while (d.getTime() + days * DAY > today - 7 * DAY) d.setUTCFullYear(d.getUTCFullYear() - 1);
      d.setUTCFullYear(d.getUTCFullYear() - n + 1);
      return json<Daily>(`https://archive-api.open-meteo.com/v1/archive?${q(d.getTime())}`, 1440);
    }));
  const all = (k: 'temperature_2m_max' | 'temperature_2m_min' | 'precipitation_sum') => series.flatMap((s) => s.daily?.[k] ?? []).filter((v): v is number => v !== null);
  const hi = all('temperature_2m_max'), lo = all('temperature_2m_min'), wet = all('precipitation_sum');
  if (!hi.length || !lo.length) throw new FetchError('Für diesen Zeitraum gibt es keine Wetterdaten.');
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  return { tMin: Math.round(mean(lo)), tMax: Math.round(mean(hi)), rain: wet.filter((v) => v >= 1).length / Math.max(1, wet.length) > (days === 1 ? 0.5 : 0.25), source: live ? 'vorhersage' : 'vorjahre' };
}
