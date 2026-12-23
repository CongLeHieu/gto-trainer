import { memo, useMemo, useRef, useState } from 'react';
import { parseCards, assertNoCardConflict, RANKS, SUIT_SYMBOLS, rankOf, suitOf } from '../lib/cards';
import { HAND_CLASSES, parseRange } from '../lib/hands';
import { fmtBb, fmtSecs } from '../lib/format';
import {
  actionFrequencies, classesToCombos, classMix, PostflopAction, PostflopConfig, PostflopSolution, reachAlong, riverCardsAlong, withStreet,
} from '../lib/postflop/postflop';
import type { SolveResponse } from '../lib/postflop/postflopWorker';
import { loadStreetInWorker, solvePostflopInWorker } from '../lib/postflop/postflopClient';
import { largestRemainder } from '../lib/num';
import { Card } from './Card';
import './postflopLab.css';

const PLAYER = ['OOP', 'IP'] as const;

/** Whole percentages of a strategy row that add up to 100 (no "Check 100% · Bet 1%"). */
const pcts = (freqs: number[]) => largestRemainder(freqs.map((f) => f * 100), 100).map((p) => `${p}%`);

const fmtTime = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : fmtSecs(ms));

const OOP_RANGE = 'K9s-K5s, KTo-K9o, 88-77, 55, A8s, A5s, Q8s, J8s, T8s, 98s, 87s, 76s, 65s, 64s, 43s, QJs, JTs, T9s, 99, 66';
const IP_RANGE = 'AA, KK, AKs, AKo, KQs, KQo, KJs, KJo, KTs, K8s, 88, 77, 55, A8s, A5s, 98s, 64s, 43s, QJs, JTs, T9s, Q9s, J9s, 96s, 86s';

