// Hand-history analysis tab (ROADMAP phase 7): load PokerStars / GGPoker tournament histories, then score every hero
// preflop decision the models cover by EV loss (lib/hhAnalysis.ts). Lazy chunk; state outlives the tab (moduleStore).
import './hands.css';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { compute } from '../lib/compute';
import { GRADES, GRADE_LABELS } from '../lib/drill';
import { heroPreflopSpots, parseHandHistories, type HeroPreflopSpot, type ParsedHand, type ParseResult } from '../lib/handHistory';
import { actionText, analyzeSpot, situationLabel, summarize, type HhResult, type HhSolvers } from '../lib/hhAnalysis';
import { type HhSetup, isBountyHand, levelsOf, setupErrors } from '../lib/hhSetup';
import { paidCount, type TournamentSettings } from '../lib/tournament';
import { fmtInt } from '../lib/format';
import type { PreflopSolution } from '../lib/preflopService';
import type { StudySolution } from '../lib/worker';
import { GradeBadge } from './GradeBadge';
import { Card } from './Card';
import { moduleStore } from './moduleStore';
import { Num } from './Num';
import { go } from './places';
import { addReal } from './realHandsRun';
import { SAMPLE_HANDS, SAMPLE_NAME } from '../lib/sampleHands';
import { openInStudy } from './studyLink';
import { useOpenSettings, useTournamentSettings } from './TournamentSettings';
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
/** What the decisions are scored with: chips, chips with the bounties, or ICM (with the bounties in a bounty event). */
type Model = 'chip' | 'bounty' | 'icm';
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
  /** How to score (B-100). `left` null: the players left of the settings; `event`: one tournament of the file ('' all). */
  model: 'chip' as Model,
  left: null as number | null,
  fromBb: 0,
  event: '',
  /** The setup of the shown results, kept for "Tiếp tục"; its text says what they were scored with. */
  used: undefined as HhSetup | undefined,
});
let abort: AbortController | null = null;

const solversFor = (signal: AbortSignal): HhSolvers => ({
  pushFold: async (game, node) => (await compute<StudySolution>({ kind: 'study', games: [game], node }, { signal }))[0],
  preflop: (game, opener, icm) => compute<PreflopSolution>({ kind: 'preflop', game, opener, ...(icm ? { icm, lean: true } : {}) }, { signal }),
});

const workOf = (hands: ParsedHand[]): Work[] => hands.flatMap((hand) => heroPreflopSpots(hand).map((spot) => ({ hand, spot })));

