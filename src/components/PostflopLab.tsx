import { Dispatch, memo, ReactElement, RefObject, SetStateAction, useEffect, useMemo, useRef, useState } from 'react';
import { cardToString, parseCards, makeCard, RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../lib/cards';
import { classOf, HAND_CLASSES } from '../lib/hands';
import { fmtBb, fmtSecs } from '../lib/format';
import {
  actionFrequencies, classActionEv, classMix, dealCard, PostflopAction, PostflopConfig, reachAlong, Street, streetOf, STREETS, streetStart, SuitMap, suitsAlong,
  withStreet,
} from '../lib/postflop/postflop';
import { actionLabel, endNote, fmtExploitability, potLabel } from '../lib/postflop/labels';
import { preflopSpotForm } from '../lib/postflop/preflopSpot';
import { PRESETS, SOLVE_LIMITS, spotConfig } from '../lib/postflop/spot';
import type { SolveResponse } from '../lib/postflop/postflopWorker';
import { loadActionEvInWorker, loadStreetInWorker, solvePostflopInWorker } from '../lib/postflop/postflopClient';
import { largestRemainder } from '../lib/num';
import { Card } from './Card';
import { HandCell, HandGrid } from './HandGrid';
import { PostflopFromPreflop } from './PostflopFromPreflop';
import './postflopLab.css';

const PLAYER = ['OOP', 'IP'] as const;

/** Whole percentages of a strategy row that add up to 100 (no "Check 100% · Bet 1%"). */
const pcts = (freqs: number[]) => largestRemainder(freqs.map((f) => f * 100), 100).map((p) => `${p}%`);

const fmtTime = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : fmtSecs(ms));

const DEFAULTS = PRESETS.turn;

const MAX_ITERATIONS = 2000;
/** Rough solving time on a desktop per strategy entry and iteration; phones are 2-3x slower (QA P4-1 perf F-2). */
const NS_PER_ENTRY_IT = 15;
/** The page warns while it solves when the estimate is above this. */
const SLOW_SECONDS = 5;

/** Cards of a board being typed; 0 while it does not parse. */
function countCards(s: string): number {
  try {
    return parseCards(s).length;
  } catch {
    return 0;
  }
}

/** The flop of a board being typed, for a spot that starts there; the sample's flop while it has no three cards. */
function flopText(s: string): string {
  return countCards(s) >= 3 ? parseCards(s).slice(0, 3).map(cardToString).join(' ') : PRESETS.flop.board;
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
  const [line, setLine] = useState<Line>(ROOT);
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

  const set = (k: Exclude<keyof typeof DEFAULTS, 'addAllin' | 'donk' | 'oopRaised'>) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  async function solve() {
    setError('');
    let config: PostflopConfig;
    try {
      config = spotConfig(form);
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
      const { target, maxMs } = SOLVE_LIMITS[street];
      const res = await solvePostflopInWorker(
        { config, maxIterations: MAX_ITERATIONS, targetExploitability: target, maxMs },
        { signal: ac.signal, onProgress: (done, _, n) => { setBusy(done); if (n !== undefined) { dropped = true; setSize({ entries: n, street }); } } },
      );
      setSol(res);
      setLine(ROOT);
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
  const estimate = size ? Math.round((size.entries * NS_PER_ENTRY_IT * SOLVE_LIMITS[size.street].iterations) / 1e9) : 0;

  return (
    <div className="pfl-lab">
      <div className="pfl-head">
        <h1>Postflop solver <span className="pfl-badge">bản thử</span></h1>
        <p className="muted small">
          Giải một spot heads-up từ flop (board 3 lá, cả mọi lá turn và river có thể ra), từ turn (4 lá) hoặc chỉ river (5 lá) bằng CFR
          (Rust → WebAssembly, chạy ngay trong trình duyệt). Range nhập tay hoặc lấy từ lời giải preflop, tính theo chip (chưa ICM), chỉ có các size cược bạn chọn
          (cộng all-in nếu bật): đây là mô hình rút gọn, không phải lời giải GTO đầy đủ. ICM sẽ làm ở bước sau.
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

      <PostflopFromPreflop onSpot={(s) => setForm((cur) => preflopSpotForm(s, flopText(cur.board)))} />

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
          Donk: OOP bet trước vào người bet / raise cuối ở street trước. Tắt thì OOP chỉ được check ở các chỗ này. Nên bật trên board thấp,
          liên kết như 7-6-5.
        </p>
        <label className="pfl-check small">
          <input type="checkbox" checked={form.oopRaised} onChange={(e) => setForm({ ...form, oopRaised: e.target.checked })} /> OOP là người raise cuối trước street đầu tiên (được bet trước ở đó, không tính là donk)
        </label>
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
            trở lên (lâu hơn trên điện thoại) và dừng ở {SOLVE_LIMITS[size.street].maxMs / 1000} giây dù chưa hội tụ. Bớt size cược, số lần raise hoặc thu hẹp range để giải nhanh hơn.
          </p>
        )}
      </section>

      {/* keyed by solve: a new solution starts with no selection, loading state or error of the old one (QA P4-1 R-4) */}
      {sol && <Result key={sol.token} sol={sol} line={line} setLine={setLine} setSol={setSol} solving={busy !== null} />}
    </div>
  );
}

