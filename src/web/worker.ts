// Gap analysis and packing take a second or two on a phone, so they run beside the page.
import type { Piece } from '../style/catalog.ts';
import { coverage, findGaps, usefulness, type Coverage, type Gap } from '../style/gaps.ts';
import type { Context } from '../style/score.ts';
import { planTrip, type Packing, type Trip } from '../style/trip.ts';

export interface GapReport { coverage: Coverage[]; gaps: Gap[]; use: Map<string, number> }
export type Job = { kind: 'gaps'; wardrobe: Piece[]; base: Context } | { kind: 'trip'; wardrobe: Piece[]; trip: Trip };
export type Result<J extends Job> = J['kind'] extends 'gaps' ? GapReport : { plan: Packing; washed?: number };

export function compute(job: Job): GapReport | { plan: Packing; washed?: number } {
  if (job.kind === 'gaps') {
    const c = coverage(job.wardrobe, job.base);
    return { coverage: c, gaps: findGaps(job.wardrobe, job.base, 8, c), use: usefulness(job.wardrobe, job.base) };
  }
  const plan = planTrip(job.wardrobe, job.trip);
  // What would washing once save?
  const washed = !job.trip.laundry && job.trip.days >= 5 ? plan.pieces.length - planTrip(job.wardrobe, { ...job.trip, laundry: true }).pieces.length : undefined;
  return { plan, washed };
}

// The page imports `compute` as well, only the worker answers messages
if (typeof document === 'undefined') {
  addEventListener('message', (e: MessageEvent<{ id: number; job: Job }>) => postMessage({ id: e.data.id, result: compute(e.data.job) }));
}
