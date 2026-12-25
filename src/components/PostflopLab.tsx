import { Dispatch, memo, ReactElement, RefObject, SetStateAction, useEffect, useMemo, useRef, useState } from 'react';
import { parseCards, assertNoCardConflict, makeCard, RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../lib/cards';
import { HAND_CLASSES, parseRange } from '../lib/hands';
import { fmtBb, fmtSecs } from '../lib/format';
import {
  actionFrequencies, classesToCombos, cardsAlong, classMix, PostflopAction, PostflopConfig, reachAlong, Street, streetOf, STREETS, StreetSizes, streetStart, withStreet,
} from '../lib/postflop/postflop';
import { actionLabel, endNote, fmtExploitability, potLabel } from '../lib/postflop/labels';
import type { SolveResponse } from '../lib/postflop/postflopWorker';
import { loadStreetInWorker, solvePostflopInWorker } from '../lib/postflop/postflopClient';
import { largestRemainder } from '../lib/num';
import { Card } from './Card';
import { HandCell, HandGrid } from './HandGrid';
import './postflopLab.css';

const PLAYER = ['OOP', 'IP'] as const;

/** Whole percentages of a strategy row that add up to 100 (no "Check 100% · Bet 1%"). */
const pcts = (freqs: number[]) => largestRemainder(freqs.map((f) => f * 100), 100).map((p) => `${p}%`);

const fmtTime = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : fmtSecs(ms));

// BB's flop check-call range on K85r (QA P4-1 P-2: flatted Kx such as KQo / KJo, 8x, 5x, pairs, draws) and BTN's 50 %
// c-bet range (value, draws and some air that gives up), both illustrative
const OOP_RANGE = 'KQs, KJs, KTs, K9s, KQo, KJo, K7s-K3s, A8s, Q8s, J8s, T8s, 98s, 87s, 86s, A5s, 65s, TT, 99, 77, 66, 55, 22, 76s, 64s, 43s, A4s';
const IP_RANGE = 'AA, KK, QQ, JJ, AKs, AKo, KQs, KJs, KTs, K9s, KQo, 88, 55, A8s, 76s, 64s, 43s, 97s, QJs, QTs, JTs, J9s, T9s, A4s-A2s, AQo';

// BB's flat and BTN's opening range at about 35 bb, before the flop; illustrative too
const BB_FLAT = '22-99, A2s-ATs, K2s-KJs, Q4s+, J6s+, T6s+, 95s+, 85s+, 74s+, 64s+, 53s+, 43s, A2o-ATo, K2o-KQo, Q8o+, J8o+, T8o+, 98o, 87o, 76o';
const BTN_OPEN = '22+, A2s+, K4s+, Q6s+, J7s+, T7s+, 97s+, 86s+, 76s, 65s, 54s, A2o+, K7o+, Q9o+, J9o+, T9o';

/** Sizes of the streets after the first one: empty = the same as the first street. */
const SAME_LATER = { laterOopBets: '', laterIpBets: '', laterMaxRaises: '' };

/**
 * Sample spots (QA P4-0 P-9, P4-1 P-2 / P-4): one MTT line, BB (OOP) against BTN (IP) in a single-raised pot, on the
 * flop, on the turn after a c-bet and a call (ranges picked by hand, not taken from the flop solve) and, after the turn checks through, on the river (the river keeps the turn
 * ranges for simplicity). The flop tree is kept small so that it solves in about a minute or less on a desktop: one
 * c-bet size and one raise to about 3x on the flop, one size without raises later.
 */
export const PRESETS = {
  flop: {
    board: 'Ks 8h 5d', pot: '5.9', stack: '32.8', oop: BB_FLAT, ip: BTN_OPEN,
    oopBets: '50', ipBets: '50', raises: '50', maxRaises: '1', addAllin: false, donk: false,
    laterOopBets: '66', laterIpBets: '66', laterMaxRaises: '0',
  },
  turn: {
    board: 'Ks 8h 5d 7c', pot: '12', stack: '30', oop: OOP_RANGE, ip: IP_RANGE,
    oopBets: '33', ipBets: '50, 100', raises: '100', maxRaises: '1', addAllin: true, donk: true, ...SAME_LATER,
  },
  river: {
    board: 'Ks 8h 5d 7c 2s', pot: '12', stack: '30', oop: OOP_RANGE, ip: IP_RANGE,
    oopBets: '33, 75', ipBets: '33, 75, 150', raises: '100', maxRaises: '2', addAllin: true, donk: true, ...SAME_LATER,
  },
};
const DEFAULTS = PRESETS.turn;

