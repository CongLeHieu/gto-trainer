import { useEffect, useMemo, useRef, useState } from 'react';
import { RangeGrid } from './RangeGrid';
import { useTournamentSettings } from './TournamentSettings';
import { computeLatest } from '../lib/compute';
import { rangePercent } from '../lib/hands';
import { gameFromSettings, PfChoice, SettingsGame } from '../lib/pushfoldMulti';
import { ANTE_LABELS, hasBounty } from '../lib/tournament';
import type { MultiPushFoldSolution } from '../lib/worker';

const MAX_UNIFORM = 20;
const WARN_STACK = 20;

interface Solved { key: string; sg: SettingsGame; choice: PfChoice; res: MultiPushFoldSolution }
// Kept while the tab is unmounted (switching tabs).
let saved: { choice: PfChoice; solved: Solved | null; opener: number; caller: number } = {
  choice: { mode: 'chipEV', stackSource: 'uniform', uniformBb: 10, pko: true },
  solved: null,
  opener: 0,
  caller: -1,
};

const pct = (r: number[]) => rangePercent(r).toFixed(1);
const fmtBb = (x: number) => String(Number(x.toFixed(2)));

export function MultiPushFold() {
  const settings = useTournamentSettings();
  const [choice, setChoice] = useState<PfChoice>(saved.choice);
  const [solved, setSolved] = useState<Solved | null>(saved.solved);
  const [opener, setOpener] = useState(saved.opener);
  const [caller, setCaller] = useState(saved.caller);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);
  useEffect(() => { saved = { choice, solved, opener, caller }; }, [choice, solved, opener, caller]);

  const hasStacks = Array.isArray(settings.stacks) && settings.stacks.length >= 2;
  const bountyEvent = hasBounty(settings.eventType) && !!settings.bounty;
  const sg = useMemo(() => gameFromSettings(settings, choice), [settings, choice]);
  const key = JSON.stringify(sg.game);
  const n = sg.game.stacks.length;
  const update = (c: Partial<PfChoice>) => setChoice((x) => ({ ...x, ...c }));

  const solve = () => {
    if (sg.errors.length) return;
    setBusy(true); setErr('');
    const req = { sg, choice, key };
    cancel.current?.();
    cancel.current = computeLatest<MultiPushFoldSolution>('pushfoldMulti', { kind: 'pushfoldMulti', game: sg.game }, ({ result, error }) => {
      setBusy(false);
      if (error !== undefined) { setErr(error); return; }
      setSolved({ ...req, res: result });
      const nn = result.n;
      setOpener((o) => Math.min(o, nn - 2));
      setCaller((c) => (c >= 0 && c < nn ? c : nn - 1));
    });
  };

  const maxStack = Math.max(...sg.game.stacks);
  const icmInfo = choice.mode === 'icm' && !sg.errors.length && (
    <p className="muted small">
      ICM: còn {settings.playersLeft.toLocaleString('vi-VN')} người, {settings.payouts.length.toLocaleString('vi-VN')} giải trả thưởng;
      {' '}{sg.others > 0 ? `${sg.others.toLocaleString('vi-VN')} người ngoài bàn (stack TB ${fmtBb(settings.avgStackBb)}bb, mô hình ${sg.fieldGroups} nhóm stack)` : 'không còn ai ngoài bàn'}.
    </p>
  );

  return (
    <div>
      <div className="panel">
        <p className="muted small">
          Nash push/fold nhiều người: khi mọi người trước đã fold, mỗi vị trí (UTG…SB) all-in hoặc fold; các vị trí sau (tới BB) call hoặc fold.
          Theo thiết lập giải: {n} người ở bàn, {ANTE_LABELS[settings.ante.type]}{settings.ante.type !== 'none' ? ` ${settings.ante.amount}bb` : ''}, button ở ghế {sg.seats[n === 2 ? 0 : n - 3]}.
          Push/fold chỉ hợp lý khi stack ngắn (≤ {WARN_STACK}bb).
        </p>
        <div className="row" role="radiogroup" aria-label="Nguồn stack">
          <label><input type="radio" name="pf-stack" checked={choice.stackSource === 'uniform' || !hasStacks} onChange={() => update({ stackSource: 'uniform' })} /> Mọi người cùng stack</label>
          <label title={hasStacks ? '' : 'Nhập stack từng ghế trong Thiết lập giải'}>
            <input type="radio" name="pf-stack" disabled={!hasStacks} checked={choice.stackSource === 'settings' && hasStacks} onChange={() => update({ stackSource: 'settings' })} /> Stack từng ghế (thiết lập giải){!hasStacks && ' — chưa nhập'}
          </label>
        </div>
        {(choice.stackSource === 'uniform' || !hasStacks) && (
          <div className="row">
            <label htmlFor="pf-uniform">Stack mỗi người: <b>{choice.uniformBb} bb</b></label>
            <input id="pf-uniform" type="range" min={1} max={MAX_UNIFORM} step={0.5} value={choice.uniformBb} onChange={(e) => update({ uniformBb: +e.target.value })} />
          </div>
        )}
        <div className="row">
          <label>Mô hình EV{' '}
            <select aria-label="Mô hình EV" value={choice.mode} onChange={(e) => update({ mode: e.target.value as PfChoice['mode'] })}>
              <option value="chipEV">chipEV (chip)</option>
              <option value="icm">ICM ($EV theo bảng thưởng)</option>
            </select>
          </label>
          {bountyEvent && (
            <label><input type="checkbox" checked={choice.pko} onChange={(e) => update({ pko: e.target.checked })} /> Tính bounty {settings.eventType === 'pko' ? 'PKO' : 'KO'}</label>
          )}
          <button className="primary" disabled={busy || sg.errors.length > 0} onClick={solve}>{busy ? 'Đang giải…' : 'Solve'}</button>
        </div>
        {icmInfo}
        {maxStack > WARN_STACK && <p className="warn small">Cảnh báo: có stack trên {WARN_STACK}bb — push/fold thuần bỏ lỡ nhiều EV so với min-raise / limp.</p>}
        {sg.errors.map((e) => <p key={e} className="error small">{e}</p>)}
        {err && <p className="error">{err}</p>}
      </div>
      {solved && <Results solved={solved} stale={solved.key !== key} opener={opener} caller={caller} setOpener={setOpener} setCaller={setCaller} />}
      <Assumptions />
    </div>
  );
}

