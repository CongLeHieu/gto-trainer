// Exercise "Gặp shove và call" (lib/overcallDrill.ts): one decision per hand, on the table and with the grades of the tournament run
// (TourneyRun.tsx HandView). The next hand is prepared while he reads the result.
import { useEffect, useRef } from 'react';
import { isNative, TEXT_ENTRY } from './keys';
import { moduleStore } from './moduleStore';
import { answerHand, HandView, Shown } from './TourneyRun';
import { useOpenSettings, useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import { compute } from '../lib/compute';
import { isGood } from '../lib/drill';
import type { OvercallEv } from '../lib/overcall';
import { dealOvercall, overcallErrors, overcallHand, overcallStarts, overcallTable } from '../lib/overcallDrill';
import { isObject } from '../lib/num';
import { browserStore, readJson } from '../lib/settingsStorage';
import { EVENT_LABELS, hasBounty, tableLabel, TournamentSettings } from '../lib/tournament';
import {
  canOvercall, defaultRunConfig, HeroAct, onPost, overcallInHeroBb, overcallRanges, reportFor, RUN_STARTS, RunConfig, RunStart, RunState,
} from '../lib/tourneyRun';
import type { RunSolution } from '../lib/worker';
import { workerErrorMessage } from '../lib/workerError';

interface Hand { cur: Shown; run: RunState }
interface Tally { n: number; good: number; lost: number }
const TALLY_KEY = 'gto.overcallDrill', NO_TALLY: Tally = { n: 0, good: 0, lost: 0 };
/** Tables tried for one hand before he is told that this stage has none. */
const TABLES = 12;
/** Hands tried at a table for the answer wanted. */
const HANDS = 6;
const NO_HAND = 'Chưa chia được ván phù hợp ở giai đoạn này. Hãy thử lại hoặc chọn giai đoạn khác.';

function loadTally(): Tally {
  const x = readJson(TALLY_KEY);
  return isObject(x) && [x.n, x.good, x.lost].every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0) ? { n: x.n as number, good: x.good as number, lost: x.lost as number } : NO_TALLY;
}

const store = moduleStore({ start: 'nearBubble' as RunStart, hand: null as Hand | null, busy: false, err: '', today: NO_TALLY, all: loadTally() });
const configOf = (s: TournamentSettings, start: RunStart): RunConfig => ({ ...defaultRunConfig(s), start });

/** The stage picked, or the first one these settings have. */
const startOf = (s: TournamentSettings, picked: RunStart): RunStart => { const xs = overcallStarts(s); return xs.includes(picked) ? picked : xs[0]; };

async function makeHand(settings: TournamentSettings, start: RunStart, signal: AbortSignal): Promise<Hand> {
  const config = configOf(settings, start);
  for (let i = 0; i < TABLES; i++) {
    const table = overcallTable(settings, config, Math.random), n = table.plan.stacks.length;
    if (n < 3) continue;
    const sol = await compute<RunSolution>({ kind: 'run', game: table.plan.game, hero: n - 1 }, { signal });
    const dealt = dealOvercall(table, sol, Math.random);
    if (!dealt) continue;
    const { from, turn } = dealt, hero = dealt.plan.heroPos;
    const mine = hero === n - 1 ? sol : await compute<RunSolution>({ kind: 'run', game: table.plan.game, hero }, { signal }), report = reportFor(mine.reports, turn.stop);
    if (!report || !canOvercall(dealt.plan, turn, report)) continue;
    // about half of the answers are a call, as far as the table has such hands: else "always fold" would be a good strategy here
    // the folds come first from hands that would call one all-in: that is what the exercise teaches
    const wantCall = Math.random() < 0.5;
    let best: Hand | null = null;
    for (let k = 0; k < HANDS; k++) {
      const plan = overcallHand(dealt.plan, report, wantCall || k < HANDS - 2, Math.random);
      const ev = plan && await compute<OvercallEv | null>({ kind: 'overcall', plan, strat: { push: mine.push, call: mine.call, forced: mine.forced }, turn }, { signal });
      if (!plan || !ev) break;
      best = { run: from, cur: { plan, sol: mine, turn, from, free: null, over: overcallInHeroBb(plan, ev, report), skipped: [], act: null, score: null, res: null } };
      if (ev.diff > 0 === wantCall) break;
    }
    if (best) return best;
  }
  throw new Error(NO_HAND);
}

/** The hand being prepared. Another stage or other settings drop it. */
let ahead: { key: string; ctl: AbortController; p: Promise<Hand> } | null = null;
function prepare(settings: TournamentSettings): Promise<Hand> {
  const start = startOf(settings, store.get().start), key = JSON.stringify([start, settings]);
  if (ahead?.key === key) return ahead.p;
  ahead?.ctl.abort();
  const ctl = new AbortController(), p = makeHand(settings, start, ctl.signal);
  p.catch(() => {});
  ahead = { key, ctl, p };
  return p;
}
function drop() { ahead?.ctl.abort(); ahead = null; gen++; }

let gen = 0;
async function deal(settings: TournamentSettings) {
  const g = ++gen;
  store.set({ busy: true, err: '' });
  try {
    const hand = await prepare(settings);
    if (g !== gen) return;
    ahead = null;
    store.set({ hand, busy: false });
  } catch (e) {
    if (g !== gen) return;
    ahead = null;
    const { message } = e as Error;
    store.set({ busy: false, err: message === NO_HAND ? NO_HAND : workerErrorMessage(message, 'Thử lại') });
  }
}

