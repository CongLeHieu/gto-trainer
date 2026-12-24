// The RNG / speed mode toggles of a drill (T-B, B-45b): the user's own under Tự chọn, kept on this device (B-41); under a
// level they show the level's modes, locked. A change applies from the next hand shown.
import { moduleStore } from './moduleStore';
import { CustomModes, DrillLevel, DrillModes } from '../lib/drillLevel';
import { DEFAULT_TIMEBANK_S, TIMEBANK_CHOICES } from '../lib/drillTimebank';
import { isObject } from '../lib/num';
import { browserStore } from '../lib/settingsStorage';

/** The stored toggles (untrusted JSON): anything malformed falls back to off / the default timebank. */
export function parseModes(raw: string | null): CustomModes {
  let x: unknown;
  try { x = JSON.parse(raw ?? 'null'); } catch { /* defaults */ }
  const o = isObject(x) ? x : {};
  return { rng: o.rng === true, speed: o.speed === true, secs: TIMEBANK_CHOICES.find((s) => s === o.secs) ?? DEFAULT_TIMEBANK_S };
}

/** The toggles of one drill, stored under `key`. */
export function modeToggles(key: string) {
  const store = moduleStore<CustomModes>(parseModes(browserStore.getItem(key)));
  store.subscribe(() => browserStore.setItem(key, JSON.stringify(store.get())));
  return store;
}

/** `quiet`: the drill already says that the level locks them (no visible line; the tooltips stay). */
export function ModeToggles({ store, level, modes: m, note, quiet }: { store: ReturnType<typeof modeToggles>; level: DrillLevel | null; modes: DrillModes; note: string; quiet?: boolean }) {
  const custom = store.use();
  const locked = level !== null;
  // B-74b: why the controls are locked (the visible line below; one title per control for hover).
  const title = locked ? `Cấp ${level} tự đặt chế độ — chọn Tự chọn để đổi` : undefined;
  // A level's timebank may not be one of the choices.
  const secs = m.timebank ?? custom.secs;
  const choices: number[] = [...new Set([...TIMEBANK_CHOICES, secs])];
  return (
    <>
      <div className="row dr-modes">
        <label><input type="checkbox" title={title} checked={m.rng} disabled={locked} onChange={(e) => store.set({ rng: e.target.checked })} /> Chế độ RNG (tay hỗn hợp chơi theo tần suất)</label>
        <label><input type="checkbox" title={title} checked={m.timebank !== null} disabled={locked} onChange={(e) => store.set({ speed: e.target.checked })} /> Chế độ tốc độ</label>
        <label>Timebank{' '}
          <select aria-label="Timebank" title={title} value={secs} disabled={locked || !custom.speed} onChange={(e) => store.set({ secs: +e.target.value })}>
            {choices.map((x) => <option key={x} value={x}>{x} giây</option>)}
          </select>
        </label>
      </div>
      {title && !quiet && <p className="muted small dr-modes-lock">{title}</p>}
      <p className="muted small">{note} Đổi chế độ có hiệu lực từ tay kế tiếp.</p>
    </>
  );
}
