import type { WorkerRequest } from './worker';

type Distributive<T> = T extends unknown ? Omit<T, 'id'> : never;
type Req = Distributive<WorkerRequest>;

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
let nextId = 1;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void; onProgress?: (p: number) => void }>();

worker.onmessage = (e) => {
  const { id, result, error, progress } = e.data;
  const p = pending.get(id);
  if (!p) return;
  if (progress !== undefined) return p.onProgress?.(progress);
  pending.delete(id);
  if (error) p.reject(new Error(error));
  else p.resolve(result);
};

/** Run heavy poker math off the main thread. */
export function compute<T>(req: Req, onProgress?: (p: number) => void): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    worker.postMessage({ ...req, id });
  });
}
