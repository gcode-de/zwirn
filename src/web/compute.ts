import { useEffect, useState } from 'react';
import { compute, type Job, type Result } from './worker.ts';

let worker: Worker | undefined;
let broken = false;
let next = 0;
const waiting = new Map<number, { job: Job; done: (r: never) => void }>();

function start() {
  const fallback = () => {
    broken = true;
    for (const { job, done } of waiting.values()) done(compute(job) as never);
    waiting.clear();
  };
  try {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { waiting.get(e.data.id)?.done(e.data.result as never); waiting.delete(e.data.id); };
    worker.onerror = fallback;
  } catch { fallback(); }
}
const run = <J extends Job>(job: J) => new Promise<Result<J>>((ok) => {
  if (!worker && !broken) start();
  // Without workers the page computes itself, after it has painted
  if (broken) return void setTimeout(() => ok(compute(job) as Result<J>), 30);
  const id = next++;
  waiting.set(id, { job, done: ok as (r: never) => void });
  worker!.postMessage({ id, job });
});

/** The last result stays visible while a new one is being worked out. */
export function useCompute<J extends Job>(job: J, key: string): { result?: Result<J>; busy: boolean } {
  const [state, setState] = useState<{ key: string; result: Result<J> }>();
  useEffect(() => {
    let on = true;
    void run(job).then((result) => on && setState({ key, result }));
    return () => { on = false; };
  }, [key]);
  return { result: state?.result, busy: state?.key !== key };
}