function load(text: string, files = '') {
  abort?.abort();
  const parsed = text.trim() ? parseHandHistories(text) : null;
  store.set({ text, files, parsed, results: [], total: 0, running: false, editing: true, err: '', fromBb: 0, event: '' });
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
async function analyze(hands: ParsedHand[], fresh: boolean, setup: HhSetup | undefined) {
  abort?.abort();
  const ctl = new AbortController();
  abort = ctl;
  const work = workOf(hands);
  const results = fresh ? [] : store.get().results.slice(0, work.length);
  const used = fresh ? setup : store.get().used;
  store.set({ results: [...results], total: work.length, running: true, editing: false, err: '', used });
  const solvers = solversFor(ctl.signal);
  // Throttled: one table render per result is quadratic for a big upload. Yielding a task between batches also keeps
  // the page (and Dừng) responsive through runs of not-covered decisions, which resolve without a worker round trip.
  let published = Date.now();
  const publish = () => { published = Date.now(); store.set({ results: [...results] }); };
  try {
    for (const { hand, spot } of work.slice(results.length)) {
      const r = await analyzeSpot(hand, spot, solvers, used);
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
  const head = useRef<HTMLParagraphElement>(null);
  // The button that started it is gone: the focus goes to the result.
  useEffect(() => { if (!running && document.activeElement === document.body) head.current?.focus({ preventScroll: true }); }, [running]);
  const grades = GRADES.filter((g) => s.byGrade[g] > 0);
  return (
    <div className="hh-summary">
      <p className="hh-headline" tabIndex={-1} ref={head}>EV mất <b>{bb(s.totalLossBb)}bb</b>{s.scored > 0 && <span className="muted"> · trung bình {bb(s.totalLossBb / s.scored)}bb mỗi quyết định</span>}</p>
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

/** How to score the hands: what a history does not say (payouts, players left), once for all of them (B-100). */
function Scoring({ hands, settings, model }: { hands: ParsedHand[]; settings: TournamentSettings; model: Model }) {
  const { left, fromBb, running } = store.use(), openSettings = useOpenSettings();
  const bounty = hands.some(isBountyHand), levels = useMemo(() => levelsOf(hands), [hands]);
  return (
    <div className="hh-scoring small">
      <div className="row">
        <label>Chấm theo{' '}
          <select value={model} disabled={running} onChange={(e) => store.set({ model: e.target.value as Model })}>
            <option value="chip">chip (nhanh nhất)</option>
            {bounty && <option value="bounty">chip và bounty</option>}
            <option value="icm">{bounty ? 'ICM và bounty' : 'ICM'}</option>
          </select>
        </label>
        {model !== 'chip' && (
          <label>Còn lại{' '}
            <Num className="num-input" min={2} max={settings.fieldSize} disabled={running} value={left ?? settings.playersLeft} onValue={(x) => store.set({ left: x })} />{' '}/ {fmtInt(settings.fieldSize)} người
          </label>
        )}
        {model !== 'chip' && levels.length > 1 && (
          <label>Áp dụng từ{' '}
            <select value={fromBb} disabled={running} onChange={(e) => store.set({ fromBb: +e.target.value })}>
              <option value={0}>mọi hand</option>
              {levels.slice(1).map((l) => <option key={l.bb} value={l.bb}>{l.label}</option>)}
            </select>
          </label>
        )}
      </div>
      {model === 'chip' ? <p className="muted">Gần tiền hoặc vào bàn cuối nên chấm theo ICM: ở đó call và all-in phải chặt hơn so với tính chip.</p> : (
        <p className="muted">
          File không ghi số người còn lại và bảng trả thưởng, nên bạn nhập số người lúc đó; {fmtInt(paidCount(settings))} giải được trả và stack trung bình {settings.avgStackBb}bb lấy từ{' '}
          <button type="button" className="link" disabled={running} onClick={() => openSettings()}>Thiết lập giải</button>. Stack và ante lấy từ từng hand
          {bounty && '; bounty cũng vậy nếu file có ghi, còn không thì dùng mức trung bình của giai đoạn'}. Hand trước level bạn chọn vẫn chấm theo chip. Mỗi quyết định giải lại mất vài giây.
        </p>
      )}
    </div>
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
          <td data-label="EV mất" className={`num${result.lossBb > 0.005 ? '' : ' muted'}`}>{bb(result.lossBb)}bb{result.icm && <span className="muted small hh-mix">theo ICM</span>}</td>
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

/** The app's own hands, scored at once: what a visitor without a file gets to see. */
function trySample() {
  load(SAMPLE_HANDS, SAMPLE_NAME);
  store.set({ model: 'chip', onlyErrors: false, hideUncovered: false, sort: 'hand' });
  void analyze(store.get().parsed!.hands, true, undefined);
}

/** Puts the scored decisions into the training plan: only when asked, since an account keeps them off this device. */
function ToPlan({ results, uid }: { results: HhResult[]; uid: string }) {
  const [state, setState] = useState<{ of: HhResult[]; n?: number; err?: string } | null>(null), cur = state?.of === results ? state : null;
  const save = () => {
    setState({ of: results });
    addReal(uid, results).then((n) => setState({ of: results, n }), (e: Error) => setState({ of: results, err: e.message }));
  };
  if (cur?.n !== undefined) return <p className="small" role="status" tabIndex={-1} ref={(el) => el?.focus({ preventScroll: true })}>Đã đưa {cur.n} quyết định vào <button type="button" className="link" onClick={() => go('plan')}>Kế hoạch luyện</button>: lỗi hay lặp lại sẽ thành bài luyện.</p>;
  return (
    <div className="hh-plan">
      <button type="button" disabled={!!cur && !cur.err} onClick={save}>Đưa vào Kế hoạch luyện</button>
      <span className="muted small">{uid ? 'Lưu vào tài khoản của bạn' : 'Lưu trong trình duyệt này'}: bài của bạn, vị trí, lựa chọn và điểm. Không lưu file và tên đối thủ.</span>
      {cur?.err && <p className="error small" role="alert">{cur.err}</p>}
    </div>
  );
}

export function HandsTab({ uid = '' }: { uid?: string }) {
  const { text, files, parsed, results, total, running, editing, err, onlyErrors, hideUncovered, sort, model: picked, left, fromBb, event, used } = store.use();
  const settings = useTournamentSettings();
  const events = useMemo(() => [...new Map((parsed?.hands ?? []).map((h) => [h.tournamentId, h.tournamentName])).entries()], [parsed]);
  const hands = useMemo(() => (parsed?.hands ?? []).filter((h) => !event || h.tournamentId === event), [parsed, event]);
  const model: Model = picked === 'bounty' && !hands.some(isBountyHand) ? 'chip' : picked;
  const setup: HhSetup | undefined = model === 'chip' ? undefined : { settings, playersLeft: left ?? settings.playersLeft, icm: model === 'icm', fromBb };
  const wrong = setup ? setupErrors(setup) : [];
  const decisions = useMemo(() => workOf(hands).length, [hands]);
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
  const start = (fresh: boolean) => { if (parsed) void analyze(hands, fresh, setup); };

  return (
    <div>
      <div className="panel">
        <h2>Phân tích lịch sử hand</h2>
        {editing || !parsed ? (
          <>
            <p className="muted small">
              Tải hand giải đấu bạn đã chơi: app chấm từng quyết định preflop và chỉ ra chỗ mất nhiều EV nhất. Nhận file tiếng Anh của PokerStars và
              GGPoker, No-Limit Hold&apos;em. File chỉ được đọc trên máy bạn, không gửi đi đâu; chỉ khi bạn bấm Đưa vào Kế hoạch luyện thì điểm mới được lưu.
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
        {decisions > 0 && (
          <>
            {events.length > 1 && (
              <p className="small"><label>Giải{' '}
                <select value={event} disabled={running} onChange={(e) => { store.set({ event: e.target.value, fromBb: 0, results: [], total: 0 }); }}>
                  <option value="">tất cả ({events.length} giải)</option>
                  {events.map(([id, name]) => <option key={id} value={id}>#{id}{name ? ` · ${name}` : ''}</option>)}
                </select>
              </label></p>
            )}
            <Scoring hands={hands} settings={settings} model={model} />
            {wrong.length > 0 && <p className="warn small" role="alert">{wrong[0]}</p>}
          </>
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
              <button type="button" disabled={wrong.length > 0} onClick={() => start(true)}>Phân tích lại từ đầu</button>
            </>
          ) : decisions > 0 && (
            <button type="button" className={results.length ? undefined : 'primary'} disabled={wrong.length > 0} onClick={() => start(true)}>{results.length ? 'Phân tích lại' : `Phân tích ${decisions} quyết định`}</button>
          )}
          {!decisions && !running && <><span className="muted small">Chưa có file?</span> <button type="button" onClick={trySample}>Xem thử 3 hand mẫu</button></>}
        </div>
      </div>

      {results.length > 0 && (
        <div className="panel">
          <Summary results={results} total={total} running={running} />
          {files === SAMPLE_NAME && !running && <p>Hand đầu fold quá chặt, hand cuối call quá rộng: hai lỗi hay gặp khi stack ngắn. <button type="button" onClick={() => load('')}>Dùng hand của bạn</button></p>}
          {used ? <p className="small">Chấm theo <b>{used.icm ? (results.some((r) => isBountyHand(r.hand)) ? 'ICM và bounty' : 'ICM') : 'chip và bounty'}</b>, còn {fmtInt(used.playersLeft)}/{fmtInt(used.settings.fieldSize)} người{used.fromBb > 0 && `, từ big blind ${fmtInt(used.fromBb)}`}.{used.icm && ' EV mất ở các quyết định này tính bằng bb tương đương: phần tiền mất đổi ra chip của bạn.'}</p> : <p className="small muted">Chấm theo chip: chưa tính tiền thưởng (ICM) và bounty.</p>}
          {!running && files !== SAMPLE_NAME && results.some((r) => 'grade' in r.result) && <ToPlan results={results} uid={uid} />}
          <div className="row small hh-filters">
            <label><input type="checkbox" checked={onlyErrors} onChange={(e) => store.set({ onlyErrors: e.target.checked })} /> Chỉ hiện sai sót ({GRADE_LABELS.inaccuracy} trở lên)</label>
            <label><input type="checkbox" checked={hideUncovered} onChange={(e) => store.set({ hideUncovered: e.target.checked })} /> Ẩn quyết định chưa chấm</label>
            <label>Sắp xếp <select value={sort} onChange={(e) => store.set({ sort: e.target.value as Sort })}>
              <option value="hand">theo thứ tự hand</option>
              <option value="loss">EV mất nhiều nhất</option>
            </select></label>
          </div>
          <div className="hh-table-wrap scroll-x">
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
            Kết quả gần đúng, không phải GTO chính xác. Dưới 13bb dùng push/fold với stack thật của bàn (gặp open raise hoặc min-raise ở 10–13bb thì giải lại preflop bằng stack thật); từ 13bb, khi chấm theo chip, dùng lời giải preflop tính sẵn (mọi stack bằng nhau, cỡ open và ante gần nhất, xem cột Mô hình), rồi chỗ nào bị tính là lỗi
            thì giải lại bằng stack thật. Quyết định đã được chấm đúng thì không giải lại, nên lỗi chỉ lộ ra với stack thật có thể bị sót. Chưa chấm: pot có limp
            (trừ SB limp và BB sau SB limp), từ hai người call open trở lên, call hoặc 4-bet nhỏ sau một 3-bet của người khác, gặp 4-bet trở lên, 3-bet và 4-bet cỡ quá khác lời giải, stack trên 70bb.
          </p>
        </div>
      )}
    </div>
  );
}