/** The node shown: node ids from the root, and the turn and river cards picked on the way, in their own suits. */
interface Line { path: number[]; dealt: number[] }
const ROOT: Line = { path: [0], dealt: [] };

/** `failed`: the worker refused; `oppReach`: share (0..1) of the opponent's starting range that gets to the node. */
interface ActionEv { ev: Float64Array | null; pending: boolean; failed: boolean; oppReach: number }

/** Below this `oppReach` the opponent's play is loosely solved and the EVs are far less precise (QA P4-3 P-1). */
const THIN_REACH = 0.05;

/** EV of every action at the last node of `path` from the worker: null while it computes or cannot be had. */
function useActionEv(sol: Shown, path: number[], reach: [Float64Array, Float64Array], blocked: boolean): ActionEv {
  const cache = useRef(new Map<string, Float64Array>());
  const [failed, setFailed] = useState('');
  const [, loaded] = useState(0);
  const key = path.join();
  const node = sol.nodes[path[path.length - 1]];
  const player = node.type === 'decision' ? node.player : null;
  const ev = cache.current.get(key) ?? null;
  const wanted = player !== null && !ev && !blocked && failed !== key;
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    // clicking through a line does not queue an evaluation per node: on a wide flop each takes a moment
    const timer = setTimeout(() => {
      loadActionEvInWorker(sol.token, path[path.length - 1], reach[1 - player!]).then(
        (v) => { cache.current.set(key, v); if (live) loaded((n) => n + 1); },
        () => { if (live) setFailed(key); },
      );
    }, 150);
    return () => { live = false; clearTimeout(timer); };
    // key stands for path and reach
  }, [wanted, key, sol.token]);
  const total = (r: Iterable<number>) => { let s = 0; for (const x of r) s += x; return s; };
  const oppReach = player === null ? 1 : total(reach[1 - player]) / total(sol.hands[1 - player].map((h) => h.weight));
  return { ev, pending: wanted, failed: failed === key, oppReach };
}