/** Sample spots (QA P4-0 P-9): BB (OOP) against BTN (IP) in a single-raised pot, on the turn and on the river. */
const PRESETS = {
  turn: {
    board: 'Ks 8h 5d 2c', pot: '12', stack: '30', oop: OOP_RANGE, ip: IP_RANGE,
    oopBets: '50', ipBets: '50, 100', raises: '100', maxRaises: '1', addAllin: true,
  },
  river: {
    board: 'Ks 8h 5d 2c 7s', pot: '12', stack: '18', oop: OOP_RANGE, ip: IP_RANGE,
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

/** `x`: contributions at the node, `player`: who acts. A bet shows its size in % of the pot too (QA P4-0 P-7). */
function actionLabel(a: PostflopAction, x: [number, number], player: 0 | 1, pot: number): string {
  switch (a.kind) {
    case 'fold': return 'Fold';
    case 'check': return 'Check';
    case 'call': return `Call ${fmtBb(a.to - x[player])} bb`;
    case 'bet': return `Bet ${Math.round(((a.to - x[player]) / (pot + x[0] + x[1])) * 100)}% · ${fmtBb(a.to)} bb`;
    case 'raise': return `Raise lên ${fmtBb(a.to)} bb`;
    case 'allin': return `All-in ${fmtBb(a.to)} bb`;
  }
}

export function PostflopLab() {
  const [form, setForm] = useState(DEFAULTS);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [sol, setSol] = useState<SolveResponse | null>(null);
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
    try {
      const { target, maxMs } = LIMITS[streetOf(config.board)];
      const res = await solvePostflopInWorker(
        { config, maxIterations: MAX_ITERATIONS, targetExploitability: target, maxMs },
        { signal: ac.signal, onProgress: (done) => setBusy(done) },
      );
      setSol(res);
      setPath([0]);
    } catch (e) {
      if (!ac.signal.aborted) setError((e as Error).message);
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
          Spot mẫu: BB (OOP) gặp BTN (IP) trong pot raise một lần. Range chỉ để minh hoạ: hãy thay bằng range của bạn.{' '}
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
      </section>

      {sol && <Result sol={sol} path={path} setPath={setPath} setSol={setSol} />}
    </div>
  );
}

/** Memoised: the form re-renders on every keystroke and progress tick while an old solution is shown. */
const Result = memo(function Result({ sol, path, setPath, setSol }: {
  sol: SolveResponse; path: number[]; setPath: (p: number[]) => void; setSol: (s: SolveResponse) => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState<number | null>(null);
  const [error, setError] = useState('');
  const nodeId = path[path.length - 1];
  const node = sol.nodes[nodeId];
  const reach = useMemo(() => reachAlong(sol, path), [sol, path]);
  const pot = sol.pot;
  const street = streetOf(sol.board);
  const { target, maxMs } = LIMITS[street];
  const board = [...sol.board, ...riverCardsAlong(sol, path)];
  const crumbs = path.slice(0, -1).map((id, k) => {
    const n = sol.nodes[id];
    if (n.type === 'chance') return `River ${cardLabel(n.cards[n.children.indexOf(path[k + 1])])}`;
    if (n.type !== 'decision') return '';
    const a = n.actions.find((x) => x.child === path[k + 1])!;
    return `${PLAYER[n.player]} ${actionLabel(a, n.x, n.player, pot)}`;
  });

  /** Opens a river: its strategies are loaded from the worker the first time. */
  async function enterRiver(child: number) {
    setError('');
    const n = sol.nodes[child];
    if (n.type === 'decision' && !n.strategy) {
      setLoading(child);
      try {
        setSol(withStreet(sol, await loadStreetInWorker(sol.token, child)));
      } catch (e) {
        setError((e as Error).message);
        return;
      } finally {
        setLoading(null);
      }
    }
    setPath([...path, child]);
  }

  return (
    <section className="panel">
      <p>EV ở đầu {street}: OOP <b>{fmtBb(sol.ev[0])} bb</b>, IP <b>{fmtBb(sol.ev[1])} bb</b> (tổng = pot {fmtBb(pot)} bb)</p>
      <p className="muted small">
        {sol.iterations} vòng · {fmtTime(sol.ms)} · độ lệch khỏi cân bằng (exploitability) {sol.exploitability.toFixed(2)}% pot
      </p>
      {sol.exploitability > target && (
        <p className="warn small" role="status">
          Chưa hội tụ tới {target}% pot (dừng ở giới hạn {MAX_ITERATIONS} vòng / {maxMs / 1000} giây): chiến lược còn sai lệch, nên bớt size cược hoặc số lần raise.
        </p>
      )}
      <div className="row pfl-board" aria-label="Board">{board.map((c) => <Card key={c} c={c} />)}</div>
      <nav className="pfl-path small" aria-label="Đường đi trong cây">
        <button className="link" onClick={() => setPath([0])}>Gốc</button>
        {crumbs.map((c, k) => (
          <span key={k}> › <button className="link" onClick={() => setPath(path.slice(0, k + 2))}>{c}</button></span>
        ))}
      </nav>
      {error && <p className="error small" role="alert">{error}</p>}
      {node.type === 'chance' && <RiverPicker sol={sol} nodeId={nodeId} loading={loading} onPick={enterRiver} />}
      {node.type === 'decision' && (
        <DecisionView sol={sol} nodeId={nodeId} reach={reach[node.player]} selected={selected} setSelected={setSelected}
          onChild={(child) => setPath([...path, child])} />
      )}
    </section>
  );
});

const cardLabel = (c: number) => `${RANKS[rankOf(c)]}${SUIT_SYMBOLS[suitOf(c)]}`;

/** A chance node is worth opening when the river is played (not after an all-in called on the turn). */
const playable = (sol: PostflopSolution, child: number) => {
  const n = sol.nodes[child];
  return n.type === 'decision' || (n.type === 'chance' && sol.nodes[n.children[0]].type === 'decision');
};

function RiverPicker({ sol, nodeId, loading, onPick }: { sol: SolveResponse; nodeId: number; loading: number | null; onPick: (child: number) => void }) {
  const n = sol.nodes[nodeId];
  if (n.type !== 'chance') return null;
  return (
    <>
      <h3>Chọn lá river · pot {fmtBb(sol.pot + n.x[0] + n.x[1])} bb</h3>
      <div className="pfl-rivers" role="group" aria-label="Lá river">
        {n.cards.map((c, k) => (
          <button key={c} type="button" className="pfl-river" onClick={() => onPick(n.children[k])} disabled={loading !== null} aria-label={`River ${cardLabel(c)}`}>
            <Card c={c} />
          </button>
        ))}
      </div>
      {loading !== null && <p className="muted small" role="status">Đang tải chiến lược river…</p>}
    </>
  );
}

function DecisionView({ sol, nodeId, reach, selected, setSelected, onChild }: {
  sol: SolveResponse; nodeId: number; reach: Float64Array; selected: number | null;
  setSelected: (h: number | null) => void; onChild: (child: number) => void;
}) {
  const node = sol.nodes[nodeId];
  if (node.type !== 'decision') return null;
  const pot = sol.pot;
  const freqs = pcts(actionFrequencies(sol, nodeId, reach));
  const mix = classMix(sol, nodeId, reach);
  const colors = actionColors(node.actions);
  const label = (a: PostflopAction) => actionLabel(a, node.x, node.player, pot);
  const sel = selected === null ? null : mix[selected];
  const selClass = selected === null ? null : HAND_CLASSES[selected];
  return (
    <>
      <h3>Lượt {PLAYER[node.player]} · pot {fmtBb(pot + node.x[0] + node.x[1])} bb</h3>
      <div className="row">
        {node.actions.map((a, i) => {
          const content = <><i style={{ background: colors[i] }} /> {label(a)} <b>{freqs[i]}</b></>;
          const cls = 'pfl-act' + (freqs[i] === '0%' ? ' pfl-zero' : '');
          // an action that ends the hand is shown at full strength, not as a disabled button (QA P4-0 D-2)
          if (playable(sol, a.child)) {
            const toRiver = sol.nodes[a.child].type === 'chance';
            return <button key={i} className={cls} onClick={() => onChild(a.child)} title={toRiver ? 'Sang river' : 'Xem nhánh này'}>{content}{toRiver && <span className="muted"> · sang river</span>}</button>;
          }
          const end = sol.nodes[a.child].type === 'chance' ? 'all-in, chia nốt river' : 'kết thúc';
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
