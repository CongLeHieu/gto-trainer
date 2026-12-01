import type { BenchResult } from './harness';
export declare const fmt: (v: number | null | undefined) => string;
export declare const median: (a: number[]) => number;
export declare function createRecorder(): { results: BenchResult[]; record: (r: BenchResult) => void };