/**
 * Solve target and limits per first street (QA P4-0 R-5: a long solve stops at the deadline and still shows its result).
 * A turn tree holds 48 rivers and a flop tree over 2,000: their targets are looser and their deadlines longer.
 * `iterations`: what a spot typically needs to reach the target, for the time estimate.
 */
const LIMITS: Record<Street, { target: number; maxMs: number; iterations: number }> = {
  flop: { target: 0.5, maxMs: 180_000, iterations: 60 },
  turn: { target: 0.3, maxMs: 60_000, iterations: 150 },
  river: { target: 0.1, maxMs: 20_000, iterations: 300 },
};
const MAX_ITERATIONS = 2000;
/** Rough solving time on a desktop per strategy entry and iteration; phones are 2-3x slower (QA P4-1 perf F-2). */
const NS_PER_ENTRY_IT = 15;
/** The page warns while it solves when the estimate is above this. */
const SLOW_SECONDS = 5;

/** "33, 75" -> [0.33, 0.75] (percent of pot). */
function parseSizes(s: string): number[] {
  const v = s.split(/[,;\s]+/).filter(Boolean).map(Number);
  if (v.some((x) => !(x > 0 && x <= 1000))) throw new Error(`Size cược không hợp lệ: "${s}" (nhập % pot, ví dụ 33, 75)`);
  if (v.length > 4) throw new Error('Tối đa 4 size cược mỗi người');
  return v.map((x) => x / 100);
}

/** Cards of a board being typed; 0 while it does not parse. */
function countCards(s: string): number {
  try {
    return parseCards(s).length;
  } catch {
    return 0;
  }
}

function raiseCount(s: string): number {
  const n = Number(s);
  if (!s.trim() || !Number.isInteger(n) || n < 0 || n > 4) throw new Error('Số lần raise: 0–4');
  return n;
}

function positive(s: string, name: string, min = 0): number {
  const x = s.trim() ? Number(s) : NaN;
  if (!(x > min) || !Number.isFinite(x) || x > 10000) throw new Error(`${name} không hợp lệ`);
  return x;
}

/** Bet / raise sizes get stronger fills as they grow; check and call share the passive colour. */
function actionColors(actions: PostflopAction[]): string[] {
  const aggressive = actions.filter((a) => a.kind === 'bet' || a.kind === 'raise').length;
  let k = 0;
  return actions.map((a) => {
    // fold is hatched: its plain fill is as dark as an empty cell (QA P4-0 D-1)
    if (a.kind === 'fold') return 'repeating-linear-gradient(135deg, var(--act-fold) 0 3px, color-mix(in srgb, var(--act-fold) 45%, #fff) 3px 6px)';
    if (a.kind === 'check' || a.kind === 'call') return 'var(--act-call)';
    if (a.kind === 'allin') return 'var(--act-allin)';
    const shade = aggressive > 1 ? 55 + Math.round((45 * k++) / (aggressive - 1)) : 100;
    return `color-mix(in srgb, var(--act-raise) ${shade}%, #3a2600)`;
  });
}

/** The shown solution; `stale`: the worker no longer holds it (a later solve was stopped), so unopened rivers cannot load. */
type Shown = SolveResponse & { stale?: true };