/** Memoised: the form re-renders on every keystroke and progress tick while an old solution is shown. */
const Result = memo(function Result({ sol, line, setLine, setSol, solving }: {
  sol: Shown; line: Line; setLine: Dispatch<SetStateAction<Line>>; setSol: Dispatch<SetStateAction<Shown | null>>;
  /** A new solve runs: the worker is busy and drops this solution once the new tree exists. */
  solving: boolean;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState<number | null>(null);
  const [error, setError] = useState('');
  /** Children opened from the card pickers, marked there so cards can be compared (QA P4-1 D-2). */
  const [seen, setSeen] = useState<ReadonlySet<number>>(new Set());
  const alive = useRef(true);
  // set on every mount: StrictMode (dev) runs mount -> cleanup -> mount, which would otherwise leave it false
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const { path, dealt } = line;
  const nodeId = path[path.length - 1];
  const node = sol.nodes[nodeId];
  const suits = useMemo(() => suitsAlong(sol, path, dealt), [sol, path, dealt]);
  const reach = useMemo(() => reachAlong(sol, path), [sol, path]);
  const pot = sol.pot;
  const street = streetOf(sol.board);
  const { target, maxMs } = SOLVE_LIMITS[street];
  const actionEv = useActionEv(sol, path, reach, solving || !!sol.stale);
  /** Street of the card dealt by the k-th chance node of a path. */
  const dealtStreet = (k: number) => STREETS[sol.board.length - 2 + k];
  const chances = path.flatMap((id, k) => (sol.nodes[id].type === 'chance' ? [k] : []));
  /** Back to the k-th node of the path. */
  const backTo = (k: number) => setLine({ path: path.slice(0, k + 1), dealt: dealt.slice(0, chances.filter((i) => i < k).length) });
  const crumbs = path.slice(0, -1).map((id, k) => {
    const n = sol.nodes[id];
    if (n.type === 'chance') return `${capital(dealtStreet(chances.indexOf(k)))} ${cardLabel(dealt[chances.indexOf(k)])}`;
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
  async function enterCard(child: number, card: number) {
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
    setSeen((s) => new Set(s).add(child));
    setLine((l) => (l.path[l.path.length - 1] === from ? { path: [...l.path, child], dealt: [...l.dealt, card] } : l));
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
      {sol.stale && (
        <p className="warn small" role="status">
          Lần giải sau đã bị dừng nên solver không còn giữ lời giải này: {street === 'river' ? 'vẫn xem được chiến lược' : `vẫn xem được ${street} và các lá đã mở`}, còn
          {street === 'river' ? '' : ' các lá khác và'} EV từng hành động chưa tính thì cần bấm Giải lại.
        </p>
      )}
      <div className="row pfl-board" aria-label="Board">
        {sol.board.map((c) => <Card key={c} c={c} />)}
        {dealt.map((c, k) => <span key={c} className="pfl-river-card" title={`Lá ${dealtStreet(k)}`}><Card c={c} /></span>)}
        {dealt.map((c, k) => (
          <button key={c} className="link small" onClick={() => backTo(chances[k])}>Đổi lá {dealtStreet(k)}</button>
        ))}
      </div>
      <nav className="pfl-path small" aria-label="Đường đi trong cây">
        {path.length > 1 ? <button className="link" onClick={() => backTo(0)}>Gốc</button> : <span aria-current="step">Gốc</span>}
        {crumbs.map((c, k) => (
          <span key={k}> › {k + 2 < path.length
            ? <button className="link" onClick={() => backTo(k + 1)}>{c}</button>
            : <span aria-current="step">{c}</span>}
          </span>
        ))}
      </nav>
      {error && <p className="error small" role="alert">{error}</p>}
      {node.type === 'chance' && (
        <CardPicker sol={sol} nodeId={nodeId} suits={suits} street={dealtStreet(chances.length - 1)} loading={loading} blocked={solving || !!sol.stale} seen={seen} onPick={enterCard} heading={heading} />
      )}
      {node.type === 'decision' && (
        <DecisionView key={nodeId} sol={sol} path={path} suits={suits} reach={reach[node.player]} actionEv={actionEv} selected={selected} setSelected={setSelected}
          street={STREETS[sol.board.length + dealt.length - 3]} onChild={(child) => setLine({ path: [...path, child], dealt })} heading={heading} />
      )}
    </section>
  );
});

/** Two decimals, without a "-0.00". */
const fmtEv = (x: number) => (Math.abs(x) < 0.005 ? 0 : x).toFixed(2);

const cardLabel = (c: number) => `${RANKS[rankOf(c)]}${SUIT_SYMBOLS[suitOf(c)]}`;

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * Turn or river cards as a fixed rank x suit matrix, A down to 2, with blank slots for the board cards so the layout never
 * shifts (QA P4-1 D-1). Unloaded cards cannot open while a new solve runs or after the solution was dropped. Cards that
 * only differ by a suit symmetry share one solved subtree, opened in the suits of the card picked. `suits`: the map from
 * the board shown to the one solved (suitsAlong).
 */
function CardPicker({ sol, nodeId, suits, street, loading, blocked, seen, onPick, heading }: {
  sol: SolveResponse; nodeId: number; suits: SuitMap; street: Street; loading: number | null; blocked: boolean; seen: ReadonlySet<number>;
  onPick: (child: number, card: number) => void; heading: RefObject<HTMLHeadingElement | null>;
}) {
  const n = sol.nodes[nodeId];
  if (n.type !== 'chance') return null;
  /** The first card, in the suits shown, that opens `child`. */
  const owner = (child: number) => { const c = n.cards[n.children.indexOf(child)]; return (c & ~3) | suits.indexOf(c & 3); };
  const slots: ReactElement[] = [];
  for (let r = 12; r >= 0; r--) {
    for (let suit = 0; suit < 4; suit++) {
      const c = makeCard(r, suit), child = dealCard(n, suits, c)?.child;
      if (child === undefined) {
        slots.push(<span key={c} className="pfl-river pfl-river-dead" aria-hidden="true" />);
        continue;
      }
      const same = owner(child) === c ? '' : ` (giống ${cardLabel(owner(child))})`;
      const busy = loading === child;
      slots.push(
        <button key={c} type="button" className={'pfl-river' + (seen.has(child) ? ' pfl-seen' : '') + (same ? ' pfl-same' : '')} onClick={() => onPick(child, c)}
          disabled={blocked && !sol.nodes[child]} title={same ? `Cùng chiến lược với ${cardLabel(owner(child))}, chỉ khác chất` : undefined} aria-busy={busy || undefined}
          aria-label={`${capital(street)} ${cardLabel(c)}${same}${seen.has(child) ? ' (đã xem)' : ''}`}>
          <Card c={c} />
        </button>,
      );
    }
  }
  const loadingCard = loading === null ? -1 : owner(loading);
  return (
    <>
      <h3 ref={heading} tabIndex={-1}>
        Chọn lá {street} · {potLabel(sol.pot, sol.stack, n.x)}
        {loadingCard >= 0 && <span className="muted small" role="status"> · đang tải {cardLabel(loadingCard)}…</span>}
      </h3>
      <p className="muted small">
        Mỗi lá mở ra chiến lược {street} riêng; bấm «Đổi lá {street}» để quay lại so sánh.
        {new Set(n.children).size < n.children.length && ' Lá viền đứt chỉ khác chất với một lá khác nên có cùng chiến lược, chỉ đổi chất.'}
      </p>
      <div className="pfl-rivers" role="group" aria-label={`Lá ${street}`}>{slots}</div>
    </>
  );
}

function DecisionView({ sol, path, suits, street, reach, actionEv, selected, setSelected, onChild, heading }: {
  sol: SolveResponse; path: number[]; suits: SuitMap; street: Street; reach: Float64Array; actionEv: ActionEv; selected: number | null;
  setSelected: (h: number | null) => void; onChild: (child: number) => void; heading: RefObject<HTMLHeadingElement | null>;
}) {
  const nodeId = path[path.length - 1];
  const node = sol.nodes[nodeId];
  const base = useMemo(() => streetStart(sol, path), [sol, path]);
  /** Solved hand picked among the combos of the selected class; null = the class average. */
  const [combo, setCombo] = useState<number | null>(null);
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
  const { ev, pending, failed, oppReach } = actionEv;
  // combos of one class can play differently by suit, so only a single combo is compared with its best action: the class
  // average would show a loss on hands that lose nothing (QA P4-3 R-1)
  const nh = reach.length;
  const combos = selected === null ? [] : sol.hands[node.player].flatMap(({ cards }, h) =>
    (reach[h] > 0 && classOf(cards[0], cards[1]) === selected ? [{ h, name: cards.map((c) => cardLabel((c & ~3) | suits.indexOf(c & 3))).join('') }] : []));
  const one = combos.find((c) => c.h === combo) ?? null;
  const evs = selected === null || !ev ? null
    : one ? (Number.isNaN(ev[one.h]) ? null : node.actions.map((_, a) => ev[a * nh + one.h])) : classActionEv(sol, nodeId, reach, ev, selected);
  const bestEv = evs && Math.max(...evs);
  const rowFreqs = one ? node.actions.map((_, a) => node.strategy[a * nh + one.h]) : sel?.freqs ?? [];
  const dash = pending ? '…' : '–';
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
            ? <><b>{selClass.label}</b> ({fmtBb(sel.weight)} combo tới nút này) · EV gốc {streetOf(sol.board)} {fmtBb(sel.ev)} bb</>
            : <><b>{selClass.label}</b>: không có trong range của {PLAYER[node.player]} ở nút này.</>
          : <span className="muted">Bấm một ô hoặc dùng phím mũi tên trong lưới để xem tỉ lệ và EV từng hành động của tay đó.</span>}
      </p>
      {sel && sel.weight > 0 && (
        <>
        <div className="row pfl-combos" role="group" aria-label={`Chất của ${selClass!.label}`}>
          <button className={one ? '' : 'active'} aria-pressed={!one} onClick={() => setCombo(null)}>Trung bình</button>
          {combos.map((c) => (
            <button key={c.h} className={one === c ? 'active' : ''} aria-pressed={one === c} onClick={() => setCombo(c.h)}>{c.name}</button>
          ))}
        </div>
        <table className="pfl-evs small">
          <caption className="sr-only">EV từng hành động của {one ? one.name : `${selClass!.label}, trung bình các chất`}</caption>
          <thead><tr><th scope="col">Hành động</th><th scope="col">Tỉ lệ</th><th scope="col">EV (bb)</th>{one && <th scope="col">So với tốt nhất</th>}</tr></thead>
          <tbody>
            {pcts(rowFreqs).map((p, i) => (
              <tr key={i}>
                <th scope="row"><i style={{ background: colors[i] }} /> {label(node.actions[i])}</th>
                <td>{p}</td>
                <td>{evs ? fmtEv(evs[i]) : dash}</td>
                {one && <td>{evs ? (bestEv! - evs[i] < 0.005 ? 'tốt nhất' : `−${(bestEv! - evs[i]).toFixed(2)}`) : dash}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {!one && <p className="muted small">Các chất của một tay có thể chơi khác nhau: chọn một combo để so các hành động với nhau.</p>}
        {failed && <p className="warn small" role="status">Không tính được EV ở nút này: bấm Giải lại.</p>}
        {oppReach < THIN_REACH && (
          <p className="warn small" role="note">
            Đối thủ chỉ tới nút này với {(oppReach * 100).toFixed(1)}% range đầu {streetOf(sol.board)}: lời giải ở đây kém chính xác, EV có thể lệch nhiều hơn hẳn mức dưới đây.
          </p>
        )}
        </>
      )}
      <p className="muted small">
        EV từng hành động tính từ nút này trở đi: fold = 0, chip đã vào pot không còn của ai. Đối thủ chơi theo lời giải, còn tay này chơi tốt
        nhất ở các lượt sau. Lời giải là gần đúng: chênh lệch dưới khoảng 3% pot đầu {streetOf(sol.board)} ({fmtBb(0.03 * pot)} bb) có thể chỉ là sai số.
      </p>
      <p className="muted small">
        Mỗi ô: tỉ lệ từng hành động của tay đó, tính trên những combo còn tới nút này (combo chứa lá turn / river đã ra bị loại). Fold là ô kẻ
        sọc. EV gốc là EV của tay ở đầu street đầu tiên được giải (tính theo chip).
      </p>
    </>
  );
}
