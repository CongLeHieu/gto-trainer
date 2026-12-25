// "Bài drill của tôi" (T-9): the saved drills (account when signed in, else this device), the builder (a fixed spot, or
// random tables / "Bàn của tôi" with the drill's own config controls), links, and the drill of an opened link. Lazy chunk
// of DrillTab, with lib/customDrill.ts. A drill starts through DrillTab startCustom and runs on its own settings.
import { InputHTMLAttributes, useEffect, useMemo, useRef, useState } from 'react';
import './customDrills.css';
import { ConfigPanel, levelStore, startCustom } from './DrillTab';
import { newId } from '../lib/uuid';
import { planInfo } from './DrillTable';
import { moduleStore } from './moduleStore';
import { sharedDrill } from './sharedDrill';
import {
  CustomDrill, customDrillErrors, decodeLink, DrillContent, DrillKind, drillSummary, DRILLS_MAX, encodeLink, HANDS_MAX, kindOf, meanBounty, NAME_MAX, newSpot, newSpotConfig,
  NOTE_MAX, parseLocalDrills, readSaved, resizeSpot, restageSpot, shoverFor, stageMismatch, spotConfig, SpotForm, spotOf, spotSettings, stringifyDrills, toPayload, withoutSeats,
} from '../lib/customDrill';
import { deleteCustomDrill, listCustomDrills, saveCustomDrills } from '../lib/db';
import { DrillConfig, EARLY_PKO_NOTE, MIN_BB } from '../lib/drill';
import { MAX_STACK_BB, positionLabels } from '../lib/pushfoldMulti';
import { browserStore } from '../lib/settingsStorage';
import { defaultBountyUnits, hasBounty, plainDashes, Stage, STAGE_LABELS, STAGES, summarize, TournamentSettings } from '../lib/tournament';
import { fmtBb } from './display';

const LOCAL_KEY = 'gto.customDrills:anon';

/** The open form. `id` null: a new drill. `spot`: the fixed spot (kind 'spot'), written into settings / config on use. */
interface Edit { id: string | null; name: string; note: string; settings: TournamentSettings; config: DrillConfig; spot: SpotForm | null }

/**
 * The list of `key` (user id, '' signed out); `local`: drills on this device, which a signed-in user can move to the
 * account. The open form outlives a tab switch.
 */
const cd = moduleStore({
  key: null as string | null, list: [] as CustomDrill[], local: [] as CustomDrill[], loading: false, failed: false, busy: false, err: '', msg: '',
  edit: null as Edit | null, link: null as { id: string; url: string; note: string } | null, confirm: null as string | null,
});

/** Focus after an action whose button is gone (QA D-2): the list's heading, or the control `sel`. After the next render. */
const focusLater = (sel = '.cd > h3') => setTimeout(() => document.querySelector<HTMLElement>(sel)?.focus());

/** The device's list as stored now: another tab (a link opens in a new one) may have changed it. Parsed once per text. */
let parsed: { raw: string | null; list: CustomDrill[] } | null = null;
function readLocal(): CustomDrill[] {
  const raw = browserStore.getItem(LOCAL_KEY);
  if (parsed?.raw !== raw) parsed = { raw, list: parseLocalDrills(raw) };
  return parsed!.list;
}

/** Writes the device's list; false when the browser did not keep it (storage full or blocked). */
function writeLocal(list: CustomDrill[]): boolean {
  const text = stringifyDrills(list);
  browserStore.setItem(LOCAL_KEY, text);
  return browserStore.getItem(LOCAL_KEY) === text;
}