export function PostflopLab() {
  const [form, setForm] = useState(DEFAULTS);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  /** Size (strategy entries, sent before solving starts) and first street of the solve running. */
  const [size, setSize] = useState<{ entries: number; street: Street } | null>(null);
  const [sol, setSol] = useState<Shown | null>(null);
  const [path, setPath] = useState<number[]>([0]);
  const abort = useRef<AbortController | null>(null);
  /** Seconds since the running solve started. */
  const [elapsed, setElapsed] = useState(0);
  /** Announced next to the button when a solve ends: the result opens below the fold (QA P4-2 D-1). */
  const [done, setDone] = useState('');
  const solving = busy !== null;
  useEffect(() => {
    if (!solving) return;
    const t0 = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [solving]);

  const set = (k: Exclude<keyof typeof DEFAULTS, 'addAllin' | 'donk'>) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  async function solve() {
    setError('');
    let config: PostflopConfig;
    try {
      const board = parseCards(form.board);
      if (!streetOf(board)) throw new Error('Board cần 3 lá (giải từ flop), 4 lá (từ turn) hoặc 5 lá (chỉ river)');
      assertNoCardConflict([['Board', board]]);
      const raise = parseSizes(form.raises);
      const first: StreetSizes = { betSizes: [parseSizes(form.oopBets), parseSizes(form.ipBets)], raiseSizes: [raise, raise], maxRaises: raiseCount(form.maxRaises) };
      const street = streetOf(board);
      // an empty later field keeps the first street's value
      const later: StreetSizes = street === 'river' ? first : {
        betSizes: [form.laterOopBets.trim() ? parseSizes(form.laterOopBets) : first.betSizes[0], form.laterIpBets.trim() ? parseSizes(form.laterIpBets) : first.betSizes[1]],
        raiseSizes: first.raiseSizes,
        maxRaises: form.laterMaxRaises.trim() ? raiseCount(form.laterMaxRaises) : first.maxRaises,
      };
      config = {
        pot: positive(form.pot, 'Pot'),
        stack: positive(form.stack, 'Stack', -1e-9),
        board,
        ...later,
        streets: { [street]: first },
        allinThreshold: 0.1,
        addAllin: form.addAllin,
        donk: form.donk,
        ranges: [classesToCombos(parseRange(form.oop)), classesToCombos(parseRange(form.ip))],
      };
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setBusy(0);
    setSize(null);
    setDone('');
    let dropped = false;
    try {
      const street = streetOf(config.board);
      const { target, maxMs } = LIMITS[street];
      const res = await solvePostflopInWorker(
        { config, maxIterations: MAX_ITERATIONS, targetExploitability: target, maxMs },
        { signal: ac.signal, onProgress: (done, _, n) => { setBusy(done); if (n !== undefined) { dropped = true; setSize({ entries: n, street }); } } },
      );
      setSol(res);
      setPath([0]);
      setDone(`Đã giải xong: ${res.iterations} vòng, ${fmtTime(res.ms)}.`);
    } catch (e) {
      // stopping terminates the worker, and the shown solution's strategies with it (QA P4-1 R-3 / T-3); a solve that
      // fails after its tree is built (first progress message) has replaced it too (QA P4-2 R-2)
      if (ac.signal.aborted || dropped) setSol((cur) => (cur && !cur.stale ? { ...cur, stale: true } : cur));
      if (!ac.signal.aborted) setError((e as Error).message);
    } finally {
      if (abort.current === ac) {
        abort.current = null;
        setBusy(null);
      }
    }
  }

  const cardsTyped = countCards(form.board);
  const estimate = size ? Math.round((size.entries * NS_PER_ENTRY_IT * LIMITS[size.street].iterations) / 1e9) : 0;

  return (
    <div className="pfl-lab">
      <div className="pfl-head">
        <h1>Postflop solver <span className="pfl-badge">bản thử</span></h1>
        <p className="muted small">
          Giải một spot heads-up từ flop (board 3 lá, cả mọi lá turn và river có thể ra), từ turn (4 lá) hoặc chỉ river (5 lá) bằng CFR
          (Rust → WebAssembly, chạy ngay trong trình duyệt). Range nhập tay, tính theo chip (chưa ICM), chỉ có các size cược bạn chọn
          (cộng all-in nếu bật): đây là mô hình rút gọn, không phải lời giải GTO đầy đủ. ICM và nối với preflop sẽ làm ở các bước sau.
        </p>
        <p className="muted small">
          Spot mẫu (tính theo chip, khoảng 35 bb đầu tay): BTN mở 2.2 bb, BB call (ante 1 bb); flop K♠8♥5♦ BB check, BTN c-bet 3 bb
          (50% pot), BB call. Mẫu flop: đầu flop, pot 5.9 bb, còn 32.8 bb; turn và river chỉ có một size 66%, không có raise; giải mất khoảng
          nửa phút trên máy tính và 280 MB bộ nhớ, điện thoại chậm hơn nhiều. Mẫu turn: turn 7♣, pot 12 bb, còn 30 bb. Mẫu river: turn
          check–check rồi river 2♠ (pot 12 bb, còn 30 bb); range giữ nguyên như ở turn cho gọn, thực tế đã hẹp lại sau turn. Range chọn tay
          cho từng mẫu, chỉ để minh hoạ (range ở mẫu turn không lấy từ lời giải flop): hãy thay bằng range của bạn.
        </p>
        <div className="row">
          <button onClick={() => setForm(PRESETS.flop)}>Mẫu flop</button>
          <button onClick={() => setForm(PRESETS.turn)}>Mẫu turn</button>
          <button onClick={() => setForm(PRESETS.river)}>Mẫu river</button>
        </div>
      </div>

      <section className="panel">
        <div className="field-row">
          <label className="field">Board (3 lá = flop, 4 = turn, 5 = river)<input value={form.board} onChange={set('board')} spellCheck={false} /></label>
          <label className="field">Pot đầu street (bb)<input className="num-input" inputMode="decimal" value={form.pot} onChange={set('pot')} /></label>
          <label className="field">Stack hiệu dụng (bb)<input className="num-input" inputMode="decimal" value={form.stack} onChange={set('stack')} /></label>
        </div>
        <label className="field">Range OOP (hành động trước mỗi street)<textarea rows={3} value={form.oop} onChange={set('oop')} spellCheck={false} /></label>
        <label className="field">Range IP<textarea rows={3} value={form.ip} onChange={set('ip')} spellCheck={false} /></label>
        <div className="field-row">
          <label className="field">Size bet OOP (% pot)<input value={form.oopBets} onChange={set('oopBets')} /></label>
          <label className="field">Size bet IP (% pot)<input value={form.ipBets} onChange={set('ipBets')} /></label>
          <label className="field">Size raise mọi street (% pot sau khi call)<input value={form.raises} onChange={set('raises')} /></label>
          <label className="field">Số lần raise tối đa<input className="num-input" inputMode="numeric" value={form.maxRaises} onChange={set('maxRaises')} /></label>
        </div>
        {cardsTyped < 5 && (
          <div className="field-row">
            <label className="field">{cardsTyped === 4 ? 'River' : 'Turn, river'}: bet OOP<input value={form.laterOopBets} onChange={set('laterOopBets')} placeholder="như trên" /></label>
            <label className="field">{cardsTyped === 4 ? 'River' : 'Turn, river'}: bet IP<input value={form.laterIpBets} onChange={set('laterIpBets')} placeholder="như trên" /></label>
            <label className="field">{cardsTyped === 4 ? 'River' : 'Turn, river'}: raise tối đa<input inputMode="numeric" value={form.laterMaxRaises} onChange={set('laterMaxRaises')} placeholder="như trên" /></label>
          </div>
        )}
        <label className="pfl-check small">
          <input type="checkbox" checked={form.addAllin} onChange={(e) => setForm({ ...form, addAllin: e.target.checked })} /> Thêm all-in vào mọi lượt bet / raise
        </label>
        <label className="pfl-check small">
          <input type="checkbox" checked={form.donk} onChange={(e) => setForm({ ...form, donk: e.target.checked })} /> Cho OOP donk bet
        </label>
        <p className="muted small pfl-hint">
          Donk: OOP bet trước vào người bet / raise cuối ở street trước (ở street đầu tiên, coi đó là IP). Tắt thì OOP chỉ được check ở các
          chỗ này. Nên bật trên board thấp, liên kết như 7-6-5.
        </p>
        <div className="row">
          {/* one button that stays mounted and enabled, so keyboard focus survives a long solve (QA P4-2 D-2) */}
          {/* the second click of a double click, or a held Enter, must not stop the solve the first one started */}
          <button className={solving ? undefined : 'primary'} onKeyDown={(e) => { if (e.repeat) e.preventDefault(); }}
            onClick={(e) => { if (!solving) void solve(); else if (e.detail < 2) abort.current?.abort(); }}>{solving ? 'Dừng' : 'Giải'}</button>
          {solving && <span className="muted">Đang giải… {busy} vòng · {elapsed} s{estimate > SLOW_SECONDS ? ` / khoảng ${estimate} s` : ''}</span>}
          <span className="muted" role="status">{solving ? <span className="sr-only">Đang giải</span> : done && <>{done} <a href="#pfl-result">Xem kết quả</a></>}</span>
          {error && <span className="error" role="alert">{error}</span>}
        </div>
        {busy !== null && size && estimate > SLOW_SECONDS && (
          <p className="warn small">
            Cây lớn (~{(size.entries / 1e6).toFixed(1)} triệu mục chiến lược, khoảng {Math.round((size.entries * (size.street === 'flop' ? 4 : 8)) / 1e6)} MB bộ nhớ): có thể mất khoảng {estimate} giây
            trở lên (lâu hơn trên điện thoại) và dừng ở {LIMITS[size.street].maxMs / 1000} giây dù chưa hội tụ. Bớt size cược, số lần raise hoặc thu hẹp range để giải nhanh hơn.
          </p>
        )}
      </section>

      {/* keyed by solve: a new solution starts with no selection, loading state or error of the old one (QA P4-1 R-4) */}
      {sol && <Result key={sol.token} sol={sol} path={path} setPath={setPath} setSol={setSol} solving={busy !== null} />}
    </div>
  );
}

/** Memoised: the form re-renders on every keystroke and progress tick while an old solution is shown. */
const Result = memo(function Result({ sol, path, setPath, setSol, solving }: {
  sol: Shown; path: number[]; setPath: Dispatch<SetStateAction<number[]>>; setSol: Dispatch<SetStateAction<Shown | null>>;
  /** A new solve runs: the worker is busy and drops this solution once the new tree exists. */
  solving: boolean;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState<number | null>(null);
  const [error, setError] = useState('');
  /** Children opened from the card pickers, marked there so cards can be compared (QA P4-1 D-2). */
  const [seen, setSeen] = useState<ReadonlySet<number>>(new Set());
  /** The card tapped when it opened an equivalent one: explained under the board (QA P4-2 D-4). */
  const [swapped, setSwapped] = useState<{ tapped: number; child: number } | null>(null);
  const alive = useRef(true);
  // set on every mount: StrictMode (dev) runs mount -> cleanup -> mount, which would otherwise leave it false
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const nodeId = path[path.length - 1];
  const node = sol.nodes[nodeId];
  const reach = useMemo(() => reachAlong(sol, path), [sol, path]);
  const pot = sol.pot;
  const street = streetOf(sol.board);
  const { target, maxMs } = LIMITS[street];
  const dealt = cardsAlong(sol, path);
  /** Street of the card dealt by the k-th chance node of a path. */
  const dealtStreet = (k: number) => STREETS[sol.board.length - 2 + k];
  const chances = path.flatMap((id, k) => (sol.nodes[id].type === 'chance' ? [k] : []));
  /** Card dealt to reach `child`, a node on the path below a chance node. */
  const dealtFor = (child: number) => dealt[chances.indexOf(path.indexOf(child) - 1)];
  const crumbs = path.slice(0, -1).map((id, k) => {
    const n = sol.nodes[id];
    if (n.type === 'chance') return `${capital(dealtStreet(chances.indexOf(k)))} ${cardLabel(n.cards[n.children.indexOf(path[k + 1])])}`;
    if (n.type !== 'decision') return '';
    const a = n.actions.find((x) => x.child === path[k + 1])!;
    return `${PLAYER[n.player]} ${actionLabel(a, n.x, n.player, pot, streetStart(sol, path.slice(0, k + 1)))}`;
  });

  // keyboard and screen-reader users land on the new node, not at the top of the page (QA P4-1 D-3)
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) heading.current?.focus();
    moved.current = true;
  }, [nodeId]);

  /** Opens a turn or river card: its street is loaded from the worker the first time. */
  async function enterCard(child: number, tapped: number) {
    if (loading !== null) return; // one load at a time; the other cards stay usable-looking (QA P4-1 D-4)
    setError('');
    const from = nodeId;
    if (!sol.nodes[child]) {
      if (solving || sol.stale) return;
      setLoading(child);
      const token = sol.token;
      try {
        const st = await loadStreetInWorker(token, child);
        if (!alive.current) return;
        // applied only to the solution it was loaded for (QA P4-1 R-1: a newer solve may have replaced it meanwhile)
        setSol((cur) => (cur && cur.token === token ? withStreet(cur, st) : cur));
      } catch (e) {
        if (alive.current) setError((e as Error).message);
        return;
      } finally {
        if (alive.current) setLoading(null);
      }
    }
    setSwapped({ tapped, child });
    setSeen((s) => new Set(s).add(child));
    setPath((p) => (p[p.length - 1] === from ? [...p, child] : p));
  }

  return (
    <section className="panel" id="pfl-result">
      <p>EV ở đầu {street}: OOP <b>{fmtBb(sol.ev[0])} bb</b>, IP <b>{fmtBb(sol.ev[1])} bb</b> (tổng = pot {fmtBb(pot)} bb)</p>
      <p className="muted small">
        {sol.iterations} vòng · {fmtTime(sol.ms)} · độ lệch khỏi cân bằng (exploitability) {fmtExploitability(sol.exploitability)}% pot
      </p>
      {street === 'flop' && (
        <p className="muted small">Giải từ flop dừng ở {target}% pot: tỉ lệ từng tay còn có thể lệch vài chục điểm %, EV đáng tin hơn.</p>
      )}
      {sol.exploitability > target && (
        <p className="warn small" role="status">
          Chưa hội tụ tới {target}% pot (dừng ở giới hạn {MAX_ITERATIONS} vòng / {maxMs / 1000} giây): chiến lược còn sai lệch, nên bớt size cược hoặc số lần raise.
        </p>
      )}
      {sol.stale && street !== 'river' && (
        <p className="warn small" role="status">
          Lần giải sau đã bị dừng nên solver không còn giữ lời giải này: vẫn xem được {street} và các lá đã mở, các lá khác cần bấm Giải lại.
        </p>
      )}
      <div className="row pfl-board" aria-label="Board">
        {sol.board.map((c) => <Card key={c} c={c} />)}
        {dealt.map((c, k) => <span key={c} className="pfl-river-card" title={`Lá ${dealtStreet(k)}`}><Card c={c} /></span>)}
        {dealt.map((c, k) => (
          <button key={c} className="link small" onClick={() => setPath(path.slice(0, chances[k] + 1))}>Đổi lá {dealtStreet(k)}</button>
        ))}
      </div>
      {swapped && path.includes(swapped.child) && !dealt.includes(swapped.tapped) && (
        <p className="muted small">
          Bạn chọn {cardLabel(swapped.tapped)}: chỉ khác chất và có cùng chiến lược với {cardLabel(dealtFor(swapped.child))}, nên đang xem {cardLabel(dealtFor(swapped.child))}.
        </p>
      )}
      <nav className="pfl-path small" aria-label="Đường đi trong cây">
        {path.length > 1 ? <button className="link" onClick={() => setPath([0])}>Gốc</button> : <span aria-current="step">Gốc</span>}
        {crumbs.map((c, k) => (
          <span key={k}> › {k + 2 < path.length
            ? <button className="link" onClick={() => setPath(path.slice(0, k + 2))}>{c}</button>
            : <span aria-current="step">{c}</span>}
          </span>
        ))}
      </nav>
      {error && <p className="error small" role="alert">{error}</p>}
      {node.type === 'chance' && (
        <CardPicker sol={sol} nodeId={nodeId} street={dealtStreet(chances.length - 1)} loading={loading} blocked={solving || !!sol.stale} seen={seen} onPick={enterCard} heading={heading} />
      )}
      {node.type === 'decision' && (
        <DecisionView sol={sol} path={path} reach={reach[node.player]} selected={selected} setSelected={setSelected}
          street={STREETS[sol.board.length + dealt.length - 3]} onChild={(child) => setPath([...path, child])} heading={heading} />
      )}
    </section>
  );
});

