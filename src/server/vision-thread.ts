// The models block their thread while they run, so they live in a worker.
// Ending the worker after a quiet while also gives all of its memory back.
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { MemoryError, Vision, type Guess } from './vision.ts';

type Method = 'cutout' | 'recognise';
interface Call { id: number; method: Method; input: Uint8Array; among?: string[] }
interface Answer { id: number; value?: unknown; error?: { message: string; memory: boolean } }
const IDLE = 3 * 60e3;

export class VisionThread implements Pick<Vision, Method> {
  private worker?: Worker;
  private open = new Map<number, { ok: (v: never) => void; fail: (e: Error) => void }>();
  private next = 0;
  private idle?: NodeJS.Timeout;
  private data: { dir: string; threads: number };

  constructor(dir: string, threads: number) { this.data = { dir, threads }; }

  async cutout(input: Buffer) {
    const r = await this.call<{ png: Uint8Array; ok: boolean }>('cutout', input);
    return { ok: r.ok, png: Buffer.from(r.png.buffer, r.png.byteOffset, r.png.byteLength) };
  }
  recognise = (input: Buffer, among?: string[]) => this.call<Guess>('recognise', input, among);

  private start() {
    const w = new Worker(new URL(import.meta.url), { workerData: this.data });
    const stop = (e: Error) => {
      if (this.worker === w) this.worker = undefined;
      for (const p of this.open.values()) p.fail(e);
      this.open.clear();
    };
    w.on('message', (a: Answer) => {
      const p = this.open.get(a.id);
      this.open.delete(a.id);
      if (a.error) p?.fail(a.error.memory ? new MemoryError(a.error.message) : new Error(a.error.message));
      else p?.ok(a.value as never);
    });
    w.on('error', stop);
    w.on('exit', (code) => stop(new Error(`vision worker ended with ${code}`)));
    return w;
  }

  private call<T>(method: Method, input: Buffer, among?: string[]): Promise<T> {
    clearTimeout(this.idle);
    const w = (this.worker ??= this.start());
    const id = this.next++;
    return new Promise<T>((ok, fail) => {
      this.open.set(id, { ok, fail });
      w.postMessage({ id, method, input, among } satisfies Call);
    }).finally(() => {
      clearTimeout(this.idle);
      this.idle = setTimeout(() => { if (!this.open.size) { this.worker = undefined; void w.terminate(); } }, IDLE);
      this.idle.unref();
    });
  }
}

if (!isMainThread && workerData?.dir) {
  const vision = new Vision(workerData.dir, workerData.threads);
  // One picture at a time: each run needs gigabytes of memory
  let queue = Promise.resolve();
  parentPort!.on('message', ({ id, method, input, among }: Call) => {
    queue = queue.then(async () => {
      const answer: Answer = { id };
      try {
        answer.value = await vision[method](Buffer.from(input), among);
      } catch (e) {
        answer.error = { message: (e as Error).message, memory: e instanceof MemoryError };
      }
      parentPort!.postMessage(answer);
    });
  });
}
