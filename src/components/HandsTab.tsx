// Hand-history analysis tab (ROADMAP phase 7): load PokerStars / GGPoker tournament histories, then score every hero
// preflop decision the models cover by EV loss (lib/hhAnalysis.ts). Lazy chunk; state outlives the tab (moduleStore).
import { useMemo } from 'react';
import { compute } from '../lib/compute';
import { GRADE_LABELS } from '../lib/drill';
import { heroPreflopSpots, parseHandHistories, type ParsedHand, type ParseResult } from '../lib/handHistory';
import { analyzeSpot, SITUATION_LABELS, summarize, type HhResult, type HhSolvers } from '../lib/hhAnalysis';
import type { PreflopSolution } from '../lib/preflopService';
import type { StudySolution } from '../lib/worker';
import { Card } from './Card';
import { moduleStore } from './moduleStore';

/** Total size of the files read at once (a month of hands is a few MB). */
export const HH_MAX_BYTES = 20 * 1024 * 1024;
const SHOWN_ERRORS = 5;

type Sort = 'hand' | 'loss';
const store = moduleStore({
  text: '',
  parsed: null as ParseResult | null,
  results: [] as HhResult[],
  progress: null as { done: number; total: number } | null,
  err: '',
  onlyErrors: false,
  hideUncovered: false,
  sort: 'hand' as Sort,
});
let abort: AbortController | null = null;

const solversFor = (signal: AbortSignal): HhSolvers => ({
  pushFold: async (game, node) => (await compute<StudySolution>({ kind: 'study', games: [game], node }, { signal }))[0],
  preflop: (game, opener) => compute<PreflopSolution>({ kind: 'preflop', game, opener }, { signal }),
});

function load(text: string) {
  abort?.abort();
  const parsed = text.trim() ? parseHandHistories(text) : null;
  store.set({ text, parsed, results: [], progress: null, err: parsed && !parsed.hands.length && !parsed.errors.length ? 'Không tìm thấy hand PokerStars / GGPoker nào trong nội dung này' : '' });
}

async function readFiles(files: FileList | null) {
  if (!files?.length) return;
  const total = [...files].reduce((s, f) => s + f.size, 0);
  if (total > HH_MAX_BYTES) { store.set({ err: `Tối đa ${HH_MAX_BYTES / 1024 / 1024} MB mỗi lần (đang chọn ${(total / 1024 / 1024).toFixed(1)} MB)` }); return; }
  try {
    load((await Promise.all([...files].map((f) => f.text()))).join('\n\n'));
  } catch (e) { store.set({ err: `Không đọc được file: ${(e as Error).message}` }); }
}

async function analyze(hands: ParsedHand[]) {
  abort?.abort();
  const ctl = new AbortController();
  abort = ctl;
  const work = hands.flatMap((hand) => heroPreflopSpots(hand).map((spot) => ({ hand, spot })));
  const results: HhResult[] = [];
  store.set({ results, progress: { done: 0, total: work.length }, err: '' });
  const solvers = solversFor(ctl.signal);
  try {
    for (const { hand, spot } of work) {
      results.push(await analyzeSpot(hand, spot, solvers));
      if (ctl.signal.aborted) return;
      store.set({ results: [...results], progress: { done: results.length, total: work.length } });
    }
  } catch (e) {
    if (!ctl.signal.aborted) store.set({ err: (e as Error).message });
  } finally {
    if (abort === ctl) { abort = null; store.set({ progress: null }); }
  }
}

const bb = (x: number) => (Math.round(x * 100) / 100).toFixed(2);

function Summary({ results }: { results: HhResult[] }) {
  const s = summarize(results.map((r) => r.result));
  return (
    <p className="hh-summary">
      Đã chấm <b>{s.scored}</b> / {s.decisions} quyết định · tổng EV mất <b>{bb(s.totalLossBb)}bb</b>
      {s.scored > 0 && <> · trung bình {bb(s.totalLossBb / s.scored)}bb</>}
      <span className="hh-grades">
        {(Object.keys(s.byGrade) as (keyof typeof s.byGrade)[]).map((g) => <span key={g} className={`dr-grade dr-g-${g}`}>{GRADE_LABELS[g]} {s.byGrade[g]}</span>)}
      </span>
    </p>
  );
}

function Row({ r }: { r: HhResult }) {
  const { hand, spot, plan, result } = r;
  const scored = !('model' in result);
  return (
    <tr className={scored ? '' : 'hh-uncovered'}>
      <td><span className="hh-id">#{hand.handId}</span>{hand.date && <div className="muted small">{hand.date}</div>}</td>
      <td>{spot.position}<div className="muted small">{spot.players} người</div></td>
      <td className="hh-cards">{spot.heroCards.map((c) => <Card key={c} c={c} />)}</td>
      <td>{bb(spot.stackBb)}bb</td>
      <td>{plan.model ? SITUATION_LABELS[plan.situation] : '—'}</td>
      {scored ? (
        <>
          <td>{result.chosen}</td>
          <td>{result.best}{result.freqChosen > 0.05 && result.freqChosen < 0.95 && <div className="muted small">lời giải chọn {result.chosen} {Math.round(result.freqChosen * 100)}%</div>}</td>
          <td className="num">{bb(result.lossBb)}</td>
          <td><span className={`dr-grade dr-g-${result.grade}`}>{GRADE_LABELS[result.grade]}</span></td>
          <td className="small">{plan.model === 'pushfold' ? 'Push/fold, stack thật' : 'Preflop 15–60bb'}{result.notes.map((n) => <div key={n} className="muted">{n}</div>)}</td>
        </>
      ) : (
        <td colSpan={5} className="muted small">Chưa chấm: {result.reason}</td>
      )}
    </tr>
  );
}

