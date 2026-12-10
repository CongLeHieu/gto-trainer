// UX-1 / B-9 (U-11): every parse / equity error is Vietnamese and keeps the offending token.
import { describe, expect, it } from 'vitest';
import { assertNoCardConflict, parseCard, parseCards } from '../src/lib/cards';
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
    expect(msg(() => parseCards('AsAs'))).toBe('Lá bài bị trùng: As');
    // QA UX-1 R-7: the first repeated card is named.
    expect(msg(() => parseCards('Ah7d7d'))).toBe('Lá bài bị trùng: 7d');
    expect(msg(() => parseCard('A'))).toBe('Lá bài không hợp lệ: A');
    expect(msg(() => parseCard(''))).toBe('Lá bài không hợp lệ: ');
  });

  it('cards: the same exact card in two places names both owners and the card (Equity tab, QA UX-1 R-7)', () => {
    expect(msg(() => assertNoCardConflict([['Board', parseCards('As2d3c')], ['P1', parseCards('AsKs')]]))).toBe('Board và P1 cùng có As');
    expect(msg(() => assertNoCardConflict([['Board', []], ['P1', parseCards('AsKs')], ['P3', parseCards('QdKs')]]))).toBe('P1 và P3 cùng có Ks');
    expect(() => assertNoCardConflict([['Board', parseCards('2d3c4h')], ['P1', parseCards('AsKs')], ['P2', []], ['P3', parseCards('AhKh')]])).not.toThrow();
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
      .toBe('Không chia được bài: bài / range trùng lá với bài người chơi khác');
    // QA UX-1 R-7: the board / dead cards are blamed only when there are some.
    expect(msg(() => calcEquity([{ cards: two('KsKd') }, { range: parseRange('AA') }], parseCards('AsAhAd'), [], 100, 1)))
      .toBe('Không chia được bài: bài / range trùng lá với bài người chơi khác / board');
    expect(msg(() => calcEquity([{ cards: two('KsKd') }, { range: parseRange('AA') }], [], parseCards('AsAhAd'), 100, 1)))
      .toBe('Không chia được bài: bài / range trùng lá với bài người chơi khác / lá chết');
  });

  it('no English left in the messages', () => {
    const all = [
      () => parseCard('Ax'), () => parseCards('AsAs'), () => parseRange('foo'), () => parseRange('AA:abc'), () => parseRange('KAs'),
      () => parseRange('AKs-QJs'), () => calcEquity([{ cards: two('AsAh') }, { cards: two('AsKh') }], [], [], 100, 1),
    ].map(msg);
    for (const m of all) expect(m).not.toMatch(/Invalid|Duplicate|Bad |Unknown|Cannot|Could not|Write high|Each player/);
  });
});
