// B-65(a): the call verdict comes from the hand's own EV difference (the grading unit), not from equity vs break-even.
import { describe, expect, it } from 'vitest';
import { explainDecision } from '../src/lib/drillExplain';

const N = 169;
/** A chipEV call-node report where class 0 has equity `eq`, the node break-even `be` and EV difference `d` (bb). */
function report(eq: number, be: number, d: number) {
  const fill = (x: number) => new Array<number>(N).fill(x);
  const diffBb = fill(-2);
  diffBb[0] = d;
  const equity = fill(0.3);
  equity[0] = eq;
  return {
    node: { action: 'call' as const, hero: 5, opener: 0 }, labels: ['UTG', 'HJ', 'CO', 'BTN', 'SB', 'BB'], stacks: [10, 10, 10, 10, 10, 10],
    equity, pCalled: null, breakEven: be, mode: 'chipEV' as const, bf: [], diffBb, chipValue: 1,
  };
}

describe('B-65(a) tie wording', () => {
  it('a near-tie says "ngang EV", not "không đủ", and drops the duplicate tie line', () => {
    const why = explainDecision(report(0.4638, 0.464, 0.01), 0, null, null);
    const text = why.join('\n');
    expect(text).toContain('ngang EV');
    expect(text).not.toContain('không đủ');
    expect(why.filter((t) => /hoà EV|ngang EV/.test(t))).toHaveLength(1);
  });
  it('a clear negative difference says "không đủ"', () => {
    const text = explainDecision(report(0.46, 0.47, -0.3), 0, null, null).join('\n');
    expect(text).toContain('không đủ');
    expect(text).not.toContain('ngang EV');
  });
  it('equal at 1 decimal but not a tie: 2 decimals and the sign of d', () => {
    const text = explainDecision(report(0.4641, 0.4639, -0.2), 0, null, null).join('\n');
    expect(text).toContain('46.41%');
    expect(text).toContain('46.39%');
    expect(text).toContain('không đủ');
  });
  it('a positive difference says "đủ"', () => {
    const text = explainDecision(report(0.5, 0.45, 0.4), 0, null, null).join('\n');
    expect(text).toMatch(/→ đủ\./);
  });
});
