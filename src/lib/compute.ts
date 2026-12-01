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

/** Fail every pending request instead of leaving the UI waiting forever (load error, crash, OOM…). */
function failAll(message: string) {
  for (const p of pending.values()) p.reject(new Error(message));
  pending.clear();
}
worker.onerror = (e) => {
  e.preventDefault();
  failAll(`Worker lỗi: ${e.message || 'không tải/chạy được Web Worker'}`);
};
worker.onmessageerror = () => failAll('Worker lỗi: không đọc được dữ liệu trả về');

/** Run heavy poker math off the main thread. */
export function compute<T>(req: Req, onProgress?: (p: number) => void): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress });
    worker.postMessage({ ...req, id });
  });
}