const cardLabel = (c: number) => `${RANKS[rankOf(c)]}${SUIT_SYMBOLS[suitOf(c)]}`;

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * Turn or river cards as a fixed rank x suit matrix, A down to 2, with blank slots for the board cards so the layout never
 * shifts (QA P4-1 D-1). Unloaded cards cannot open while a new solve runs or after the solution was dropped. Cards that
 * only differ by a suit symmetry share one solved subtree: they open the card it was solved for.
 */
function CardPicker({ sol, nodeId, street, loading, blocked, seen, onPick, heading }: {
  sol: SolveResponse; nodeId: number; street: Street; loading: number | null; blocked: boolean; seen: ReadonlySet<number>;
  onPick: (child: number, tapped: number) => void; heading: RefObject<HTMLHeadingElement | null>;
}) {
  const n = sol.nodes[nodeId];
  if (n.type !== 'chance') return null;
  const slots: ReactElement[] = [];
  for (let r = 12; r >= 0; r--) {
    for (let suit = 0; suit < 4; suit++) {
      const c = makeCard(r, suit), k = n.cards.indexOf(c);
      if (k < 0) {
        slots.push(<span key={c} className="pfl-river pfl-river-dead" aria-hidden="true" />);
        continue;
      }
      const child = n.children[k], owner = n.cards[n.children.indexOf(child)];
      const same = owner === c ? '' : ` (giống ${cardLabel(owner)})`;
      const busy = loading === child;
      slots.push(
        <button key={c} type="button" className={'pfl-river' + (seen.has(child) ? ' pfl-seen' : '') + (same ? ' pfl-same' : '')} onClick={() => onPick(child, c)}
          disabled={blocked && !sol.nodes[child]} title={same ? `Cùng chiến lược với ${cardLabel(owner)}, chỉ khác chất` : undefined} aria-busy={busy || undefined}
          aria-label={`${capital(street)} ${cardLabel(c)}${same}${seen.has(child) ? ' (đã xem)' : ''}`}>
          <Card c={c} />
        </button>,
      );
    }
  }
  const loadingCard = loading === null ? -1 : n.cards[n.children.indexOf(loading)];
  return (
    <>
      <h3 ref={heading} tabIndex={-1}>
        Chọn lá {street} · {potLabel(sol.pot, sol.stack, n.x)}
        {loadingCard >= 0 && <span className="muted small" role="status"> · đang tải {cardLabel(loadingCard)}…</span>}
      </h3>
      <p className="muted small">
        Mỗi lá mở ra chiến lược {street} riêng; bấm «Đổi lá {street}» để quay lại so sánh.
        {new Set(n.children).size < n.children.length && ' Lá viền đứt chỉ khác chất với một lá khác và có cùng chiến lược: bấm vào sẽ mở lá đó.'}
      </p>
      <div className="pfl-rivers" role="group" aria-label={`Lá ${street}`}>{slots}</div>
    </>
  );
}