function answer(act: HeroAct, settings: TournamentSettings) {
  const { hand, busy, today, all } = store.get();
  if (!hand || hand.cur.res || busy || (act === 'over' && !hand.cur.turn!.canOver)) return;
  const done = answerHand(hand.cur, act);
  if (!done) return;
  const { score } = done.cur, add = (t: Tally): Tally => (score ? { n: t.n + 1, good: t.good + +isGood(score.grade), lost: t.lost + score.lossBb } : t);
  const next = add(all);
  browserStore.setItem(TALLY_KEY, JSON.stringify(next));
  // one hand, not a tournament: it goes on also when he is out
  store.set({ hand: { cur: done.cur, run: { ...done.next, finish: null } }, today: add(today), all: next });
  void prepare(settings);
}

const tallyText = ({ n, good, lost }: Tally) => `${good}/${n} câu đúng, trung bình mất ${(lost / n).toFixed(2)}bb mỗi câu`;

export function OvercallDrill() {
  const settings = useTournamentSettings(), openSettings = useOpenSettings(), blocked = useSettingsDialogOpen();
  const { start: picked, hand, busy, err, today, all } = store.use();
  const starts = overcallStarts(settings), start = startOf(settings, picked);
  const errors = overcallErrors(settings, configOf(settings, start));
  useEffect(() => () => { drop(); store.set({ busy: false }); }, []);
  const now = useRef({ settings, blocked });
  now.current = { settings, blocked };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null, { hand: h, busy: b } = store.get();
      if (now.current.blocked || e.ctrlKey || e.metaKey || e.altKey || e.repeat || !h || b || t?.closest?.(TEXT_ENTRY)) return;
      if (h.cur.res) {
        if ((e.key === ' ' || e.key === 'Enter') && !isNative(t)) { e.preventDefault(); void deal(now.current.settings); }
        return;
      }
      const act = ({ F: 'fold', C: 'play', A: 'over' } as const)[e.key.toUpperCase()];
      if (act) answer(act, now.current.settings);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const ranges = hand && overcallRanges(hand.cur.sol, hand.cur.turn!, onPost(hand.cur.plan)), labels = hand?.cur.plan.labels;
  return (
    <div className="two-col drill">
      <div className="panel">
        <h2>Gặp shove và call</h2>
        <p className="muted small">Trước bạn đã có người all-in và có người call. Pot to hơn nhưng bạn phải thắng nhiều người hơn: nhiều tay đủ để call một người all-in thì ở đây lại phải fold.</p>
        <div className="tr-run-config">
          <label>Giai đoạn{' '}
            <select value={start} disabled={busy && !!hand} onChange={(e) => { drop(); store.set({ start: e.target.value as RunStart, hand: null, busy: false, err: '' }); }}>
              {RUN_STARTS.filter(([x]) => starts.includes(x)).map(([x, label]) => <option key={x} value={x}>{label}</option>)}
            </select>
          </label>
          <span className="muted small">
            {EVENT_LABELS[settings.eventType]}, {tableLabel(settings.tableSize)}, stack trung bình 10bb.{' '}
            <button className="link" onClick={() => openSettings()}>Đổi thiết lập giải</button>
          </span>
        </div>
        {errors.length > 0 && <p className="warn small" role="alert">{errors[0]}</p>}
        {!hand && !busy && <div className="row"><button className="primary" disabled={errors.length > 0} onClick={() => void deal(settings)}>Bắt đầu luyện</button></div>}
        {hand && (
          <HandView
            s={hand.cur} run={hand.run} busy={busy} act={(a) => answer(a, settings)} go={() => void deal(settings)} nextLabel="Câu tiếp"
            extra={ranges && labels && (
              <p className="small muted">
                {labels[hand.cur.turn!.stop.opener]} all-in với khoảng {Math.round(ranges.shove)}% số tay{ranges.caller !== null && ranges.call !== null && `, ${labels[ranges.caller]} call với khoảng ${Math.round(ranges.call)}%`}.
              </p>
            )}
          />
        )}
        {busy && <p className="muted small" role="status">Đang chia một ván có shove và call…</p>}
        {err && <p className="warn" role="alert">{err} <button className="link" onClick={() => void deal(settings)}>Thử lại</button></p>}
      </div>
      <div>
        <div className="panel">
          <h3>Kết quả</h3>
          <p>{today.n ? `Lần này: ${tallyText(today)}.` : 'Chưa có câu nào được chấm.'}</p>
          {all.n > today.n && <p className="muted small">Từ trước tới nay trên máy này: {tallyText(all)}.</p>}
          <p className="muted small">
            Tay bài được chọn để khoảng một nửa số câu nên call, không theo tần suất ở bàn thật. Kết quả chỉ lưu trên máy này và chưa tính vào Kế hoạch luyện.
            {settings.eventType === 'satellite' && ' Satellite chỉ có giai đoạn giữa giải: gần lúc có vé, gần như không ai call.'}
          </p>
        </div>
      </div>
    </div>
  );
}