interface ResultsProps {
  solved: Solved;
  stale: boolean;
  opener: number;
  caller: number;
  setOpener: (k: number) => void;
  setCaller: (j: number) => void;
}

function Results({ solved, stale, opener, caller, setOpener, setCaller }: ResultsProps) {
  const { res, sg, choice } = solved;
  const n = res.n;
  const k = Math.min(opener, n - 2);
  const j = caller > k && caller < n ? caller : n - 1;
  const stacks = sg.game.stacks;
  const bb = res.mode === 'icm' ? 'bb tương đương' : 'bb';
  const pickOpener = (x: number) => { setOpener(x); if (caller <= x) setCaller(n - 1); };
  return (
    <div className="panel pf-results">
      {stale && <p className="warn small">Thiết lập đã thay đổi — kết quả dưới đây là của lần giải trước. Bấm Solve để giải lại.</p>}
      <p className="small pf-summary">
        {res.mode === 'icm' ? 'ICM' : 'chipEV'}{sg.game.bounty ? ' + bounty' : ''}, {n} người
        {choice.stackSource === 'uniform' ? `, mỗi người ${fmtBb(choice.uniformBb)}bb` : ', stack theo thiết lập giải'}.
        {' '}Exploitability: <b>{res.exploitability.toFixed(4)} {bb}/ván</b> (mục tiêu ≤ {res.target} {bb} mỗi vị trí mở;{' '}
        {res.converged ? 'đã đạt' : 'CHƯA đạt — dừng ở giới hạn vòng lặp'}), {res.iterations.reduce((a, b) => a + b, 0).toLocaleString('vi-VN')} vòng CFR+, {Math.round(res.ms)} ms.
        {res.icmApprox && ' Một số phép tính ICM phải gộp người chơi (bảng thưởng rất dài) — xấp xỉ.'}
      </p>
      <div className="scroll-x">
        <table className="icm-table pf-table">
          <thead>
            <tr>
              <th>Vị trí</th><th>Ghế</th><th className="numc">Stack</th><th className="numc">Shove %</th>
              <th className="numc">P(được fold tới)</th><th className="numc">BB call % vs vị trí này</th>
            </tr>
          </thead>
          <tbody>
            {res.labels.map((label, p) => (
              <tr key={p} className={p === k ? 'hero' : ''}>
                <td>{p < n - 1 ? <button className="link" onClick={() => pickOpener(p)} aria-label={`Xem ${label}`}>{label}</button> : label}</td>
                <td>{sg.seats[p]}</td>
                <td className="numc">{fmtBb(stacks[p])}bb</td>
                <td className="numc">{p < n - 1 ? `${pct(res.push[p])}%` : '—'}</td>
                <td className="numc">{(res.reach[p] * 100).toFixed(1)}%</td>
                <td className="numc">{p < n - 1 ? `${pct(res.call[p][n - 1])}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row" role="group" aria-label="Vị trí shove">
        {res.labels.slice(0, n - 1).map((label, p) => (
          <button key={p} className={p === k ? 'active' : ''} aria-pressed={p === k} onClick={() => pickOpener(p)}>{label}</button>
        ))}
      </div>
      <div className="two-col">
        <div>
          <h3 className="pf-shove">{res.labels[k]} shove — {pct(res.push[k])}% ({fmtBb(stacks[k])}bb)</h3>
          <RangeGrid range={res.push[k]} color="var(--raise)" />
        </div>
        <div>
          <h3 className="pf-call">
            <select aria-label="Người call" value={j} onChange={(e) => setCaller(+e.target.value)}>
              {res.labels.map((label, x) => x > k && <option key={x} value={x}>{label}</option>)}
            </select>
            {' '}call vs {res.labels[k]} shove — {pct(res.call[k][j])}% ({fmtBb(stacks[j])}bb)
          </h3>
          <RangeGrid range={res.call[k][j]} color="var(--call)" />
          <p className="muted small">Khi {res.labels[k]} all-in và những người giữa {res.labels[k]} và {res.labels[j]} đã fold.</p>
        </div>
      </div>
    </div>
  );
}

function Assumptions() {
  return (
    <div className="panel">
      <h3>Giả định của mô hình (xấp xỉ, không phải solver đầy đủ)</h3>
      <ul className="muted small">
        <li>Chỉ có all-in hoặc fold (không min-raise, không limp). Tối đa MỘT người call: người call đầu tiên kết thúc hành động, những người sau fold. Thực tế có overcall / isolate, nên range call ở đây hơi rộng và shove vào nhiều người hơi rộng.</li>
        <li>Equity all-in lấy từ ma trận 169×169 tính trước (Monte Carlo), có card removal giữa người shove và người call; bỏ qua card removal của những người đã fold.</li>
        <li>SB 0.5bb, BB 1bb; ante (BB ante do BB trả, hoặc ante cổ điển mỗi người) là tiền chết trong pot. Stack khác nhau: chỉ tranh phần stack hiệu dụng, phần dư trả lại.</li>
        <li>chipEV: tối đa hoá số chip. ICM: Malmuth–Harville trên stack sau ván (gồm cả người ngoài bàn theo phân bố stack “thực tế” quanh stack TB của thiết lập giải), không FGS — kết quả ICM tính bằng % prize pool, exploitability quy đổi ra bb theo giá trị chip trung bình ở bàn. Bubble: ICM làm range call chặt hơn nhiều; range shove ở vị trí cuối có thể rộng hơn vì người call chặt lại.</li>
        <li>PKO/KO: khi người thắng cover và loại người thua, cộng phần bounty nhận ngay bằng tiền; phần cộng vào bounty trên đầu mình không tính. chipEV quy đổi 1 buy-in = tổng chip đang chơi / prize pool.</li>
        <li>Giải bằng CFR+ (regret matching) theo từng vị trí mở, từ SB ngược về UTG; dừng khi exploitability dưới mục tiêu hoặc tới giới hạn vòng lặp (con số exploitability được hiển thị).</li>
      </ul>
    </div>
  );
}
