// Small numeric guards shared by the pure lib modules.

/** A finite number (not NaN / ±Infinity, not a numeric string). */
export const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
/** A finite integer. */
export const isInt = (x: unknown): x is number => isNum(x) && Number.isInteger(x);
/** A plain object (not null, not an array): untrusted JSON before its fields are read. */
export const isObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
