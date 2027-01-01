// Hand-history analysis tab (ROADMAP phase 7): load PokerStars / GGPoker tournament histories, then score every hero
// preflop decision the models cover by EV loss (lib/hhAnalysis.ts). Lazy chunk; state outlives the tab (moduleStore).
import './hands.css';
import { memo, useMemo } from 'react';
import { compute } from '../lib/compute';
import { GRADES, GRADE_LABELS } from '../lib/drill';
import { heroPreflopSpots, parseHandHistories, type HeroPreflopSpot, type ParsedHand, type ParseResult } from '../lib/handHistory';
import { actionText, analyzeSpot, situationLabel, summarize, type HhResult, type HhSolvers } from '../lib/hhAnalysis';
import type { PreflopSolution } from '../lib/preflopService';
import type { StudySolution } from '../lib/worker';
import { GradeBadge } from './GradeBadge';
import { Card } from './Card';
import { moduleStore } from './moduleStore';
import { openInStudy } from './studyLink';
import { useTournamentSettings } from './TournamentSettings';
import { HAND_CLASSES } from '../lib/hands';
import { fmtEvBb, preflopGameFromSettings, studyChoice } from '../lib/preflopStudy';

/** Total size of the files read at once (a month of hands is a few MB). */
export const HH_MAX_BYTES = 20 * 1024 * 1024;
const SHOWN_ERRORS = 5;
/** Rows drawn at once (a month of hands is thousands of decisions): sort / filter to see the rest. */
const MAX_ROWS = 300;
/** Results are published to the store (and the table re-rendered) at most this often while a run goes on. */
const PUBLISH_MS = 200;
/** Parse errors that only mean "not a hand this tab analyses" (cash, other games): counted as skipped, not as failures. */
const SKIPPED = /^(Không phải hand giải đấu|Chỉ hỗ trợ Hold'em No Limit)/;
const EXPORT_HINT = 'Lấy file: PokerStars lưu sẵn trong thư mục HandHistory của máy (Cài đặt → Lịch sử hand); GGPoker tải trong PokerCraft. Dùng bản tiếng Anh.';

type Sort = 'hand' | 'loss';
interface Work { hand: ParsedHand; spot: HeroPreflopSpot }
const store = moduleStore({
  text: '',
  files: '',
  parsed: null as ParseResult | null,
  results: [] as HhResult[],
  total: 0,
  running: false,
  editing: true,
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

const workOf = (hands: ParsedHand[]): Work[] => hands.flatMap((hand) => heroPreflopSpots(hand).map((spot) => ({ hand, spot })));

function load(text: string, files = '') {
  abort?.abort();
  const parsed = text.trim() ? parseHandHistories(text) : null;
  store.set({ text, files, parsed, results: [], total: 0, running: false, editing: true, err: '' });
}

async function readFiles(list: FileList | null) {
  if (!list?.length) return;
  const files = [...list];
  const total = files.reduce((s, f) => s + f.size, 0);
  if (total > HH_MAX_BYTES) { store.set({ err: `Tối đa ${HH_MAX_BYTES / 1024 / 1024} MB mỗi lần (đang chọn ${(total / 1024 / 1024).toFixed(1)} MB)` }); return; }
  try {
    load((await Promise.all(files.map((f) => f.text()))).join('\n\n'), files.map((f) => f.name).join(', '));
  } catch (e) { store.set({ err: `Không đọc được file: ${(e as Error).message}` }); }
}

/** Analyses the decisions from `results.length` on (empty: a fresh run; else: resume after Dừng). */
async function analyze(hands: ParsedHand[], fresh: boolean) {
  abort?.abort();
  const ctl = new AbortController();
  abort = ctl;
  const work = workOf(hands);
  const results = fresh ? [] : store.get().results.slice(0, work.length);
  store.set({ results: [...results], total: work.length, running: true, editing: false, err: '' });
  const solvers = solversFor(ctl.signal);
  // Throttled: one table render per result is quadratic for a big upload. Yielding a task between batches also keeps
  // the page (and Dừng) responsive through runs of not-covered decisions, which resolve without a worker round trip.
  let published = Date.now();
  const publish = () => { published = Date.now(); store.set({ results: [...results] }); };
  try {
    for (const { hand, spot } of work.slice(results.length)) {
      const r = await analyzeSpot(hand, spot, solvers);
      if (ctl.signal.aborted) return;
      results.push(r);
      if (Date.now() - published >= PUBLISH_MS) {
        publish();
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (ctl.signal.aborted) return;
      }
    }
    publish();
  } catch (e) {
    if (!ctl.signal.aborted) store.set({ results: [...results], err: (e as Error).message });
  } finally {
    if (abort === ctl) {
      abort = null;
      store.set({ running: false });
    }
  }
}

const bb = (x: number) => (Math.round(x * 100) / 100).toFixed(2);

function Summary({ results, total, running }: { results: HhResult[]; total: number; running: boolean }) {
  const s = summarize(results.map((r) => r.result));
  const grades = GRADES.filter((g) => s.byGrade[g] > 0);
  return (
    <div className="hh-summary">
      <p className="hh-headline">EV mất <b>{bb(s.totalLossBb)}bb</b>{s.scored > 0 && <span className="muted"> · trung bình {bb(s.totalLossBb / s.scored)}bb mỗi quyết định</span>}</p>
      <p className="small">
        Đã chấm {s.scored} quyết định · {s.decisions - s.scored} chưa chấm được
        {results.length < total && <> · <span className="warn">{running ? 'đang giải' : 'đã dừng ở'} {results.length} / {total}</span></>}
        {grades.length > 0 && <span className="hh-grades">{grades.map((g) => <GradeBadge key={g} grade={g}>{s.byGrade[g]}</GradeBadge>)}</span>}
      </p>
    </div>
  );
}

/** Every option of the solution with this hand, and the way into Study when the settings are the same game. */
function Why({ r: { plan, result } }: { r: HhResult }) {
  const settings = useTournamentSettings();
  if (plan.model !== 'preflop' || 'model' in result || !result.options) return null;
  const choice = studyChoice(plan, preflopGameFromSettings(settings, plan.game.stackBb));
  return (
    <details className="hh-why">
      <summary>Các lựa chọn với {HAND_CLASSES[plan.cls].label}</summary>
      <p className="muted">Tần suất của lời giải và EV so với {plan.node.kind === 'vsLimp' ? 'check' : 'fold'}:</p>
      <ul>{result.options.map((o) => <li key={o.label}><b>{o.label}</b>: {Number.isFinite(o.freq) && <>{Math.round(o.freq * 100)}%, </>}{fmtEvBb(o.ev)}</li>)}</ul>
      {choice ? <button type="button" className="link" onClick={() => openInStudy({ model: 'chipEV', cls: plan.cls, choice })}>Mở range trong Tra cứu</button>
        : <span className="muted">{plan.game.stacks ? 'Giải bằng stack thật của bàn này nên không có sẵn trong Tra cứu.' : 'Muốn xem cả range trong Tra cứu: đổi Thiết lập giải cho giống bàn này (số người, ante, cỡ open).'}</span>}
    </details>
  );
}

const Row = memo(function Row({ r }: { r: HhResult }) {
  const { hand, spot, plan, result } = r;
  const scored = !('model' in result);
  return (
    <tr className={scored ? '' : 'hh-uncovered'}>
      <td data-label="Hand"><span className="hh-id">#{hand.handId}</span>{hand.date && <span className="muted small hh-date">{hand.date}</span>}</td>
      <td data-label="Vị trí">{spot.position} <span className="muted small">· {spot.players} người · {bb(spot.stackBb)}bb</span></td>
      <td data-label="Bài" className="hh-cards">{spot.heroCards.map((c) => <Card key={c} c={c} />)}</td>
      <td data-label="Tình huống">{situationLabel(spot)}</td>
      {scored ? (
        <>
          <td data-label="Bạn chơi" className={result.grade !== 'best' && result.grade !== 'correct' ? 'hh-wrong' : ''}>{result.chosen}</td>
          <td data-label="Nên chơi">{result.best}{result.freqChosen > 0.05 && result.freqChosen < 0.95 && <span className="muted small hh-mix">lời giải chọn {result.chosen} {Math.round(result.freqChosen * 100)}%</span>}</td>
          <td data-label="EV mất" className={`num${result.lossBb > 0.005 ? '' : ' muted'}`}>{bb(result.lossBb)}bb</td>
          <td data-label="Đánh giá"><GradeBadge grade={result.grade} /></td>
          <td data-label="Mô hình" className="small"><span>{plan.model && plan.modelLabel}</span>{result.notes.map((n) => <span key={n} className="muted hh-note">{n}</span>)}<Why r={r} /></td>
        </>
      ) : (
        <>
          <td data-label="Bạn chơi">{actionText(spot)}</td>
          <td colSpan={4} data-label="Chưa chấm" className="muted small">{result.reason}</td>
        </>
      )}
    </tr>
  );
});

export function HandsTab() {
  const { text, files, parsed, results, total, running, editing, err, onlyErrors, hideUncovered, sort } = store.use();
  const decisions = useMemo(() => (parsed ? workOf(parsed.hands).length : 0), [parsed]);
  const skipped = parsed?.errors.filter((e) => SKIPPED.test(e.message)).length ?? 0;
  const failed = parsed?.errors.filter((e) => !SKIPPED.test(e.message)) ?? [];
  const shown = useMemo(() => {
    let rs = results;
    if (hideUncovered || onlyErrors) rs = rs.filter((r) => !('model' in r.result));
    if (onlyErrors) rs = rs.filter((r) => !('model' in r.result) && r.result.grade !== 'best' && r.result.grade !== 'correct');
    const loss = (r: HhResult) => ('model' in r.result ? -1 : r.result.lossBb);
    if (sort === 'loss') rs = [...rs].sort((a, b) => loss(b) - loss(a));
    return rs;
  }, [results, onlyErrors, hideUncovered, sort]);
  const nothing = parsed !== null && !parsed.hands.length;
  const start = (fresh: boolean) => { if (parsed) void analyze(parsed.hands, fresh); };

  return (
    <div>
      <div className="panel">
        <h2>Phân tích lịch sử hand</h2>
        {editing || !parsed ? (
          <>
            <p className="muted small">
              Tải file lịch sử hand giải đấu của PokerStars hoặc GGPoker (tiếng Anh, No-Limit Hold&apos;em). Mỗi quyết định preflop của bạn
              được so với lời giải gần nhất và chấm theo EV mất. File chỉ được đọc trên máy bạn, không gửi đi đâu.
            </p>
            <div className="row">
              <label className="hh-file">Chọn file .txt <input type="file" accept=".txt,text/plain" multiple onChange={(e) => { void readFiles(e.target.files); e.target.value = ''; }} /></label>
              <span className="muted small">{files ? `Đã tải: ${files}` : 'hoặc dán nội dung vào ô dưới'}</span>
            </div>
            <textarea className="hh-paste" aria-label="Nội dung lịch sử hand" rows={6} value={text} spellCheck={false}
              placeholder="PokerStars Hand #…  /  Poker Hand #TM…" onChange={(e) => load(e.target.value)} />
          </>
        ) : (
          <p className="row small">
            <span>{files || 'Nội dung đã dán'} · {parsed.hands.length} hand</span>
            <button type="button" className="link" onClick={() => store.set({ editing: true })}>Đổi file / nội dung</button>
          </p>
        )}
        {err && <p className="error" role="alert">{err}</p>}
        {nothing && (
          <p className="warn small">
            {skipped ? `Không có hand giải đấu No-Limit Hold'em nào (bỏ qua ${skipped} hand cash / game khác).` : 'Không tìm thấy hand PokerStars / GGPoker nào trong nội dung này.'} {EXPORT_HINT}
          </p>
        )}
        {parsed && parsed.hands.length > 0 && (
          <div className="small">
            <p>
              Đọc được <b>{parsed.hands.length}</b> hand · <b>{decisions}</b> quyết định preflop của bạn
              {parsed.duplicates > 0 && <span className="muted"> · bỏ {parsed.duplicates} hand trùng</span>}
              {skipped > 0 && <span className="muted"> · bỏ qua {skipped} hand cash / game khác</span>}
              {failed.length > 0 && <> · <span className="warn">{failed.length} hand không đọc được</span></>}
            </p>
            {failed.length > 0 && (
              <ul className="muted">
                {failed.slice(0, SHOWN_ERRORS).map((e) => <li key={e.index}>Hand {e.handId ? `#${e.handId}` : e.index + 1}: {e.message}</li>)}
                {failed.length > SHOWN_ERRORS && <li>… và {failed.length - SHOWN_ERRORS} hand khác</li>}
              </ul>
            )}
          </div>
        )}
        <div className="row">
          {running ? (
            <>
              <progress className="hh-progress" max={total} value={results.length} aria-label="Tiến độ phân tích" />
              <span className="muted small" role="status">Đang giải {results.length} / {total}…</span>
              <button type="button" className="hh-stop" onClick={() => abort?.abort()}>Dừng</button>
            </>
          ) : results.length > 0 && results.length < total ? (
            <>
              <button type="button" className="primary" onClick={() => start(false)}>Tiếp tục ({results.length} / {total})</button>
              <button type="button" onClick={() => start(true)}>Phân tích lại từ đầu</button>
            </>
          ) : (
            <button type="button" className="primary" disabled={!decisions} onClick={() => start(true)}>
              {decisions ? `Phân tích ${decisions} quyết định` : 'Phân tích'}
            </button>
          )}
          {!decisions && !running && <span className="muted small">Tải file hoặc dán hand để bắt đầu</span>}
        </div>
      </div>

      {results.length > 0 && (
        <div className="panel">
          <Summary results={results} total={total} running={running} />
          <div className="row small hh-filters">
            <label><input type="checkbox" checked={onlyErrors} onChange={(e) => store.set({ onlyErrors: e.target.checked })} /> Chỉ hiện sai sót ({GRADE_LABELS.inaccuracy} trở lên)</label>
            <label><input type="checkbox" checked={hideUncovered} onChange={(e) => store.set({ hideUncovered: e.target.checked })} /> Ẩn quyết định chưa chấm</label>
            <label>Sắp xếp <select value={sort} onChange={(e) => store.set({ sort: e.target.value as Sort })}>
              <option value="hand">theo thứ tự hand</option>
              <option value="loss">EV mất nhiều nhất</option>
            </select></label>
          </div>
          <div className="hh-table-wrap">
            <table className="hh-table">
              <thead>
                <tr><th>Hand</th><th>Vị trí</th><th>Bài</th><th>Tình huống</th><th>Bạn chơi</th><th>Nên chơi</th><th>EV mất</th><th>Đánh giá</th><th>Mô hình</th></tr>
              </thead>
              <tbody>{shown.slice(0, MAX_ROWS).map((r) => <Row key={`${r.hand.site}:${r.hand.handId}:${r.spot.raisesBefore}:${r.spot.limpsBefore}`} r={r} />)}</tbody>
            </table>
            {!shown.length && <p className="muted small">Không có quyết định nào khớp bộ lọc.</p>}
            {shown.length > MAX_ROWS && <p className="muted small">Đang hiện {MAX_ROWS} / {shown.length} dòng: dùng bộ lọc hoặc sắp xếp theo EV mất để xem các lỗi lớn nhất.</p>}
          </div>
          <p className="muted small">
            Kết quả gần đúng, không phải GTO chính xác. Chấm theo chipEV vì lịch sử hand không có bảng trả thưởng (chưa tính ICM, bounty). Dưới 13bb dùng push/fold
            với stack thật của bàn; từ 13bb dùng lời giải preflop tính sẵn (mọi stack bằng nhau, cỡ open và ante gần nhất, xem cột Mô hình), rồi chỗ nào bị tính là lỗi
            thì giải lại bằng stack thật. Quyết định đã được chấm đúng thì không giải lại, nên lỗi chỉ lộ ra với stack thật có thể bị sót. Chưa chấm: pot có limp
            (trừ SB limp và BB sau SB limp), từ hai người call open trở lên, call hoặc 4-bet nhỏ sau một 3-bet của người khác, gặp 4-bet trở lên, 3-bet và 4-bet cỡ quá khác lời giải, stack trên 70bb.
          </p>
        </div>
      )}
    </div>
  );
}
