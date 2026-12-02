// Small numeric guards shared by the pure lib modules.

/** A finite number (not NaN / ±Infinity, not a numeric string). */
export const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
/** A finite integer. */
export const isInt = (x: unknown): x is number => isNum(x) && Number.isInteger(x);
