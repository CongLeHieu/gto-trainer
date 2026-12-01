// Shared test helpers.
import { HAND_BY_LABEL, HAND_CLASSES } from '../src/lib/hands';
import { loadEquityMatrix } from '../src/lib/pushfold';
import matrixData from '../src/lib/equity-matrix.json';

/** Grid index of a hand class label ("AKs"). */
export const idx = (l: string) => HAND_BY_LABEL.get(l)!.index;
/** Sorted labels of every class with a non-zero frequency. */
export const labels = (r: number[]) => HAND_CLASSES.filter((h) => r[h.index] > 0).map((h) => h.label).sort();
/** The precomputed matrix the app ships. */
export const shippedMatrix = () => loadEquityMatrix(matrixData);
