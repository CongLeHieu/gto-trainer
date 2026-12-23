import { Dispatch, memo, RefObject, SetStateAction, useEffect, useMemo, useRef, useState } from 'react';
import { parseCards, assertNoCardConflict, makeCard, RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../lib/cards';
import { HAND_CLASSES, parseRange } from '../lib/hands';
import { fmtBb, fmtSecs } from '../lib/format';
import {
  actionFrequencies, classesToCombos, classMix, PostflopAction, PostflopConfig, reachAlong, riverCardsAlong, streetStart, withStreet,
} from '../lib/postflop/postflop';
import { actionLabel, endNote, fmtExploitability, potLabel } from '../lib/postflop/labels';
import type { SolveResponse } from '../lib/postflop/postflopWorker';
import { loadStreetInWorker, solvePostflopInWorker } from '../lib/postflop/postflopClient';
import { largestRemainder } from '../lib/num';
import { Card } from './Card';
import './postflopLab.css';

const PLAYER = ['OOP', 'IP'] as const;

/** Whole percentages of a strategy row that add up to 100 (no "Check 100% · Bet 1%"). */
const pcts = (freqs: number[]) => largestRemainder(freqs.map((f) => f * 100), 100).map((p) => `${p}%`);

const fmtTime = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : fmtSecs(ms));

// BB's flop check-call range on K85r (QA P4-1 P-2: flatted Kx such as KQo / KJo, 8x, 5x, pairs, draws) and BTN's 50 %
// c-bet range (value, draws and some air that gives up), both illustrative
const OOP_RANGE = 'KQs, KJs, KTs, K9s, KQo, KJo, K7s-K3s, A8s, Q8s, J8s, T8s, 98s, 87s, 86s, A5s, 65s, TT, 99, 77, 66, 55, 22, 76s, 64s, 43s, A4s';
const IP_RANGE = 'AA, KK, QQ, JJ, AKs, AKo, KQs, KJs, KTs, K9s, KQo, 88, 55, A8s, 76s, 64s, 43s, 97s, QJs, QTs, JTs, J9s, T9s, A4s-A2s, AQo';

/**
 * Sample spots (QA P4-0 P-9, P4-1 P-2 / P-4): one MTT line, BB (OOP) against BTN (IP) in a single-raised pot, on the turn
 * and, after the turn checks through, on the river (the river keeps the turn ranges for simplicity).
 */
export const PRESETS = {
  turn: {
    board: 'Ks 8h 5d 7c', pot: '12', stack: '30', oop: OOP_RANGE, ip: IP_RANGE,
    oopBets: '33', ipBets: '50, 100', raises: '100', maxRaises: '1', addAllin: true,
  },
  river: {
    board: 'Ks 8h 5d 7c 2s', pot: '12', stack: '30', oop: OOP_RANGE, ip: IP_RANGE,
    oopBets: '33, 75', ipBets: '33, 75, 150', raises: '100', maxRaises: '2', addAllin: true,
  },
};
const DEFAULTS = PRESETS.turn;

/**
 * Solve target and limits per first street (QA P4-0 R-5: a long solve stops at the deadline and still shows its result).
 * A turn tree holds 48 rivers: its target is looser and its deadline longer.
 */
const LIMITS = {
  turn: { target: 0.3, maxMs: 60_000 },
  river: { target: 0.1, maxMs: 20_000 },
};
const MAX_ITERATIONS = 2000;
/**
 * Above this many strategy entries a solve is likely slow (about 30 ns per entry and iteration on a desktop, 100-200
 * iterations to converge; phones are 2-3x slower): the page warns while it solves (QA P4-1 perf F-2).
 */
const SLOW_ENTRIES = 2_000_000;
const NS_PER_ENTRY_IT = 30;
const streetOf = (board: number[]) => (board.length === 4 ? 'turn' : 'river');