function load(uid: string | undefined, again = false) {
  const key = uid ?? '';
  const was = cd.get().key;
  if (was === key && !again) return;
  const local = readLocal();
  // Another account never sees the form an account had open; work started signed out is kept when signing in.
  if (was && was !== key) cd.set({ edit: null });
  cd.set({ key, local, list: uid ? [] : local, loading: !!uid, failed: false, err: '', msg: '', link: null, confirm: null });
  if (!uid) return;
  listCustomDrills(DRILLS_MAX).then(
    (rows) => { if (cd.get().key === key) cd.set({ loading: false, list: rows.flatMap((r) => readSaved(r.id, r.data, r.updated_at) ?? []) }); },
    (e: Error) => { if (cd.get().key === key) cd.set({ loading: false, failed: true, err: `Không tải được bài drill: ${e.message}` }); },
  );
}

const row = (d: CustomDrill) => ({ id: d.id, data: toPayload(d), updated_at: new Date(d.updatedAt).toISOString() });

/** Runs an account request for the current list: busy meanwhile, its error shown; `done` only if the list is still open. */
async function account(uid: string, what: string, req: () => Promise<void>, done: () => void): Promise<boolean> {
  cd.set({ busy: true, err: '', msg: '' });
  try {
    await req();
    if (cd.get().key !== uid) return false;
    done();
    return true;
  } catch (e) {
    if (cd.get().key === uid) cd.set({ err: `${what}: ${(e as Error).message}` });
    return false;
  } finally {
    cd.set({ busy: false });
  }
}

/** Saves a drill (new or edited), newest first; false when it was not saved (the reason is shown). */
async function save(d: CustomDrill, uid: string | undefined): Promise<boolean> {
  const others = (list: CustomDrill[]) => list.filter((x) => x.id !== d.id);
  const rest = others(uid ? cd.get().list : readLocal());
  if (rest.length >= DRILLS_MAX) {
    cd.set({ err: `Đã đủ ${DRILLS_MAX} bài drill: xoá bớt một bài để lưu bài mới.` });
    return false;
  }
  const link = null; // an open link would still carry the old version
  if (uid) return account(uid, 'Không lưu được bài drill', () => saveCustomDrills(uid, [row(d)]), () => {
    cd.set({ list: [d, ...others(cd.get().list)], link });
    if (cd.get().failed) load(uid, true); // the list never loaded: it would show this drill only
  });
  const next = [d, ...rest];
  if (!writeLocal(next)) {
    cd.set({ err: 'Trình duyệt không lưu được bài drill (bộ nhớ đầy hoặc bị chặn).' });
    return false;
  }
  cd.set({ list: next, local: next, link, err: '' });
  return true;
}

function remove(id: string, uid: string | undefined) {
  const without = (list: CustomDrill[]) => list.filter((x) => x.id !== id);
  const done = { confirm: null, link: null, err: '', msg: `Đã xoá bài “${cd.get().list.find((x) => x.id === id)?.name}”.` };
  if (uid) return void account(uid, 'Không xoá được bài drill', () => deleteCustomDrill(id), () => { cd.set({ ...done, list: without(cd.get().list) }); focusLater(); });
  const list = without(readLocal());
  if (!writeLocal(list)) return cd.set({ err: 'Trình duyệt không cho sửa bộ nhớ: chưa xoá được bài drill.', msg: '' });
  cd.set({ ...done, list, local: list });
  focusLater();
}

/** Moves the device's drills into the account (as many as fit); the device keeps the ones that did not. */
function moveLocal(uid: string) {
  const { list } = cd.get();
  const fresh = readLocal().filter((d) => !list.some((x) => x.id === d.id));
  const moved = fresh.slice(0, DRILLS_MAX - list.length);
  if (fresh.length && !moved.length) return cd.set({ err: `Tài khoản đã đủ ${DRILLS_MAX} bài drill: xoá bớt để chuyển.` });
  void account(uid, 'Không chuyển được bài drill', async () => { if (moved.length) await saveCustomDrills(uid, moved.map(row)); }, () => {
    const { list: now } = cd.get();
    const left = readLocal().filter((d) => ![...moved, ...now].some((x) => x.id === d.id));
    writeLocal(left);
    cd.set({ list: [...moved, ...now].sort((a, b) => b.updatedAt - a.updatedAt), local: left, msg: `Đã chuyển ${moved.length} bài vào tài khoản.` });
  });
}

