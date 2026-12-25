// "Tính trước" selector of the ICM model (B-68): plain ICM, or ICM after 1..fgsMaxHands more hands (FGS).
import { fgsMaxHands } from '../lib/pushfoldMulti';
import { Term } from './Term';

/** `n`: players at the table (limits the hands); `value`: hands played on (0 = plain ICM). */
export function FgsSelect({ n, value, onChange, disabled }: { n: number; value: number; onChange: (hands: number) => void; disabled?: boolean }) {
  const max = fgsMaxHands(n);
  return (
    <span className="fgs-select">
      <Term id="fgs">FGS</Term>{' '}
      <select aria-label="Số ván tính trước (FGS)" value={Math.min(value, max)} disabled={disabled} onChange={(e) => onChange(+e.target.value)}>
        <option value={0}>không (ICM ngay sau ván này)</option>
        {Array.from({ length: max }, (_, i) => <option key={i + 1} value={i + 1}>tính trước {i + 1} ván</option>)}
      </select>
    </span>
  );
}

/** What FGS adds and leaves out, under the selector (n = players at the table). */
export const fgsNote = (n: number): string =>
  `FGS: chơi tiếp các ván sau bằng push/fold rồi mới tính ICM, nên thấy được người sắp phải trả blind. Giả định blind không tăng và các bàn khác đứng yên.${n >= 7 ? ' Bàn đông người mất khoảng 5–15 giây.' : ''}`;
