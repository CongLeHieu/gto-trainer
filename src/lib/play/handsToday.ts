// How many whole hands against a bot were finished today in this browser: the "Chơi trọn ván" line of the plan (components/TrainingPlan.tsx).
import { isInt, isObject } from '../num';
import { browserStore, readJson } from '../settingsStorage';

const KEY = 'gto.playToday';
/** Hands the plan asks for each day. */
export const HANDS_A_DAY = 5;

/** `day`: leaks.ts dayOf. */
export function handsToday(day: number): number {
  const x = readJson(KEY);
  return isObject(x) && x.day === day && isInt(x.n) && x.n > 0 ? x.n : 0;
}
export const countHand = (day: number): void => browserStore.setItem(KEY, JSON.stringify({ day, n: handsToday(day) + 1 }));