async function share(d: CustomDrill) {
  const hash = encodeLink(d);
  if (!hash) return cd.set({ link: null, msg: '', err: `Bài “${d.name}” quá dài để chia sẻ bằng link (thường do bảng trả thưởng tự dán). Đổi sang kiểu trả thưởng có sẵn rồi thử lại.` });
  const url = location.origin + location.pathname + hash;
  cd.set({ link: { id: d.id, url, note: '' }, err: '', msg: '' });
  let note = 'Đã chép link.';
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    note = 'Trình duyệt không cho chép tự động: chọn link rồi chép.';
  }
  if (cd.get().link?.url === url) cd.set({ link: { id: d.id, url, note } });
}

const editOf = (d: CustomDrill): Edit => ({ ...d, spot: kindOf(d.config) === 'spot' ? spotOf(d.settings, d.config) : null });
/** The drill a form describes. */
const contentOf = (e: Edit): DrillContent => {
  const base = { name: e.name.trim(), note: e.note.trim() };
  const hands = plainDashes(e.config.hands?.trim() ?? '');
  const config: DrillConfig = { ...e.config, hands };
  if (!hands) delete config.hands;
  if (e.spot) return { ...base, settings: spotSettings(e.settings, e.spot), config: spotConfig(config, e.spot) };
  return { ...base, settings: config.source === 'random' ? withoutSeats(e.settings) : e.settings, config };
};

