// UX-1 / B-9 (U-11): every parse / equity error is Vietnamese and keeps the offending token.
import { describe, expect, it } from 'vitest';
import { parseCard, parseCards } from '../src/lib/cards';
import { parseRange } from '../src/lib/hands';
import { calcEquity } from '../src/lib/equity';

const msg = (f: () => unknown): string => {
  try { f(); } catch (e) { return (e as Error).message; }
  throw new Error('did not throw');
};
const two = (s: string) => parseCards(s) as [number, number];

describe('B-9: Vietnamese error messages', () => {
  it('cards: invalid card / cards keep the token, duplicates', () => {
    expect(msg(() => parseCard('Ax'))).toBe('Lá bài không hợp lệ: Ax');
    expect(msg(() => parseCards('AsXx'))).toBe('Lá bài không hợp lệ: Xx');
    expect(msg(() => parseCards('AsK'))).toBe('Lá bài không hợp lệ: AsK');
    expect(msg(() => parseCards('AsAs'))).toBe('Lá bài bị trùng');
  });

  it('ranges: unparsable token, frequency, order, dash range ("Không biết tay" / "Hạng bài không hợp lệ" are guards the token regexes never reach)', () => {
    expect(msg(() => parseRange('foo'))).toBe('Không đọc được: foo');
    expect(msg(() => parseRange('AA:abc'))).toBe('Tần suất không hợp lệ trong AA:abc (cần 0..1 hoặc 0%..100%)');
    expect(msg(() => parseRange('AA:0.5:1'))).toBe('Tần suất không hợp lệ trong AA:0.5:1 (cần 0..1 hoặc 0%..100%)');
    expect(msg(() => parseRange('AA:150%'))).toMatch(/^Tần suất không hợp lệ trong AA:150%/);
    expect(msg(() => parseRange('KAs'))).toBe('Viết lá cao trước: KAs');
    expect(msg(() => parseRange('KA'))).toBe('Viết lá cao trước: KA');
    expect(msg(() => parseRange('AKs-QJs'))).toBe('Range không hợp lệ: AKs-QJs');
    expect(msg(() => parseRange('AKx'))).toBe('Không đọc được: AKx');
  });

  it('equity: empty range, no deal possible', () => {
    expect(msg(() => calcEquity([{ range: new Array(169).fill(0) }, { cards: two('KsKh') }], [], [], 100, 1)))
      .toBe('Mỗi người chơi cần bài hoặc một range không rỗng');
    expect(msg(() => calcEquity([{ cards: two('AsAh') }, { cards: two('AsKh') }], [], [], 100, 1)))
      .toBe('Không chia được bài: range trùng với board / lá chết');
  });

  it('no English left in the messages', () => {
    const all = [
      () => parseCard('Ax'), () => parseCards('AsAs'), () => parseRange('foo'), () => parseRange('AA:abc'), () => parseRange('KAs'),
      () => parseRange('AKs-QJs'), () => calcEquity([{ cards: two('AsAh') }, { cards: two('AsKh') }], [], [], 100, 1),
    ].map(msg);
    for (const m of all) expect(m).not.toMatch(/Invalid|Duplicate|Bad |Unknown|Cannot|Could not|Write high|Each player/);
  });
});