/** "33, 75" -> [0.33, 0.75] (percent of pot). */
function parseSizes(s: string): number[] {
  const v = s.split(/[,;\s]+/).filter(Boolean).map(Number);
  if (v.some((x) => !(x > 0 && x <= 1000))) throw new Error(`Size cược không hợp lệ: "${s}" (nhập % pot, ví dụ 33, 75)`);
  if (v.length > 4) throw new Error('Tối đa 4 size cược mỗi người');
  return v.map((x) => x / 100);
}

function positive(s: string, name: string, min = 0): number {
  const x = Number(s);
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
  /** Size (strategy entries, sent before solving starts) and deadline of the solve running. */
  const [size, setSize] = useState<{ entries: number; maxMs: number } | null>(null);
  const [sol, setSol] = useState<Shown | null>(null);
  const [path, setPath] = useState<number[]>([0]);
  const abort = useRef<AbortController | null>(null);

  const set = (k: Exclude<keyof typeof DEFAULTS, 'addAllin'>) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  async function solve() {
    setError('');
    let config: PostflopConfig;
    try {
      const board = parseCards(form.board);
      if (board.length !== 4 && board.length !== 5) throw new Error('Board cần 4 lá (giải turn + river) hoặc 5 lá (chỉ river)');
      assertNoCardConflict([['Board', board]]);
      const raise = parseSizes(form.raises);
      const maxRaises = Math.round(Number(form.maxRaises));
      if (!(maxRaises >= 0 && maxRaises <= 4)) throw new Error('Số lần raise: 0–4');
      config = {
        pot: positive(form.pot, 'Pot'),
        stack: positive(form.stack, 'Stack', -1e-9),
        board,
        betSizes: [parseSizes(form.oopBets), parseSizes(form.ipBets)],
        raiseSizes: [raise, raise],
        allinThreshold: 0.1,
        maxRaises,
        addAllin: form.addAllin,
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
    try {
      const { target, maxMs } = LIMITS[streetOf(config.board)];
      const res = await solvePostflopInWorker(
        { config, maxIterations: MAX_ITERATIONS, targetExploitability: target, maxMs },
        { signal: ac.signal, onProgress: (done, _, n) => { setBusy(done); if (n !== undefined) setSize({ entries: n, maxMs }); } },
      );
      setSol(res);
      setPath([0]);
    } catch (e) {
      // stopping terminates the worker, and the shown solution's strategies with it (QA P4-1 R-3 / T-3)
      if (ac.signal.aborted) setSol((cur) => (cur && !cur.stale ? { ...cur, stale: true } : cur));
      else setError((e as Error).message);
    } finally {
      if (abort.current === ac) {
        abort.current = null;
        setBusy(null);
      }
    }
  }

  return (
    <div className="pfl-lab">
      <div className="pfl-head">
        <h1>Postflop solver <span className="pfl-badge">bản thử</span></h1>
        <p className="muted small">
          Giải một spot heads-up từ turn (board 4 lá: cả turn lẫn 48 lá river có thể ra) hoặc chỉ river (board 5 lá) bằng CFR
          (Rust → WebAssembly, chạy ngay trong trình duyệt). Range nhập tay, tính theo chip (chưa ICM), chỉ có các size cược bạn chọn
          (dùng chung cho turn và river, cộng all-in nếu bật): đây là mô hình rút gọn, không phải lời giải GTO đầy đủ. Flop, ICM và nối với
          preflop sẽ làm ở các bước sau.
        </p>
        <p className="muted small">
          Spot mẫu (tính theo chip, khoảng 35 bb đầu tay): BTN mở 2.2 bb, BB call (ante 1 bb); flop K♠8♥5♦ BB check, BTN c-bet 3 bb
          (50% pot), BB call. Mẫu turn: turn 7♣, pot 12 bb, còn 30 bb. Mẫu river: turn check–check rồi river 2♠ (pot 12 bb, còn 30 bb);
          range giữ nguyên như ở turn cho gọn, thực tế đã hẹp lại sau turn. Range chỉ để minh hoạ: hãy thay bằng range của bạn.{' '}
          <button className="link" onClick={() => setForm(PRESETS.turn)}>Mẫu turn</button> ·{' '}
          <button className="link" onClick={() => setForm(PRESETS.river)}>Mẫu river</button>
        </p>
      </div>

      <section className="panel">
        <div className="field-row">
          <label className="field">Board (4 lá = turn, 5 lá = river)<input value={form.board} onChange={set('board')} spellCheck={false} /></label>
          <label className="field">Pot đầu street (bb)<input className="num-input" inputMode="decimal" value={form.pot} onChange={set('pot')} /></label>
          <label className="field">Stack hiệu dụng (bb)<input className="num-input" inputMode="decimal" value={form.stack} onChange={set('stack')} /></label>
        </div>
        <label className="field">Range OOP (hành động trước mỗi street)<textarea rows={3} value={form.oop} onChange={set('oop')} spellCheck={false} /></label>
        <label className="field">Range IP<textarea rows={3} value={form.ip} onChange={set('ip')} spellCheck={false} /></label>
        <div className="field-row">
          <label className="field">Size bet OOP (% pot)<input value={form.oopBets} onChange={set('oopBets')} /></label>
          <label className="field">Size bet IP (% pot)<input value={form.ipBets} onChange={set('ipBets')} /></label>
          <label className="field">Size raise (% pot sau khi call)<input value={form.raises} onChange={set('raises')} /></label>
          <label className="field">Số lần raise tối đa<input className="num-input" inputMode="numeric" value={form.maxRaises} onChange={set('maxRaises')} /></label>
        </div>
        <label className="pfl-check small">
          <input type="checkbox" checked={form.addAllin} onChange={(e) => setForm({ ...form, addAllin: e.target.checked })} /> Thêm all-in vào mọi lượt bet / raise
        </label>
        <div className="row">
          <button className="primary" onClick={solve} disabled={busy !== null}>Giải</button>
          {busy !== null && (
            <>
              <span className="muted" role="status">Đang giải… {busy} vòng</span>
              <button onClick={() => abort.current?.abort()}>Dừng</button>
            </>
          )}
          {error && <span className="error" role="alert">{error}</span>}
        </div>
        {busy !== null && size && size.entries > SLOW_ENTRIES && (
          <p className="warn small">
            Cây lớn (~{(size.entries / 1e6).toFixed(1)} triệu mục chiến lược): có thể mất khoảng {Math.round((size.entries * NS_PER_ENTRY_IT * 150) / 1e9)} giây
            trở lên (lâu hơn trên điện thoại) và dừng ở {size.maxMs / 1000} giây dù chưa hội tụ. Bớt size cược, số lần raise hoặc thu hẹp range để giải nhanh hơn.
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
  /** River children opened from the picker, marked there so rivers can be compared (QA P4-1 D-2). */
  const [seen, setSeen] = useState<ReadonlySet<number>>(new Set());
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
  const river = riverCardsAlong(sol, path);
  const chanceAt = path.findIndex((id) => sol.nodes[id].type === 'chance');
  const crumbs = path.slice(0, -1).map((id, k) => {
    const n = sol.nodes[id];
    if (n.type === 'chance') return `River ${cardLabel(n.cards[n.children.indexOf(path[k + 1])])}`;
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

  /** Opens a river: its strategies are loaded from the worker the first time. */
  async function enterRiver(child: number) {
    if (loading !== null) return; // one load at a time; the other cards stay usable-looking (QA P4-1 D-4)
    setError('');
    const from = nodeId;
    const n = sol.nodes[child];
    if (n.type === 'decision' && !n.strategy) {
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
    setPath((p) => (p[p.length - 1] === from ? [...p, child] : p));
  }

  return (
    <section className="panel">
      <p>EV ở đầu {street}: OOP <b>{fmtBb(sol.ev[0])} bb</b>, IP <b>{fmtBb(sol.ev[1])} bb</b> (tổng = pot {fmtBb(pot)} bb)</p>
      <p className="muted small">
        {sol.iterations} vòng · {fmtTime(sol.ms)} · độ lệch khỏi cân bằng (exploitability) {fmtExploitability(sol.exploitability)}% pot
      </p>
      {sol.exploitability > target && (
        <p className="warn small" role="status">
          Chưa hội tụ tới {target}% pot (dừng ở giới hạn {MAX_ITERATIONS} vòng / {maxMs / 1000} giây): chiến lược còn sai lệch, nên bớt size cược hoặc số lần raise.
        </p>
      )}
      {sol.stale && street === 'turn' && (
        <p className="warn small" role="status">
          Lần giải sau đã bị dừng nên solver không còn giữ lời giải này: vẫn xem được turn và các lá river đã mở, các lá river khác cần bấm Giải lại.
        </p>
      )}
      <div className="row pfl-board" aria-label="Board">
        {sol.board.map((c) => <Card key={c} c={c} />)}
        {river.map((c) => <span key={c} className="pfl-river-card" title="Lá river"><Card c={c} /></span>)}
        {river.length > 0 && chanceAt >= 0 && (
          <button className="link small" onClick={() => setPath(path.slice(0, chanceAt + 1))}>Đổi lá river</button>
        )}
      </div>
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
        <RiverPicker sol={sol} nodeId={nodeId} loading={loading} blocked={solving || !!sol.stale} seen={seen} onPick={enterRiver} heading={heading} />
      )}
      {node.type === 'decision' && (
        <DecisionView sol={sol} path={path} reach={reach[node.player]} selected={selected} setSelected={setSelected}
          onChild={(child) => setPath([...path, child])} heading={heading} />
      )}
    </section>
  );
});

const cardLabel = (c: number) => `${RANKS[rankOf(c)]}${SUIT_SYMBOLS[suitOf(c)]}`;

/**
 * River cards as a fixed rank x suit matrix, A down to 2, with blank slots for the board cards so the layout never
 * shifts (QA P4-1 D-1). Unloaded rivers cannot open while a new solve runs or after the solution was dropped.
 */
function RiverPicker({ sol, nodeId, loading, blocked, seen, onPick, heading }: {
  sol: SolveResponse; nodeId: number; loading: number | null; blocked: boolean; seen: ReadonlySet<number>;
  onPick: (child: number) => void; heading: RefObject<HTMLHeadingElement>;
}) {
  const n = sol.nodes[nodeId];
  if (n.type !== 'chance') return null;
  const slots: JSX.Element[] = [];
  for (let r = 12; r >= 0; r--) {
    for (let suit = 0; suit < 4; suit++) {
      const c = makeCard(r, suit), k = n.cards.indexOf(c);
      if (k < 0) {
        slots.push(<span key={c} className="pfl-river pfl-river-dead" aria-hidden="true" />);
        continue;
      }
      const child = n.children[k], target = sol.nodes[child];
      const ready = target.type !== 'decision' || target.strategy !== null;
      const busy = loading === child;
      slots.push(
        <button key={c} type="button" className={'pfl-river' + (seen.has(child) ? ' pfl-seen' : '')} onClick={() => onPick(child)}
          disabled={blocked && !ready} aria-busy={busy || undefined}
          aria-label={`River ${cardLabel(c)}${seen.has(child) ? ' (đã xem)' : ''}`}>
          <Card c={c} />
        </button>,
      );
    }
  }
  const loadingCard = loading === null ? -1 : n.cards[n.children.indexOf(loading)];
  return (
    <>
      <h3 ref={heading} tabIndex={-1}>
        Chọn lá river · {potLabel(sol.pot, sol.stack, n.x)}
        {loadingCard >= 0 && <span className="muted small" role="status"> · đang tải {cardLabel(loadingCard)}…</span>}
      </h3>
      <p className="muted small">Mỗi lá mở ra chiến lược river riêng; bấm «Đổi lá river» để quay lại so sánh.</p>
      <div className="pfl-rivers" role="group" aria-label="Lá river">{slots}</div>
    </>
  );
}

function DecisionView({ sol, path, reach, selected, setSelected, onChild, heading }: {
  sol: SolveResponse; path: number[]; reach: Float64Array; selected: number | null;
  setSelected: (h: number | null) => void; onChild: (child: number) => void; heading: RefObject<HTMLHeadingElement>;
}) {
  const nodeId = path[path.length - 1];
  const node = sol.nodes[nodeId];
  const base = useMemo(() => streetStart(sol, path), [sol, path]);
  // not recomputed when only the selected cell changes
  const [freqs, mix] = useMemo(() => [pcts(actionFrequencies(sol, nodeId, reach)), classMix(sol, nodeId, reach)], [sol, nodeId, reach]);
  if (node.type !== 'decision') return null;
  const pot = sol.pot;
  const colors = actionColors(node.actions);
  const label = (a: PostflopAction) => actionLabel(a, node.x, node.player, pot, base);
  const sel = selected === null ? null : mix[selected];
  const selClass = selected === null ? null : HAND_CLASSES[selected];
  return (
    <>
      <h3 ref={heading} tabIndex={-1}>Lượt {PLAYER[node.player]} · {potLabel(pot, sol.stack, node.x)}</h3>
      <div className="row">
        {node.actions.map((a, i) => {
          const content = <><i style={{ background: colors[i] }} /> {label(a)} <b>{freqs[i]}</b></>;
          const cls = 'pfl-act' + (freqs[i] === '0%' ? ' pfl-zero' : '');
          const end = endNote(sol, a);
          // an action that ends the hand is shown at full strength, not as a disabled button (QA P4-0 D-2)
          if (end === null) {
            const toRiver = sol.nodes[a.child].type === 'chance';
            return <button key={i} className={cls} onClick={() => onChild(a.child)} title={toRiver ? 'Sang river' : 'Xem nhánh này'}>{content}{toRiver && <span className="muted"> · sang river</span>}</button>;
          }
          return <span key={i} className={cls + ' pfl-end'}>{content} <span className="muted">· {end}</span></span>;
        })}
      </div>
      <div className="grid pfl-grid">
        {HAND_CLASSES.map((h) => {
          const m = mix[h.index];
          const inRange = m.weight > 0;
          // focusable / tappable cells open the detail line below (QA P4-0 D-3: the tooltip was mouse-only)
          return (
            <button
              key={h.index}
              type="button"
              className={'cell' + (inRange ? '' : ' pfl-out') + (selected === h.index ? ' hl' : '')}
              aria-label={inRange ? `${h.label}: ${pcts(m.freqs).map((p, i) => `${label(node.actions[i])} ${p}`).join(', ')}` : `${h.label}: không có ở nút này`}
              aria-pressed={selected === h.index}
              onClick={() => setSelected(selected === h.index ? null : h.index)}
            >
              {inRange && (
                <span className="pfl-mix" aria-hidden="true">
                  {m.freqs.map((f, i) => (f > 0.005 ? <span key={i} style={{ flexGrow: f, background: colors[i] }} /> : null))}
                </span>
              )}
              <span>{h.label}</span>
            </button>
          );
        })}
      </div>
      <p className="pfl-detail small" aria-live="polite">
        {sel && selClass
          ? sel.weight > 0
            ? <><b>{selClass.label}</b> ({fmtBb(sel.weight)} combo tới nút này): {pcts(sel.freqs).map((p, i) => `${label(node.actions[i])} ${p}`).join(' · ')} · EV gốc {streetOf(sol.board)} {fmtBb(sel.ev)} bb</>
            : <><b>{selClass.label}</b>: không có trong range của {PLAYER[node.player]} ở nút này.</>
          : <span className="muted">Bấm một ô để xem tỉ lệ hành động và EV của tay đó.</span>}
      </p>
      <p className="muted small">
        Mỗi ô: tỉ lệ từng hành động của tay đó, tính trên những combo còn tới nút này (ở river, combo chứa lá river đã bị loại). Fold là ô kẻ
        sọc. EV gốc là EV của tay ở đầu street đầu tiên được giải (tính theo chip), không phải EV của từng hành động ở nút này.
      </p>
    </>
  );
}