/** `draft` / `settings`: the drill config and the tournament settings a new drill starts from. */
export function CustomDrills({ uid, draft, settings }: { uid: string | undefined; draft: DrillConfig; settings: TournamentSettings }) {
  const st = cd.use();
  useEffect(() => load(uid), [uid]);
  const { hash } = sharedDrill.use();
  const { edit } = st;
  // The first render after an account change must not show the previous list.
  const list = st.key === (uid ?? '') ? st.list : [];
  const { state: { level } } = levelStore.use();
  const play = (d: CustomDrill) => { cd.set({ msg: '', err: '' }); startCustom(d); };
  const open = (e: Edit) => cd.set({ edit: e, link: null, confirm: null, err: '', msg: '' });
  return (
    <section className="cd" aria-label="Bài drill của tôi">
      {hash && <Shared key={hash} hash={hash} uid={uid} />}
      <h3 tabIndex={-1}>Bài drill của tôi</h3>
      <p className="muted small">
        Lưu một tình huống hoặc một cấu hình để luyện lại và gửi cho bạn bè bằng link. {uid ? 'Bài lưu trong tài khoản.' : 'Chưa đăng nhập: bài lưu trong trình duyệt này.'}
      </p>
      {!edit && (
        <div className="row">
          <button onClick={() => open({ id: null, name: '', note: '', settings, config: newSpotConfig(settings), spot: newSpot(settings) })}>Tạo tình huống push/fold</button>
          <button onClick={() => open({ id: null, name: '', note: '', settings, config: draft, spot: null })}>Lưu cấu hình hiện tại</button>
        </div>
      )}
      {uid && st.key === uid && !st.loading && st.local.length > 0 && (
        <p className="small">
          Trình duyệt này có {st.local.length} bài lưu khi chưa đăng nhập.{' '}
          <button className="link small" disabled={st.busy} onClick={() => moveLocal(uid)}>Chuyển vào tài khoản</button>
        </p>
      )}
      {st.err && <p className="error small" role="alert">{st.err}{' '}
        {!st.list.length && uid && !edit && <button className="link small" onClick={() => load(uid, true)}>Tải lại</button>}
      </p>}
      {st.msg && <p className="small ok" role="status">{st.msg}</p>}
      {edit && edit.id === null && !edit.spot && edit.config.source === 'random' && level !== null && (
        <p className="small warn">Bạn đang ở Cấp {level}. Bài này lưu cấu hình Tự chọn bên dưới, không phải cấu hình của cấp.</p>
      )}
      {edit ? <Builder key={edit.id ?? 'new'} edit={edit} uid={uid} current={settings} busy={st.busy || st.loading} /> : st.loading ? <p className="muted small" role="status">Đang tải bài drill…</p> : (
        <ul className="cd-list">
          {!list.length && !st.err && <li className="muted small">Chưa có bài nào.</li>}
          {list.map((d) => (
            <li key={d.id}>
              <b>{d.name}</b>
              <p className="muted small">{drillSummary(d)}</p>
              {d.note && <p className="small">{d.note}</p>}
              <div className="row">
                <button className="primary" aria-label={`Chơi bài ${d.name}`} onClick={() => play(d)}>Chơi</button>
                <button aria-label={`Sửa bài ${d.name}`} onClick={() => open(editOf(d))}>Sửa</button>
                <button aria-label={`Chia sẻ bài ${d.name}`} onClick={() => void share(d)}>Chia sẻ</button>
                {st.confirm === d.id ? (
                  <>
                    <button className="danger" disabled={st.busy} onClick={() => remove(d.id, uid)}>Xoá hẳn</button>
                    <button autoFocus onClick={() => { cd.set({ confirm: null }); focusLater(`[data-del="${d.id}"]`); }}>Giữ lại</button>
                  </>
                ) : <button className="link danger" data-del={d.id} aria-label={`Xoá bài ${d.name}`} onClick={() => cd.set({ confirm: d.id })}>Xoá</button>}
              </div>
              {st.link?.id === d.id && (
                <div className="row">
                  <input className="cd-wide grow" readOnly aria-label="Link chia sẻ" value={st.link.url} onFocus={(e) => e.target.select()} />
                  {st.link.note && <span className="small ok" role="status">{st.link.note}</span>}
                  <span className="muted small">Ai mở link cũng chơi được, không cần đăng nhập. Link chứa cả thiết lập giải của bài.</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The id of the opened link's drill, the same when played and when saved, so its answers belong to the saved drill. Kept here: playing closes the panel. */
let shared: { hash: string; id: string } | null = null;
const sharedId = (hash: string): string => (shared?.hash === hash ? shared : (shared = { hash, id: newId() })).id;

/** The drill of an opened link: play it at once or save it. */
function Shared({ hash, uid }: { hash: string; uid: string | undefined }) {
  const { read, id } = useMemo(() => ({ read: decodeLink(hash), id: sharedId(hash) }), [hash]);
  const { busy, loading, list } = cd.use();
  const card = useRef<HTMLDivElement>(null);
  // An opened link: its card in view and focused (QA D-4), the start button above it runs another drill.
  useEffect(() => { card.current?.scrollIntoView({ block: 'center' }); card.current?.focus({ preventScroll: true }); }, []);
  const close = () => {
    shared = null; // the same link opened again is a new drill
    sharedDrill.set({ hash: null });
    focusLater();
  };
  if (read.kind !== 'ok') {
    return (
      <div className="cd-shared" role="alert" ref={card} tabIndex={-1}>
        <p className="error small">{read.kind === 'future'
          ? 'Bài drill này được tạo bằng phiên bản mới hơn: tải lại trang rồi mở lại link.'
          : 'Link bài drill không đọc được: có thể link bị cắt mất phần cuối. Nhờ người gửi chép lại cả link.'}</p>
        <button onClick={close}>Đóng</button>
      </div>
    );
  }
  const d: CustomDrill = { id, ...read.drill, updatedAt: Date.now() };
  const text = JSON.stringify(toPayload(d));
  const have = list.some((x) => JSON.stringify(toPayload(x)) === text);
  return (
    <div className="cd-shared" ref={card} tabIndex={-1} role="group" aria-label="Bài drill được chia sẻ">
      <p className="muted small">Bài drill được chia sẻ</p>
      <p><b>{d.name}</b></p>
      <p className="muted small">{drillSummary(d)}</p>
      {d.note && <p className="small">{d.note}</p>}
      <div className="row">
        <button className="primary" onClick={() => startCustom(d)}>Chơi ngay</button>
        {have ? <span className="small">Bạn đã có bài này.</span> : <button disabled={busy || loading} onClick={() => void save(d, uid).then((ok) => { if (ok) { close(); cd.set({ msg: `Đã lưu bài “${d.name}”.` }); } })}>Lưu vào bài của tôi</button>}
        <button className="link" onClick={close}>Bỏ qua</button>
      </div>
    </div>
  );
}

const KIND_TITLE: Record<DrillKind, string> = { spot: 'tình huống', table: 'bài từ Bàn của tôi', random: 'bài bàn ngẫu nhiên' };

function Builder({ edit, uid, current, busy }: { edit: Edit; uid: string | undefined; current: TournamentSettings; busy: boolean }) {
  const set = (patch: Partial<Edit>) => cd.set({ edit: { ...edit, ...patch } });
  const setConfig = (patch: Partial<DrillConfig>) => set({ config: { ...edit.config, ...patch } });
  const { settings, config, spot } = edit;
  const drill = useMemo(() => contentOf(edit), [edit]);
  const errors = useMemo(() => customDrillErrors(drill), [drill]);
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => head.current?.focus(), []);
  const table = !spot && config.source === 'table';
  const nameRef = useRef<HTMLInputElement>(null);
  const blocked = busy || errors.length > 0;
  const submit = async (play: boolean) => {
    if (blocked) return;
    if (!drill.name) return nameRef.current?.focus();
    const d: CustomDrill = { id: edit.id ?? newId(), ...drill, updatedAt: Date.now() };
    if (!(await save(d, uid))) return;
    cd.set({ edit: null, msg: `Đã lưu bài “${d.name}”.` });
    if (play) startCustom(d); else focusLater();
  };
  const posLabels = positionLabels(config.tableSize);
  // Another table size: ticked positions it does not have are dropped (their boxes are gone).
  const onConfig = (p: Partial<DrillConfig>) => {
    const pos = p.tableSize && config.heroPos?.filter((l) => positionLabels(p.tableSize!).includes(l));
    setConfig({ ...p, ...(pos ? { heroPos: pos.length ? pos : undefined } : {}) });
  };
  const togglePos = (l: string, on: boolean) => {
    const pos = posLabels.filter((x) => (x === l ? on : config.heroPos?.includes(x)));
    setConfig({ heroPos: pos.length ? pos : undefined });
  };
  return (
    <form className="cd-form" noValidate onSubmit={(e) => { e.preventDefault(); void submit(false); }}>
      <h3 ref={head} tabIndex={-1}>{edit.id ? 'Sửa' : 'Tạo'} {KIND_TITLE[spot ? 'spot' : table ? 'table' : 'random']}</h3>
      <div className="row">
        <label className="cd-wide">Tên bài{' '}
          <input ref={nameRef} aria-required value={edit.name} maxLength={NAME_MAX} placeholder="VD: BB gặp BTN shove ở bubble" onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="cd-wide">Ghi chú{' '}
          <input value={edit.note} maxLength={NOTE_MAX} placeholder="Không bắt buộc" onChange={(e) => set({ note: e.target.value })} />
        </label>
      </div>
      <p className="muted small">
        Giải: {summarize(settings)}{' '}
        {(edit.id !== null || settings !== current) && (
          <button type="button" className="link small" onClick={() => set(spot ? { settings: current, spot: restageSpot(current, spot, spot.stage), config: { ...config, pko: hasBounty(current.eventType) } } : { settings: current })}>
            Dùng thiết lập giải hiện tại
          </button>
        )}
      </p>
      {spot ? <SpotFields spot={spot} set={(s) => set({ spot: s })} config={config} setConfig={setConfig} settings={settings} /> : (
        <>
          <ConfigPanel
            draft={config} errors={errors} settings={settings} level={null} onChange={onConfig}
            summary={table ? planInfo(settings, config).summary : null}
          />
          {!table && (
            <fieldset className="cd-pos">
              <legend>Vị trí của bạn (bỏ trống = mọi vị trí)</legend>
              <div className="row">
                {posLabels.map((l) => (
                  <label key={l}><input type="checkbox" checked={!!config.heroPos?.includes(l)} onChange={(e) => togglePos(l, e.target.checked)} /> {l}</label>
                ))}
              </div>
            </fieldset>
          )}
        </>
      )}
      <div className="row">
        <label className="cd-wide">Chỉ chia các tay{' '}
          <input value={config.hands ?? ''} maxLength={HANDS_MAX} placeholder="22+, A2s+, KQo" aria-describedby="cd-hands" onChange={(e) => setConfig({ hands: e.target.value })} />
        </label>
        {spot && (
          <label className="cd-wide">Tay khó (sát ngưỡng EV): <b>{Math.round(config.hardShare * 100)}%</b>{' '}
            <input type="range" min={0} max={1} step={0.1} value={config.hardShare} onChange={(e) => setConfig({ hardShare: +e.target.value })} />
          </label>
        )}
      </div>
      <p id="cd-hands" className="muted small">Danh sách tay: để trống = mọi tay; tần suất (AKo:0.5) được bỏ qua.</p>
      <div role="alert">{errors.map((e) => <p key={e} className="error small">{e}</p>)}</div>
      {!errors.length && <p className="small">{drillSummary(drill)}</p>}
      <div className="row">
        <button type="button" className="primary" disabled={blocked} onClick={() => void submit(true)}>Lưu và chơi</button>
        <button type="submit" disabled={blocked}>Lưu</button>
        <button type="button" className="link" onClick={() => { cd.set({ edit: null, err: '' }); focusLater(); }}>Huỷ</button>
        {!drill.name && !errors.length && <span className="muted small">Nhập tên bài để lưu.</span>}
      </div>
    </form>
  );
}

/**
 * A number input that keeps what is typed (QA D-5): cleared, it shows empty (its value is 0, which the checks reject), not
 * "0" in front of the next digits.
 */
function Num({ value, onValue, ...rest }: { value: number; onValue: (x: number) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = useState(String(value));
  return <input type="number" inputMode="decimal" {...rest} value={+text === value ? text : String(value)} onChange={(e) => { setText(e.target.value); onValue(+e.target.value); }} />;
}

/** The table, the decision and the tournament stage of a fixed spot. */
function SpotFields({ spot, set, config, setConfig, settings }: {
  spot: SpotForm; set: (s: SpotForm) => void; config: DrillConfig; setConfig: (p: Partial<DrillConfig>) => void; settings: TournamentSettings;
}) {
  const n = spot.stacks.length;
  const labels = positionLabels(n);
  const put = (xs: readonly number[], i: number, v: number) => xs.map((x, k) => (k === i ? v : x));
  const pko = hasBounty(settings.eventType) && config.pko;
  const setHero = (hero: number) => set({ ...spot, hero, villain: shoverFor(spot.stacks, hero, spot.villain) });
  const whole = spot.playersLeft === n;
  const odd = stageMismatch(settings, spot);
  return (
    <>
      <fieldset>
        <legend>Bàn</legend>
        <div className="row">
          <label>Số người{' '}
            <select value={n} onChange={(e) => set(resizeSpot(settings, spot, +e.target.value))}>
              {[2, 3, 4, 5, 6, 7, 8, 9].map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          {hasBounty(settings.eventType) && (
            <label><input type="checkbox" checked={config.pko} onChange={(e) => setConfig({ pko: e.target.checked })} /> PKO (bounty)</label>
          )}
          {pko && (
            <label>
              <input type="checkbox" checked={!!spot.bounties} onChange={(e) => {
                set({ ...spot, bounties: e.target.checked ? Array<number>(n).fill(meanBounty(settings, spot)) : undefined });
              }} /> Nhập bounty từng ghế
            </label>
          )}
        </div>
        <p className="muted small">Chọn ghế của bạn và nhập stack từng ghế.</p>
        <div className="cd-seats">
          {labels.map((l, i) => (
            <div key={l} className={`cd-seat${i === spot.hero ? ' cd-hero' : i === spot.villain ? ' cd-shove' : ''}`}>
              <label><input type="radio" name="cd-hero" checked={i === spot.hero} aria-label={`Bạn ngồi ${l}`} onChange={() => setHero(i)} /> <b>{l}</b>{i === spot.hero ? ' (bạn)' : i === spot.villain && ' shove'}</label>
              <label>
                <Num min={MIN_BB} max={MAX_STACK_BB} step={0.5} aria-label={`Stack ${l} (bb)`} value={spot.stacks[i]} onValue={(x) => set({ ...spot, stacks: put(spot.stacks, i, x) })} /> bb
              </label>
              {pko && spot.bounties && (
                <label>
                  <Num min={0.25} step={0.25} aria-label={`Bounty ${l}`} value={spot.bounties[i]} onValue={(x) => set({ ...spot, bounties: put(spot.bounties!, i, x) })} /> ×
                </label>
              )}
            </div>
          ))}
        </div>
        <p className="muted small">{pko && !spot.bounties && `Bounty mỗi ghế: trung bình của giai đoạn, ≈ ${fmtBb(defaultBountyUnits(spotSettings(settings, spot)))}×.`}</p>
      </fieldset>
      <fieldset>
        <legend>Quyết định</legend>
        <label>Trước bạn{' '}
          <select value={spot.villain ?? 'fold'} onChange={(e) => set({ ...spot, villain: e.target.value === 'fold' ? null : +e.target.value })}>
            <option value="fold" disabled={spot.hero === n - 1}>{spot.hero === n - 2 ? 'Mọi người fold tới bạn (shove hay không)' : 'Mọi người fold tới bạn (shove hay fold)'}</option>
            {labels.slice(0, spot.hero).map((l, i) => <option key={l} value={i}>{l} shove {fmtBb(spot.stacks[i])}bb (call hay fold)</option>)}
          </select>
        </label>
        <p className="muted small">Lời giải là Nash push/fold, tối đa một người call mỗi pot (xấp xỉ).{pko && spot.stage === 'early' && ` ${EARLY_PKO_NOTE}`}</p>
      </fieldset>
      <fieldset>
        <legend>Giai đoạn giải</legend>
        <div className="row">
          <label>Giai đoạn{' '}
            <select value={spot.stage} onChange={(e) => set(restageSpot(settings, spot, e.target.value as Stage))}>
              {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
            </select>
          </label>
          <label>Còn lại{' '}
            <Num className="num-input" min={n} max={settings.fieldSize} value={spot.playersLeft} onValue={(x) => set({ ...spot, playersLeft: x })} /> người
          </label>
          <label title={whole ? 'Chỉ còn bàn này: tính từ stack các ghế' : undefined}>Stack trung bình{' '}
            <Num className="num-input" min={1} disabled={whole} value={whole ? +(spot.stacks.reduce((a, b) => a + b, 0) / n).toFixed(1) : spot.avgStackBb} onValue={(x) => set({ ...spot, avgStackBb: x })} /> bb
          </label>
          <label>Mô hình EV{' '}
            <select value={config.model} onChange={(e) => setConfig({ model: e.target.value as DrillConfig['model'] })}>
              <option value="auto">Tự động (early chipEV, sau đó ICM)</option>
              <option value="chipEV">chipEV</option>
              <option value="icm">ICM</option>
            </select>
          </label>
        </div>
        {odd && <p className="warn small">{odd}.</p>}
      </fieldset>
    </>
  );
}
