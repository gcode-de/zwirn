// Gap analysis and packing would freeze the page, so they run beside it.
import type { Piece } from '../style/catalog.ts';
import { survey, tryIdeas, type Coverage, type Gap } from '../style/gaps.ts';
import type { Context } from '../style/score.ts';
import { planTrip, type Trip } from '../style/trip.ts';

export type Job =
  | { kind: 'survey'; wardrobe: Piece[]; base: Context }
  | { kind: 'ideas'; wardrobe: Piece[]; base: Context; now: Coverage[]; part: number; parts: number }
  | { kind: 'trip'; wardrobe: Piece[]; trip: Trip };

const jobs = {
  survey: (j: Extract<Job, { kind: 'survey' }>) => survey(j.wardrobe, j.base),
  ideas: (j: Extract<Job, { kind: 'ideas' }>) => tryIdeas(j.wardrobe, j.base, j.now, j.part, j.parts),
  trip: ({ wardrobe, trip }: Extract<Job, { kind: 'trip' }>) => {
    const plan = planTrip(wardrobe, trip);
    // What would washing once save?
    const washed = !trip.laundry && trip.days >= 5 ? plan.pieces.length - planTrip(wardrobe, { ...trip, laundry: true }).pieces.length : undefined;
    return { plan, washed };
  },
};
export type Result<K extends Job['kind']> = ReturnType<(typeof jobs)[K]>;
export interface GapReport extends Result<'survey'> { gaps?: Gap[] }

export const compute = (job: Job) => jobs[job.kind](job as never);

// The page imports `compute` as well, only the worker answers messages
if (typeof document === 'undefined') {
  addEventListener('message', (e: MessageEvent<{ id: number; job: Job }>) => postMessage({ id: e.data.id, result: compute(e.data.job) }));
}
