// Preflop drill 15–60bb (B-45 / B-45b): one decision per hand at any node of the tournament preflop solver, every action
// it has there, scored by EV loss. Own lazy chunk (TrainerTab). This file is the view; the run (preparing hands, levels,
// modes, replay, history) is preflopDrillRun.ts and the maths lib/drillPreflop*.ts. The session report is its own chunk.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GradeBadge } from './GradeBadge';
import { useGlossaryOpen } from './beginner';
import { Card } from './Card';
import { TimerBar } from './decisionClock';
import { dateText } from './display';
import { LevelPicker, LevelProgress } from './DrillLevelUi';
import { SKIPPED_NOTE, StatsLine, StatsRow } from './DrillStatsLine';
import { LazySlot } from './ErrorBoundary';
import { isNative, mayTakeFocus, TEXT_ENTRY } from './keys';
import { lazyRetry } from './lazyRetry';
import { ModeToggles } from './ModeToggles';
import { answer, Answered, applySettings, clock, historyStore, levelStore, loadUser, modeStore, newSession, quit, setDraft, setLevelState, showNext, Shown, start, startReplay, startResteal, startUneven, RESTEAL, store, UNEVEN } from './preflopDrillRun';
import { Setup } from './Setup';
import { openInStudy } from './studyLink';
import { TabIntro } from './TabIntro';
import { Term } from './Term';
import { visibleBottom } from './places';
import { leaveStep } from './trainerView';
import { useOpenSettings, useSettingsDialogOpen, useTournamentSettings } from './TournamentSettings';
import { drillStats, GRADE_LABELS, GRADE_LIMITS, MIXED_FREQ, GOOD_LABEL } from '../lib/drill';
import { DrillLevel, levelLabel, levelModes } from '../lib/drillLevel';
import {
  ACTION_KEYS, actionLabels, okNote, SOFT_NOTE, BOUNTY_SOFT_NOTE, PFD_BLUR_BB, CALL_LOW_NOTE, missingKindText, PfdConfig, pfdConfigErrors, pfdEven, pfdTopNote, PFD_HARD_BB, PFD_HARD_SHARES, pfdIcmOffText, pfdMissingKinds, PFD_NO_SPOT, PFD_KINDS, PFD_STACKS,
} from '../lib/drillPreflop';
import { PfdDecision, pfdHistory, PFD_HISTORY_MAX, pfdTail, sameSolution } from '../lib/drillPreflopHistory';
import { pfdLevelBanner, pfdLevelConfig, PFD_LEVEL4_TIMEBANK_S, PFD_LEVELS, PFD_PROMOTE_MEDIAN_MS, pfdRngLine, PFD_RNG_NOTE, PFD_RNG_RULE, rngBands } from '../lib/drillPreflopLevel';
import { fmtBb, pct } from '../lib/format';
import { HAND_CLASSES } from '../lib/hands';
import { bountyTurned, unevenSeats } from '../lib/unevenStacks';
import { preflopGameErrors } from '../lib/preflop';
import { onPreflopGridFamily } from '../lib/preflopGrid';
import { preflopIcmGame, preflopModelName } from '../lib/preflopIcm';
import { fmtEvBb, isOpenerHero, nodeTitle, PF_NODE_GROUPS, pctRow, preflopGameFromSettings, responderOf, sbText, summaryText, VERY_DEEP_JAM_BB, villainOf } from '../lib/preflopStudy';
import { anteLabel, EVENT_LABELS, hasBounty, STAGE_LABELS, tableLabel, TournamentSettings } from '../lib/tournament';

const PreflopReport = lazyRetry(() => import('./PreflopReport'));
const reportPrefetch = { onMouseEnter: PreflopReport.preload, onFocus: PreflopReport.preload };

const toggle = <T,>(xs: readonly T[], x: T, all: readonly T[]): T[] => (xs.includes(x) ? xs.filter((y) => y !== x) : all.filter((y) => y === x || xs.includes(y)));

const HARD_LABELS = ['Tự nhiên (tay như khi chơi thật)', 'Nhiều tay khó (60%)', 'Chỉ tay khó'];