export function HandsTab() {
  const { text, parsed, results, progress, err, onlyErrors, hideUncovered, sort } = store.use();
  const decisions = useMemo(() => parsed?.hands.reduce((s, h) => s + heroPreflopSpots(h).length, 0) ?? 0, [parsed]);
  const shown = useMemo(() => {
    let rs = results;
    if (hideUncovered || onlyErrors) rs = rs.filter((r) => !('model' in r.result));
    if (onlyErrors) rs = rs.filter((r) => !('model' in r.result) && r.result.grade !== 'best' && r.result.grade !== 'correct');
    const loss = (r: HhResult) => ('model' in r.result ? -1 : r.result.lossBb);
    if (sort === 'loss') rs = [...rs].sort((a, b) => loss(b) - loss(a));
    return rs;
  }, [results, onlyErrors, hideUncovered, sort]);

  return (
    <div>
      <div className="panel">
        <h2>Phân tích lịch sử hand</h2>
        <p className="muted small">
          Tải file lịch sử hand giải đấu của PokerStars hoặc GGPoker (tiếng Anh, No-Limit Hold&apos;em). Mỗi quyết định preflop của bạn
          được so với lời giải gần nhất và chấm theo EV mất. File chỉ được đọc trên máy bạn, không gửi lên đâu cả.
        </p>
        <div className="row">
          <label className="hh-file">Chọn file .txt <input type="file" accept=".txt,text/plain" multiple onChange={(e) => { void readFiles(e.target.files); e.target.value = ''; }} /></label>
          <span className="muted small">hoặc dán nội dung vào ô dưới</span>
        </div>
        <textarea className="hh-paste" aria-label="Nội dung lịch sử hand" rows={6} value={text} spellCheck={false}
          placeholder="PokerStars Hand #…  /  Poker Hand #TM…" onChange={(e) => load(e.target.value)} />
        {err && <p className="error" role="alert">{err}</p>}
        {parsed && (parsed.hands.length > 0 || parsed.errors.length > 0) && (
          <div className="small">
            <p>
              Đọc được <b>{parsed.hands.length}</b> hand · <b>{decisions}</b> quyết định preflop của bạn
              {parsed.duplicates > 0 && <> · bỏ {parsed.duplicates} hand trùng</>}
              {parsed.errors.length > 0 && <> · <span className="warn">{parsed.errors.length} hand không đọc được</span></>}
            </p>
            {parsed.errors.length > 0 && (
              <ul className="muted">
                {parsed.errors.slice(0, SHOWN_ERRORS).map((e) => <li key={e.index}>Hand {e.handId ? `#${e.handId}` : e.index + 1}: {e.message}</li>)}
                {parsed.errors.length > SHOWN_ERRORS && <li>… và {parsed.errors.length - SHOWN_ERRORS} hand khác</li>}
              </ul>
            )}
          </div>
        )}
        <div className="row">
          <button type="button" className="primary" disabled={!decisions || progress !== null} onClick={() => void analyze(parsed!.hands)}>
            Phân tích {decisions || ''} quyết định
          </button>
          {progress && (
            <>
              <span className="muted small" role="status">Đang giải {progress.done} / {progress.total}…</span>
              <button type="button" onClick={() => abort?.abort()}>Dừng</button>
            </>
          )}
        </div>
      </div>

      {results.length > 0 && (
        <div className="panel">
          <Summary results={results} />
          <div className="row small">
            <label><input type="checkbox" checked={onlyErrors} onChange={(e) => store.set({ onlyErrors: e.target.checked })} /> Chỉ hiện lỗi (Inaccuracy trở lên)</label>
            <label><input type="checkbox" checked={hideUncovered} onChange={(e) => store.set({ hideUncovered: e.target.checked })} /> Ẩn quyết định chưa chấm</label>
            <label>Sắp xếp <select value={sort} onChange={(e) => store.set({ sort: e.target.value as Sort })}>
              <option value="hand">theo thứ tự hand</option>
              <option value="loss">EV mất nhiều nhất</option>
            </select></label>
          </div>
          <div className="hh-table-wrap">
            <table className="hh-table">
              <thead>
                <tr><th>Hand</th><th>Vị trí</th><th>Bài</th><th>Stack</th><th>Tình huống</th><th>Bạn chơi</th><th>Nên chơi</th><th>EV mất (bb)</th><th>Đánh giá</th><th>Mô hình</th></tr>
              </thead>
              <tbody>{shown.map((r) => <Row key={`${r.hand.site}:${r.hand.handId}:${r.spot.raisesBefore}:${r.spot.limpsBefore}`} r={r} />)}</tbody>
            </table>
          </div>
          <p className="muted small">
            Gần đúng, không phải GTO chính xác: chipEV (lịch sử hand không có bảng trả thưởng nên chưa tính ICM / bounty). Push/fold dùng stack thật của bàn;
            preflop 15–60bb dùng lời giải tính sẵn với mọi stack bằng nhau, cỡ open và ante gần nhất (ghi rõ ở cột Mô hình). Pot có limp, có người call open,
            3-bet trở lên và stack sâu hơn 70bb chưa được chấm.
          </p>
        </div>
      )}
    </div>
  );
}
