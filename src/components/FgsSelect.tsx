// "Tính trước" selector of the ICM model (B-68): plain ICM, or ICM after 1..fgsMaxHands more hands (FGS).
import { fgsMaxHands, positionLabels } from '../lib/pushfoldMulti';
import { Term } from './Term';

interface FgsSelectProps {
  /** Players at the table (limits the hands). */
  n: number;
  /** Hands played on (0 = plain ICM). */
  value: number;
  /** Side by side with plain ICM: at least 1 hand. */
  comparing?: boolean;
  onChange: (hands: number) => void;
}

export function FgsSelect({ n, value, comparing, onChange }: FgsSelectProps) {
  const max = fgsMaxHands(n);
  return (
    <span className="fgs-select">
      Tính trước (<Term id="fgs">FGS</Term>){' '}
      <select aria-label="Số ván tính trước (FGS)" value={Math.min(value, max)} onChange={(e) => onChange(+e.target.value)}>
        {!comparing && <option value={0}>không, ICM ngay sau ván này</option>}
        {Array.from({ length: max }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} ván</option>)}
      </select>
    </span>
  );
}

/** The most hands per table size, for the assumption lists. */
export const FGS_LIMITS = 'tối đa 3 ván ở bàn 2–3 người, 2 ván ở bàn 4–5 người, 1 ván ở bàn từ 6 người';

/** What FGS adds and leaves out, under the selector (n = players at the table, hands = the selected number). */
export function fgsNote(n: number, hands: number): string {
  if (!hands) return 'ICM thường không thấy ai sắp phải trả blind. Chọn tính trước 1 ván để bàn này chơi tiếp ván sau rồi mới quy ra tiền: stack ngắn sắp tới lượt big blind sẽ shove khác hẳn.';
  const seen = positionLabels(n).slice(0, hands).join(', ');
  // Everyone who can open sees his big blind once the horizon covers all the seats before the BB.
  const horizon = hands < n - 1 ? ` Tính trước ${hands} ván chỉ thấy lượt big blind sắp tới của ${seen}; các ghế sau chưa thấy lượt của mình nên range có thể chặt hơn thực tế.` : '';
  const slow = n >= 7 || (hands > 1 && n >= 3) ? ' Mất khoảng 5–15 giây, máy yếu hoặc giải rất đông sẽ lâu hơn.' : '';
  return `Bàn này chơi tiếp ${hands} ván push/fold rồi mới tính ICM.${horizon} Blind không tăng và các bàn khác đứng yên.${slow}`;
}