export function PreflopDrill({ uid = '' }: { uid?: string }) {
  const settings = useTournamentSettings();
  // Before paint: the first render must not show another user's level.
  useLayoutEffect(() => loadUser(uid), [uid]);
  const st = store.use();
  const { state: lv, banner } = levelStore.use();
  const history = historyStore.use();
  const { draft, cur, answer: ans } = st;
  /** What the drill deals: the level's config, or the user's under Tự chọn. */
  const config = useMemo(() => pfdLevelConfig(draft, lv.level), [draft, lv.level]);
  const openSettings = useOpenSettings();
  const game = useMemo(() => preflopGameFromSettings(settings, PFD_STACKS[0]), [settings]);
  const gameErrors = useMemo(() => preflopGameErrors(game), [game]);
  // Kinds that do not exist in the tree at the chosen stacks (a 4-bet to size only deep; QA B-45 R-1 / P-3).
  const missing = useMemo(() => (gameErrors.length ? [] : pfdMissingKinds(settings.tableSize, config, (s) => preflopGameFromSettings(settings, s))), [gameErrors, settings, config]);
  const errors = useMemo(() => {
    const e = [...gameErrors, ...pfdConfigErrors(config)];
    if (!e.length && missing.length === config.kinds.length) e.push(PFD_NO_SPOT);
    return e;
  }, [gameErrors, config, missing]);
  const onGrid = onPreflopGridFamily(game);
  // ICM chosen but off for these settings (no payouts, or settings off the precomputed grid): said before Start (T-1).
  const icmOff = useMemo(() => {
    if (draft.model !== 'icm' || gameErrors.length) return null;
    const ig = preflopIcmGame(settings, PFD_STACKS[0]);
    return pfdIcmOffText('reason' in ig ? ig.reason : null, game);
  }, [draft.model, gameErrors, settings, game]);
  const focus = st.active?.focus;
  const changed = !!st.active && !focus && st.active.config !== draft;
  // A saved "Thiết lập giải" counts from the next hand on, without a click and without ending the session (B-93).
  useEffect(() => { if (!gameErrors.length) applySettings(settings); }, [settings, gameErrors]);
  const exercise = focus?.id === RESTEAL.id || focus?.id === UNEVEN.id;
  const oldHand = !!cur && !cur.replay && !!st.active && (!focus || exercise) && cur.base !== settings;
  const stats = useMemo(() => drillStats(st.session), [st.session]);
  const reportId = st.report?.owner === uid ? st.report.id : null;
  const reported = useMemo(() => (reportId === st.sessionId ? st.session : history.rows.filter((r) => r.session_id === reportId)), [reportId, st.sessionId, st.session, history.rows]);
  const reportBtn = useRef<HTMLButtonElement>(null);
  const closeReport = () => { store.set({ report: null }); (reportBtn.current ?? document.querySelector<HTMLElement>('.dr-start'))?.focus(); };
  const mixedModels = useMemo(() => new Set(st.session.map((x) => x.model)).size > 1, [st.session]);
  const seats = unevenSeats(settings);
  const slow = focus?.id === UNEVEN.id || ((st.active?.config.model ?? draft.model) === 'icm' && !icmOff) || !onGrid;

  // The clock pauses while the settings dialog or the glossary is open, or the page is hidden.
  const reading = useGlossaryOpen();
  useEffect(() => {
    const onVis = () => clock.pause('hidden', document.hidden);
    onVis();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Keyboard: F / C / R / A or 1–4 = the actions, Space / Enter = next hand.
  const blocked = useSettingsDialogOpen();
  const blockedRef = useRef(blocked);
  blockedRef.current = blocked;
  useEffect(() => clock.pause('dialog', blocked), [blocked]);
  useEffect(() => clock.pause('glossary', reading), [reading]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as Element | null;
      if (blockedRef.current || e.ctrlKey || e.metaKey || e.altKey || t?.closest?.(TEXT_ENTRY)) return;
      const s = store.get();
      const native = isNative(t);
      if (e.key === ' ' && s.cur && !native) e.preventDefault();
      if (e.repeat || !s.cur || s.loading) return;
      if ((e.key === ' ' || e.key === 'Enter') && !native && s.answer) { e.preventDefault(); showNext(); return; }
      if (s.answer) return;
      const digit = /^[1-9]$/.test(e.key) ? +e.key - 1 : -1;
      const byKey = s.cur.r.actions.findIndex((a) => ACTION_KEYS[a] === e.key.toUpperCase());
      const i = digit >= 0 ? digit : byKey;
      if (i >= 0 && i < s.cur.r.actions.length) answer(i);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [runs, setRuns] = useState(0);

  return (
    <>
    {/* The Trainer intro of this view (QA B-45 U-3; the push/fold view's is TrainerTab's). */}
    <TabIntro tab="trainer">
      Mỗi ván là một quyết định preflop ở stack 15–60bb: open, 3-bet, 4-bet, call hoặc fold. Điểm dựa trên <Term id="ev-loss">EV mất</Term> so với
      lời giải preflop (xấp xỉ). Đổi loại tình huống trong Cấu hình; lựa chọn mới dùng từ lần chia bài sau khi bấm Áp dụng.
    </TabIntro>
    <div className="two-col drill">
      <div className="panel">
        <h2>Drill preflop 15–60bb — mọi tình huống</h2>
        <Setup running={!!st.active} line={focus ? focus.name : lv.level ? levelLabel(lv.level) : 'Tự chọn'} attention={changed || errors.length > 0} run={runs}>
        {!st.active && (
          <p className="muted small">
            Mỗi ván một quyết định preflop bất kỳ: open, gặp open / shove, gặp open và call, squeeze, 3-bet, 4-bet, 5-bet shove — với mọi hành động solver có
            ở đó (Fold / Call / Limp / Raise / 3-bet / 4-bet / All-in). Chấm theo EV mất so với lời giải của chính tình huống đó.
          </p>
        )}
        <p className="small pf-settings">
          {tableLabel(settings.tableSize)} · {anteLabel(settings.ante)} · open {fmtBb(settings.open.openBb)}bb · {sbText(settings)} · {focus?.id === UNEVEN.id ? 'mỗi ghế một stack' : 'stack đều cả bàn'}{' '}
          <button className="link small" onClick={() => openSettings()}>Thiết lập giải</button>
        </p>
        {hasBounty(settings.eventType) && focus?.id !== UNEVEN.id && <p className="warn small pf-notice">{EVENT_LABELS[settings.eventType]}: các bài stack đều chưa tính bounty. Muốn luyện có bounty: bấm "Luyện stack lệch", hoặc drill push/fold với ≤ 20bb.</p>}
        {draft.model === 'chipEV' && settings.stage !== 'early' && settings.stage !== 'mid' && (
          <p className="muted small pf-notice">{STAGE_LABELS[settings.stage]}: đang chấm theo chipEV — chọn ICM trong Cấu hình để tính áp lực giải thưởng.</p>
        )}
        {icmOff && <p className="warn small pf-notice">{icmOff} Các tay sẽ chấm theo chipEV.</p>}
        {!onGrid && !gameErrors.length && <p className="muted small">Thiết lập này không có dữ liệu tính sẵn: mỗi tình huống được giải khi chia (vài giây).</p>}
        <div className="row">
          <button className={focus ? 'dr-start' : 'primary dr-start'} disabled={errors.length > 0} onClick={() => { if (focus) leaveStep(); document.querySelector<HTMLDetailsElement>('.drill .dr-config')?.removeAttribute('open'); setRuns((n) => n + 1); start(draft, settings); }}>
            {st.active && !focus ? (changed ? 'Áp dụng & chia lại' : 'Chia lại') : focus ? 'Chơi drill thường' : 'Bắt đầu drill'}
          </button>
          {focus?.id !== RESTEAL.id && (
            <button disabled={gameErrors.length > 0} onClick={() => { leaveStep(); document.querySelector<HTMLDetailsElement>('.drill .dr-config')?.removeAttribute('open'); setRuns((n) => n + 1); startResteal(settings); }}>
              Luyện {RESTEAL.name.toLowerCase()}
            </button>
          )}
          {focus?.id !== UNEVEN.id && seats > 2 && (
            <button disabled={gameErrors.length > 0} onClick={() => { leaveStep(); document.querySelector<HTMLDetailsElement>('.drill .dr-config')?.removeAttribute('open'); setRuns((n) => n + 1); startUneven(settings); }}>
              Luyện {UNEVEN.name.toLowerCase()}
            </button>
          )}
          <LevelPicker state={lv} set={setLevelState} desc={(l) => PFD_LEVELS[l].text} />
          {changed && <span className="warn small">Cấu hình đã đổi — bấm Áp dụng để dùng.</span>}
        </div>
        {!st.active && (
          <p className="muted small">Resteal: bạn còn 15–25bb, trước mặt có người open. Chọn tay để all-in lại, call hoặc fold, chủ yếu với các tay quanh mép range all-in.
            {seats > 2 && <> Stack lệch: mỗi ghế một stack như bàn thật, có người ngắn, có người nhiều chip hơn bạn{hasBounty(settings.eventType) ? ', và có bounty' : ''}. Stack trung bình giữ trong 18–30bb; với ICM chỉ hỏi các pot do CO, BTN hoặc SB mở.</>}
          </p>
        )}
        {focus && (
          <p className="small dr-custom">
            Đang luyện <b>{focus.name}</b> (không tính lên/xuống cấp{!exercise && st.active!.settings !== settings ? '; vẫn theo thiết lập giải lúc bắt đầu' : ''}). <button className="link small" onClick={() => { leaveStep(); quit(); document.querySelector<HTMLElement>('.dr-start')?.focus(); }}>Thoát bài</button>
          </p>
        )}
        {errors.length > 0 && <ul className="warn small">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
        {errors.length === 0 && lv.level === null && missing.length > 0 && <ul className="warn small">{missing.map((m) => <li key={m.label}>{missingKindText(m)}</li>)}</ul>}
        {!focus && <Config draft={draft} level={lv.level} />}
        </Setup>
        {banner && <p role="status" className="dr-level-banner small">{pfdLevelBanner(banner)}</p>}
        {oldHand && <p className="muted small" role="status">Thiết lập giải vừa đổi: ván này vẫn theo thiết lập cũ, từ ván sau theo thiết lập mới.</p>}
        {cur && <Spot s={cur} ans={ans} busy={st.loading} settings={settings} />}
        {st.saveErr && <p className="error small">{st.saveErr}</p>}
        {st.loading && <p className="muted small" role="status">{slow ? 'Đang giải tình huống (vài giây)…' : 'Đang chia bài…'}</p>}
        {st.err && (
          <p className="warn" role="alert">{st.err}{st.active && st.retry && <> <button className="link" onClick={showNext}>Thử lại</button></>}</p>
        )}
      </div>
      <div>
        {reportId !== null && (
          <LazySlot key={reportId} close={{ label: 'Đóng báo cáo', onClick: closeReport }}>
            <PreflopReport
              records={reported} partial={reportId !== st.sessionId && isOldest(history.rows, reportId)}
              settings={settings} onReplay={(items) => startReplay(items, settings)} onClose={closeReport}
            />
          </LazySlot>
        )}
        <div className="panel dr-session">
          <h3>Phiên luyện tập</h3>
          {lv.level !== null && !focus && <LevelProgress state={lv} medianMs={PFD_PROMOTE_MEDIAN_MS} />}
          {st.replayDone && (
            <p className="small">
              {st.replayDone.left ? 'Drill lại dừng' : 'Drill lại xong'}: {st.replayDone.good}/{st.replayDone.n} {GOOD_LABEL}.
              {st.replayDone.left > 0 && <> Còn {st.replayDone.left} lỗi chưa drill lại.</>}
              {st.replayDone.skipped > 0 && <> {SKIPPED_NOTE(st.replayDone.skipped)}</>}
            </p>
          )}
          <StatsLine s={stats} />
          {mixedModels && <p className="muted small">Phiên có cả tay chipEV và ICM: độ chính xác gộp bb và bb tương đương (cột Tình huống ghi mô hình của từng tay).</p>}
          {st.session.length > 0 && (
            <>
              <table className="icm-table small dr-worst pfd-session">
                <thead><tr><th>Tình huống</th><th>Tay</th><th>Bạn</th><th>Tốt nhất</th><th>Bậc</th><th className="numc">EV mất</th></tr></thead>
                <tbody>
                  {st.session.slice(-15).reverse().map((x, i) => (
                    <tr key={st.session.length - i}>
                      <td>{x.spot.title}<span className="muted"> · {pfdTail(x)}</span></td><td>{x.hand}</td>
                      <td>{x.spot.timeout ? 'hết giờ: ' : ''}{x.spot.act}</td><td>{x.spot.bestAct}</td>
                      <td><GradeBadge grade={x.grade} /></td><td className="numc">{x.ev_loss_bb.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="row">
                <button ref={reportBtn} onClick={() => store.set({ report: { id: st.sessionId, owner: uid } })} {...reportPrefetch}>Báo cáo phiên</button>
                <button onClick={newSession}>Phiên mới</button>
              </p>
            </>
          )}
          <details className="dr-grading">
            <summary className="small">Cách chấm điểm và giới hạn mô hình</summary>
            <p className="muted small">
              EV mất = EV của hành động tốt nhất − EV của hành động bạn chọn (bb; ICM: bb tương đương). {GRADE_LABELS.correct} &lt; {GRADE_LIMITS.correct}bb, hoặc &lt;{' '}
              {GRADE_LIMITS.inaccuracy}bb khi solver chơi hành động đó ≥ {MIXED_FREQ * 100}% với tay này; {GRADE_LABELS.inaccuracy} &lt; {GRADE_LIMITS.inaccuracy}bb, {GRADE_LABELS.mistake} &lt;{' '}
              {GRADE_LIMITS.mistake}bb, còn lại {GRADE_LABELS.blunder} — như drill push/fold.
            </p>
            <p className="muted small">
              Tay khó: solver trộn hành động, hoặc hai hành động chênh nhau dưới {PFD_HARD_BB}bb. Drill bỏ qua các tình huống mà range đối thủ rất hẹp và
              các tay mà EV của solver chưa ổn định (một hành động solver chơi ≥ {MIXED_FREQ * 100}% lại mất ≥ {GRADE_LIMITS.inaccuracy}bb): ở đó nên xem
              tần suất trong Lời giải hơn là chấm theo EV. Hai lựa chọn chênh nhau dưới {PFD_BLUR_BB}bb đều được tính là ổn, vì mô hình không đủ
              chính xác để phân biệt. Từ {VERY_DEEP_JAM_BB}bb, drill bỏ vài tay mà mô hình thích all-in quá mức (đôi nhỏ, tay đồng chất không có A, K).
              3-bet, squeeze nhỏ với AA, KK, QQ, AK luôn được chấm là ổn. Fold một tay sát mép trước một open hoặc 3-bet mất tối đa mức {GRADE_LABELS.inaccuracy}.
            </p>
            <p className="muted small">
              Lời giải là xấp xỉ, không phải GTO chính xác: stack đều cả bàn (trừ bài Stack lệch), tối đa một người cold call cộng BB,
              giá trị sau flop là số đo trung bình từ solver postflop của app (xem Tra cứu → Lời giải → Preflop 15–60bb → “Vì sao xấp xỉ?”).
            </p>
          </details>
        </div>
        <History signedIn={!!uid} {...history} onReport={(id) => store.set({ report: { id, owner: uid } })} />
      </div>
    </div>
    </>
  );
}

/** Whether session `id` holds the oldest row of a full history: its earlier decisions may be missing. */
const isOldest = (rows: readonly PfdDecision[], id: string): boolean => rows.length >= PFD_HISTORY_MAX
  && rows.reduce((a, b) => (b.created_at < a.created_at ? b : a)).session_id === id;

function History({ rows, loading, err, signedIn, onReport }: { rows: PfdDecision[]; loading: boolean; err: string; signedIn: boolean; onReport: (id: string) => void }) {
  const h = useMemo(() => pfdHistory(rows), [rows]);
  return (
    <div className="panel dr-history">
      <h3>Lịch sử {signedIn ? '(tài khoản)' : '(trên máy này)'}</h3>
      <p className="muted small">
        {signedIn ? `Tính trên ${PFD_HISTORY_MAX} quyết định gần nhất.` : `Chưa đăng nhập: lịch sử lưu trong trình duyệt này (tối đa ${PFD_HISTORY_MAX} quyết định). Đăng nhập để lưu vào tài khoản.`}
      </p>
      {err && <p className="error small">{err}</p>}
      {!rows.length ? (loading ? <p className="muted small" role="status">Đang tải lịch sử…</p> : !err && <p className="muted small">Chưa có quyết định nào.</p>) : (
        <div className="scroll-x">
          <table className="icm-table small">
            <thead><tr><th>Phiên / nhóm</th><th className="numc">Số QĐ</th><th className="numc">Accuracy /100</th><th className="numc">EV mất (bb)</th><th /></tr></thead>
            <tbody>
              <tr><th colSpan={5}>Phiên gần đây</th></tr>
              {h.sessions.map((x) => (
                <StatsRow key={x.id} label={dateText(x.start)} s={x.stats}><td><button className="small" onClick={() => onReport(x.id)} {...reportPrefetch}>Báo cáo</button></td></StatsRow>
              ))}
              <tr><th colSpan={5}>Theo loại tình huống</th></tr>
              {h.byKind.map((x) => <StatsRow key={x.key} label={x.label} s={x.stats}><td /></StatsRow>)}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** The drill config. A level decides the situations, stacks, hand choice and modes; the EV model is always the user's. */
function Config({ draft, level }: { draft: PfdConfig; level: DrillLevel | null }) {
  const own = modeStore.use();
  const locked = level !== null;
  const shown = pfdLevelConfig(draft, level);
  return (
    <details className="dr-config">
      <summary className="small">Cấu hình{locked ? ` theo ${levelLabel(level)}` : ''}: {shown.kinds.length}/{PFD_KINDS.length} loại tình huống · stack {shown.stacks.join(', ')}bb · {draft.model === 'icm' ? 'ICM' : 'chipEV'}</summary>
      {locked && (
        <p className="muted small">
          Do cấp độ quyết định: {PFD_LEVELS[level].text}. Bàn, ante, cỡ open và mô hình EV vẫn theo bạn chọn. Muốn tự chỉnh phần còn lại:{' '}
          <button className="link small" onClick={() => setLevelState({ ...levelStore.get().state, level: null, window: [] })}>chuyển Độ khó sang Tự chọn</button>.
        </p>
      )}
      <fieldset>
        <legend className="small">Loại tình huống</legend>
        {PF_NODE_GROUPS.map(([name, list]) => (
          <div key={name} className="pf-node-group" role="group" aria-label={name}>
            <span className="muted small">{name}</span>
            <div className="row">
              {PFD_KINDS.filter((x) => list.includes(x)).map(([k, l]) => (
                <label key={k} className="small"><input type="checkbox" checked={shown.kinds.includes(k)} disabled={locked} onChange={() => setDraft({ kinds: toggle(draft.kinds, k, PFD_KINDS.map(([x]) => x)) })} /> {l}</label>
              ))}
            </div>
          </div>
        ))}
      </fieldset>
      <p className="muted small">{LEFT_OUT_NOTE} All-in quá sâu (trên 25–30bb) cũng không chia, vì ngoài đời hiếm gặp.</p>
      <fieldset>
        <legend className="small">Stack (bb, cả bàn)</legend>
        {PFD_STACKS.map((s) => (
          <label key={s} className="small"><input type="checkbox" checked={shown.stacks.includes(s)} disabled={locked} onChange={() => setDraft({ stacks: toggle(draft.stacks, s, PFD_STACKS) })} /> {s}</label>
        ))}
      </fieldset>
      <fieldset>
        <legend className="small">Mô hình EV</legend>
        <label className="small"><input type="radio" name="pfd-model" checked={draft.model === 'chipEV'} onChange={() => setDraft({ model: 'chipEV' })} /> chipEV (nhanh)</label>
        <label className="small"><input type="radio" name="pfd-model" checked={draft.model === 'icm'} onChange={() => setDraft({ model: 'icm' })} /> ICM theo giai đoạn trong Thiết lập giải (mỗi tình huống giải vài giây)</label>
      </fieldset>
      <label className="small">Chia bài{' '}
        <select value={locked ? 'level' : draft.hardShare} disabled={locked} onChange={(e) => setDraft({ hardShare: +e.target.value })}>
          {locked && <option value="level">Theo cấp độ</option>}
          {PFD_HARD_SHARES.map((v, i) => <option key={v} value={v}>{HARD_LABELS[i]}</option>)}
        </select>
      </label>
      <ModeToggles
        store={modeStore} level={level} quiet modes={locked ? PFD_LEVELS[level].modes : levelModes(null, own)}
        note={`${PFD_RNG_NOTE} Hết giờ thì tự fold (check nếu được), chấm ít nhất ${GRADE_LABELS.inaccuracy}. Cấp 4 dùng timebank ${PFD_LEVEL4_TIMEBANK_S} giây.`}
      />
    </details>
  );
}

/** Spots the drill leaves out (drillPreflop.ts realOptions). */
const LEFT_OUT_NOTE = 'Gặp open và call: chỉ chia khi bạn ở BB, vì các ghế khác ngoài đời còn call được mà lời giải chưa có.';

const handled = new WeakSet<Shown>();
/** A bounty in bb: an estimate, so no more than two digits that matter. */
const fmtBounty = (bb: number) => fmtBb(bb < 2 ? Math.round(bb * 20) / 20 : Math.round(bb * 2) / 2);

const bandText = (b: { lo: number; hi: number } | undefined): string => (b ? `${b.lo}–${b.hi}` : '—');

function Spot({ s, ans: answered, busy, settings }: { s: Shown; ans: Answered | null; busy: boolean; settings: TournamentSettings }) {
  const { r, deal } = s;
  const ans = answered?.score ?? null;
  const even = !!ans && pfdEven(ans);
  // The clock starts once the hero cards are committed; leaving the view pauses it.
  useEffect(() => {
    clock.show(s, () => store.get().cur === s && !store.get().answer, () => answer('timeout'));
    return () => clock.pause('view', true);
  }, [s]);
  const labels = actionLabels(r);
  const isBest = !!ans && (ans.chosen === ans.best || even);
  const marked = (i: number) => !!ans && (i === ans.best || (even && i === ans.chosen));
  const note = ans ? pfdTopNote(ans, labels, r.actions) : '';
  // A capped call (CALL_LOW_NOTE): the number is the cap, so the model's real gap is given beside it (CLR-1 R-8 / U-1).
  const capped = ans?.callLow || ans?.soft ? ` (đã giới hạn ở mức ${GRADE_LABELS.inaccuracy}; theo mô hình ${labels[ans.chosen]} kém ${labels[ans.best]} ${(ans.ev[ans.best] - ans.ev[ans.chosen]).toFixed(2)}bb)` : '';
  const lossTail = ans ? `EV mất ${ans.lossBb.toFixed(2)}bb${s.model === 'ICM' ? ' tương đương (ICM)' : ''}${capped}${note}` : '';
  const n = s.labels.length;
  const ref = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  // A new hand: focus moves to it, and it scrolls into view when it starts above the viewport ("Tiếp" under the
  // feedback) or, in the one-column layout or on a timebank (the clock and the
  // buttons must be on screen, QA B-45b D-1), ends below it (QA B-45 U-1; as DrillRun.tsx).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || handled.has(s)) return; // once per hand: not again when the view mounts with the same hand (tab switch)
    handled.add(s);
    if (mayTakeFocus(document.activeElement)) el.focus({ preventScroll: true });
    const { top, bottom } = el.getBoundingClientRect();
    if (top < 0 || (bottom > visibleBottom() && (s.modes.timebank || window.matchMedia('(max-width: 860px)').matches))) el.scrollIntoView({ block: 'nearest' });
    // A table taller than the screen: the buttons matter more than its first line.
    const low = (el.querySelector('.dr-actions')?.getBoundingClientRect().bottom ?? 0) - visibleBottom();
    if (low > 0 && window.matchMedia('(max-width: 860px)').matches) window.scrollBy({ top: low + 8 });
  }, [s]);
  useEffect(() => { if (ans && mayTakeFocus(document.activeElement)) nextRef.current?.focus({ preventScroll: true }); }, [ans]);
  // The verdict on screen (QA B-45b D-2): on a phone it starts below the fold.
  const verdict = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (ans) verdict.current?.scrollIntoView({ block: 'nearest' }); }, [ans]);
  const hand = HAND_CLASSES[deal.cls].label;
  const villain = r.node.kind === 'rfi' ? null : s.labels[villainOf(r.node)];
  const model = s.model === 'ICM' ? 'icm' : 'chipEV';
  const bands = s.modes.rng && ans ? rngBands(r, deal.cls) : [];
  const study = () => {
    const seat = (p: number) => n - 1 - p; // positions counted from the BB
    openInStudy({
      model, cls: deal.cls,
      choice: { stackBb: s.stackBb, kind: r.node.kind, heroFromBb: seat(r.node.hero), openerFromBb: seat(r.node.opener), villainFromBb: r.node.responder === undefined ? null : seat(r.node.responder),
        callerFromBb: r.node.caller === undefined ? null : seat(r.node.caller) },
    });
  };
  const own = s.uneven, bounties = own?.bounties, turned = !!own && !!ans && bountyTurned(r, own.chip, deal.cls);
  const anted = own ? s.live.some((x, p) => x !== own.stacks[p]) : s.live.some((x) => x !== s.stackBb);
  return (
    <div className={`dr-spot${busy ? ' pfd-busy' : ''}`} ref={ref} tabIndex={-1} role="group" aria-label="Tình huống" aria-busy={busy}>
      {s.pos && <p className="dr-replay-banner small"><b>Drill lại lỗi {s.pos[0]}/{s.pos[1]}</b></p>}
      {s.replay?.changed && <p className="warn small">Thiết lập giải đã đổi kể từ lúc chơi (payout, giai đoạn hoặc số người) — EV ICM có thể khác.</p>}
      <p className="small muted dr-summary">
        {nodeTitle(r, preflopModelName({ icm: s.model === 'ICM', bounty: !!own?.chip }))} · {own && n !== s.settings.tableSize ? `${n} người` : tableLabel(n)}{s.situation ? ` · ${s.situation}` : ''}{s.source === 'solve' && s.model === 'chipEV' && !own ? ' · giải trực tiếp' : ''}{own?.bountyBb ? ` · bounty 1× ≈ ${fmtBounty(own.bountyBb)}bb` : ''}
      </p>
      {s.icmOff && <p className="muted small">{s.icmOff} Tay này chấm theo chipEV.</p>}
      <div className="dr-table" role="group" aria-label="Bàn">
        {s.labels.map((l, p) => (
          <div key={l} className={`dr-seat dr-${s.seats[p].cls}`}>
            <b>{l}</b><span>{fmtBb(s.live[p])}bb</span>{bounties && <span className="dr-bounty">bounty {fmtBounty(own!.bountyBb! * bounties[p])}bb</span>}<span className="dr-act">{s.seats[p].text}</span>
          </div>
        ))}
      </div>
      {anted && !own && <p className="muted small">Số ở mỗi ghế: stack còn lại sau ante (đầu ván {fmtBb(s.stackBb)}bb) — đúng bằng mức all-in.</p>}
      <p className="dr-prompt">{s.prompt}</p>
      <p className="small dr-price">{s.price}{own?.need ? ` Tính cả bounty của ${villain}: cần ${pct(own.need, 0)}.` : ''}</p>
      <div className="hand"><Card c={deal.cards[0]} /><Card c={deal.cards[1]} /></div>
      {s.roll !== undefined && <p className="dr-rng">RNG: <b>{s.roll}</b> <span className="muted small">({PFD_RNG_RULE})</span></p>}
      {s.modes.timebank && !ans && <TimerBar clock={clock} />}
      <div className="row dr-actions">
        {r.actions.map((a, i) => (
          <button
            key={a} disabled={!!ans || busy} onClick={() => answer(i)} aria-pressed={ans ? i === ans.chosen : undefined}
            className={`pfd-act pfd-${a}` + (ans && i === ans.chosen ? ` dr-chosen dr-g-${ans.grade}` : '')}
          >
            {labels[i]} <span className="kbd">({ACTION_KEYS[a]})</span>
            {marked(i) && <span className="dr-best"> ✓ tốt nhất</span>}
          </button>
        ))}
        {ans && <button className="primary" ref={nextRef} disabled={busy} onClick={showNext}>Tiếp <span className="kbd">(Space)</span></button>}
      </div>
      {ans && (
        <div className={`dr-feedback dr-g-${ans.grade}`}>
          <p role="status" ref={verdict}>
            <GradeBadge grade={ans.grade} />
            {answered!.timeout ? (isBest ? <>Hết giờ, tự {labels[ans.chosen].toLowerCase()}. {labels[ans.chosen]} đúng là tốt nhất với {hand}, nhưng hết giờ thì chấm ít nhất {GRADE_LABELS.inaccuracy}.</>
              : <>Hết giờ, tự {labels[ans.chosen].toLowerCase()}; tốt nhất là <b>{labels[ans.best]}</b> — {lossTail}.</>)
              : isBest ? <>{labels[ans.chosen]} là lựa chọn tốt nhất với {hand}{note}.</>
              : ans.blur ? <>{labels[ans.chosen]} và {labels[ans.best]} đều ổn với {hand}.</>
              : <>Bạn chọn {labels[ans.chosen]}; tốt nhất là <b>{labels[ans.best]}</b> — {lossTail}.</>}
          </p>
          {answered!.rng && (
            <p className="small">
              {pfdRngLine(r, deal.cls, answered!.rng, labels, answered!.timeout, ans.chosen)}
              {answered!.rng.mixed && !answered!.timeout && <span className="muted"> · điểm chấm theo EV, dòng RNG chỉ để luyện tần suất</span>}
            </p>
          )}
          {ans.callLow && <p className="small">{CALL_LOW_NOTE}</p>}
          {ans.soft && <p className="small">{ans.bounty ? BOUNTY_SOFT_NOTE : SOFT_NOTE}</p>}
          {ans.blur && <p className="small">{okNote(ans.ev[ans.best] - ans.ev[ans.chosen])}</p>}
          <table className="icm-table small pfd-actions">
            <thead><tr><th>Hành động</th><th className="numc">Solver chơi {hand}</th><th className="numc">EV so với {r.base}</th>{answered!.rng?.mixed && <th className="numc">RNG</th>}</tr></thead>
            <tbody>
              {pctRow(ans.freq).map((f, i) => (
                <tr key={labels[i]} className={marked(i) ? 'dr-best' : undefined}><td>{labels[i]}</td><td className="numc">{f}%</td><td className="numc">{fmtEvBb(ans.ev[i])}</td>{answered!.rng?.mixed && <td className="numc">{bandText(bands.find((b) => b.action === i))}</td>}</tr>
              ))}
            </tbody>
          </table>
          {r.equityVsOpener && Number.isFinite(r.equityVsOpener[deal.cls]) && villain && (
            <p className="small">Equity all-in của {hand} vs range của {villain} ở đây: {pct(r.equityVsOpener[deal.cls], 0)}{r.node.kind === 'vsCall' ? ', chưa tính người đã call' : r.node.kind === 'coldJam' ? `; ${s.labels[r.node.opener]} còn ở sau nên cần nhiều hơn` : ''}.</p>
          )}
          {own?.chip && <p className="small muted">EV ở trên đã cộng bounty của {villain} (khoảng {fmtBounty(own.bountyBb! * bounties![villainOf(r.node)])}bb) theo xác suất thắng. Range shove của {villain} vẫn là range tính theo {s.model === 'ICM' ? 'ICM' : 'chip'}.</p>}
          {turned && <p className="small">Chưa tính bounty thì tay này fold: bounty của {villain} làm call có lời.</p>}
          <p className="small muted">Cả range ở đây: {summaryText(r)}.</p>
          {!own && sameSolution(s.settings, settings, model, r.node) && <p className="small"><button className="link small" onClick={study}>Xem lời giải</button></p>}
        </div>
      )}
      {s.notes.map((x) => <p key={x} className="muted small">{x}</p>)}
      {anted && own && <p className="muted small">Số ở mỗi ghế là stack còn lại sau ante, đúng bằng mức all-in.{bounties ? ' Bounty đã quy ra bb: phần tiền nhận ngay khi loại người đó.' : ''}</p>}
    </div>
  );
}
