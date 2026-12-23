import { useEffect, useState } from 'react';
import type { Piece } from '../style/catalog.ts';
import { pickGaps } from '../style/gaps.ts';
import type { Context } from '../style/score.ts';
import type { Trip } from '../style/trip.ts';
import { compute, type GapReport, type Job, type Result } from './worker.ts';

/** One core stays free for the page itself. */
const SIZE = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
const pool: Worker[] = [];
let broken = false;
let next = 0;
const waiting = new Map<number, { job: Job; done: (r: never) => void }>();

const fallback = () => {
  broken = true;
  for (const { job, done } of waiting.values()) done(compute(job) as never);
  waiting.clear();
};
function worker(i: number) {
  if (!pool[i]) {
    pool[i] = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    pool[i].onmessage = (e) => { waiting.get(e.data.id)?.done(e.data.result as never); waiting.delete(e.data.id); };
    pool[i].onerror = fallback;
  }
  return pool[i];
}
const run = <K extends Job['kind']>(job: Extract<Job, { kind: K }>, on = 0) => new Promise<Result<K>>((ok) => {
  const id = next++;
  if (!broken) {
    waiting.set(id, { job, done: ok as (r: never) => void });
    try { return worker(on).postMessage({ id, job }); } catch { return fallback(); }
  }
  // Without workers the page computes itself, after it has painted
  setTimeout(() => ok(compute(job) as Result<K>), 30);
});

/** The last result stays visible while a new one is being worked out, and is still there when you come back. */
function useCached<R>(cache: { key?: string; result?: R }, key: string, work: (show: (r: R, final: boolean) => void) => Promise<void>): { result?: R; busy: boolean } {
  const [state, setState] = useState<{ key?: string; result?: R }>(() => (cache.key === key ? { ...cache } : {}));
  useEffect(() => {
    if (cache.key === key) return setState({ ...cache });
    let on = true;
    void work((result, final) => {
      if (!on) return;
      if (final) Object.assign(cache, { key, result });
      setState({ key: final ? key : undefined, result });
    });
    return () => { on = false; };
  }, [key]);
  return { result: state.result, busy: state.key !== key };
}

const gapCache: { key?: string; result?: GapReport } = {}, tripCache: { key?: string; result?: Result<'trip'> } = {};

export const useGaps = (wardrobe: Piece[], base: Context, key: string) => useCached(gapCache, key, async (show) => {
  const s = await run({ kind: 'survey', wardrobe, base });
  // What the wardrobe can do is known first, ideas follow
  show(s, false);
  const ideas = await Promise.all(Array.from({ length: SIZE }, (_, part) => run({ kind: 'ideas', wardrobe, base, now: s.coverage, part, parts: SIZE }, part)));
  show({ ...s, gaps: pickGaps(ideas.flat(), 8) }, true);
});

export const useTrip = (wardrobe: Piece[], trip: Trip, key: string) => useCached(tripCache, key, async (show) => show(await run({ kind: 'trip', wardrobe, trip }), true));