function DecisionView({ sol, path, street, reach, selected, setSelected, onChild, heading }: {
  sol: SolveResponse; path: number[]; street: Street; reach: Float64Array; selected: number | null;
  setSelected: (h: number | null) => void; onChild: (child: number) => void; heading: RefObject<HTMLHeadingElement | null>;
}) {
  const nodeId = path[path.length - 1];
  const node = sol.nodes[nodeId];
  const base = useMemo(() => streetStart(sol, path), [sol, path]);
  // not recomputed when only the selected cell changes
  const [freqs, mix] = useMemo(() => [pcts(actionFrequencies(sol, nodeId, reach)), classMix(sol, nodeId, reach)], [sol, nodeId, reach]);
  const pot = sol.pot;
  const cells = useMemo((): HandCell[] => {
    if (node.type !== 'decision') return [];
    const colors = actionColors(node.actions);
    return HAND_CLASSES.map((h) => {
      const m = mix[h.index];
      if (!(m.weight > 0)) return { className: 'pfl-out', aria: `${h.label}: không có ở nút này`, content: <span>{h.label}</span> };
      return {
        aria: `${h.label}: ${pcts(m.freqs).map((p, i) => `${actionLabel(node.actions[i], node.x, node.player, pot, base)} ${p}`).join(', ')}`,
        content: <>
          <span className="pfl-mix" aria-hidden="true">
            {m.freqs.map((f, i) => (f > 0.005 ? <span key={i} style={{ flexGrow: f, background: colors[i] }} /> : null))}
          </span>
          <span className="on-fill-label">{h.label}</span>
        </>,
      };
    });
  }, [node, mix, pot, base]);
  if (node.type !== 'decision') return null;
  const colors = actionColors(node.actions);
  const label = (a: PostflopAction) => actionLabel(a, node.x, node.player, pot, base);
  const sel = selected === null ? null : mix[selected];
  const selClass = selected === null ? null : HAND_CLASSES[selected];
  return (
    <>
      <h3 ref={heading} tabIndex={-1}>Lượt {PLAYER[node.player]} · {potLabel(pot, sol.stack, node.x)}</h3>
      {node.actions.length === 1 && node.x[0] < sol.stack && (
        <p className="muted small">{PLAYER[node.player]} chỉ được check ở đây (đang tắt donk bet hoặc không có size bet): bấm Check để đi tiếp.</p>
      )}
      <div className="row">
        {node.actions.map((a, i) => {
          const content = <><i style={{ background: colors[i] }} /> {label(a)} <b>{freqs[i]}</b></>;
          const cls = 'pfl-act' + (freqs[i] === '0%' ? ' pfl-zero' : '');
          const end = endNote(sol, a, street);
          // an action that ends the hand is shown at full strength, not as a disabled button (QA P4-0 D-2)
          if (end === null) {
            const next = sol.nodes[a.child].type === 'chance' ? `sang ${STREETS[STREETS.indexOf(street) + 1]}` : '';
            return <button key={i} className={cls} onClick={() => onChild(a.child)} title={next ? capital(next) : 'Xem nhánh này'}>{content}{next && <span className="muted"> · {next}</span>}</button>;
          }
          return <span key={i} className={cls + ' pfl-end'}>{content} <span className="muted">· {end}</span></span>;
        })}
      </div>
      <HandGrid label={`Chiến lược của ${PLAYER[node.player]}`} cells={cells} className="pfl-grid" hl={selected ?? -1} selected={selected ?? -1} onSelect={setSelected} />
      <p className="pfl-detail small" aria-live="polite">
        {sel && selClass
          ? sel.weight > 0
            ? <><b>{selClass.label}</b> ({fmtBb(sel.weight)} combo tới nút này): {pcts(sel.freqs).map((p, i) => `${label(node.actions[i])} ${p}`).join(' · ')} · EV gốc {streetOf(sol.board)} {fmtBb(sel.ev)} bb</>
            : <><b>{selClass.label}</b>: không có trong range của {PLAYER[node.player]} ở nút này.</>
          : <span className="muted">Bấm một ô hoặc dùng phím mũi tên trong lưới để xem tỉ lệ hành động và EV của tay đó.</span>}
      </p>
      <p className="muted small">
        Mỗi ô: tỉ lệ từng hành động của tay đó, tính trên những combo còn tới nút này (combo chứa lá turn / river đã ra bị loại). Fold là ô kẻ
        sọc. EV gốc là EV của tay ở đầu street đầu tiên được giải (tính theo chip), không phải EV của từng hành động ở nút này.
      </p>
    </>
  );
}
