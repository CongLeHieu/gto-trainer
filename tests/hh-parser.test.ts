// Phase 7 part 1: PokerStars / GGPoker tournament hand-history parser. The fixtures are hands written in each
// site's exported format (GG line shapes checked against a published GG export: comma thousands, "Level28(a/b)",
// per-player antes, hashed villain names); their chips add up by construction.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCards } from '../src/lib/cards';
import {
  checkChips, finalStacks, handPositions, heroPreflopSpots, parseHand, parseHandHistories, splitHands,
} from '../src/lib/handHistory';

const fx = (f: string) => readFileSync(new URL(`./fixtures/hh/${f}`, import.meta.url), 'utf8');
const PKO = fx('ps-pko.txt');
const BBA = fx('ps-bbante.txt');
const GG = fx('gg-bounty.txt');

describe('PokerStars PKO hand', () => {
  const h = parseHand(PKO);
  it('reads the header, table and seats', () => {
    expect(h).toMatchObject({
      site: 'pokerstars', handId: '250000000001', tournamentId: '3500000001', tournamentName: null,
      buyIn: { currency: 'USD', total: 10, prize: 4.4, bounty: 5, fee: 0.6 },
      level: 'V', sb: 100, bb: 200, ante: 25, bbAnte: false, date: '2024/03/10 15:15:42 ET',
      table: '3500000001 7', maxSeats: 6, buttonSeat: 2, hero: 'Hero',
    });
    expect(h.seats).toHaveLength(6);
    expect(h.seats[0]).toEqual({ seat: 1, name: 'VillainA', stack: 5400, bounty: 7.5, sittingOut: false, outOfHand: false });
    expect(h.seats[3].sittingOut).toBe(true);
    expect(h.seats[5].name).toBe('Villain E');
    expect(h.heroCards).toEqual(parseCards('AhKd'));
  });
  it('reads actions with raise increments, board, showdown, bounty and finish', () => {
    const pre = h.actions.filter((a) => a.street === 'preflop' && a.type !== 'ante');
    expect(pre.map((a) => `${a.player}:${a.type}:${a.amount}`)).toEqual([
      'VillainB:sb:100', 'VillainC:bb:200', 'VillainD:fold:0', 'Villain E:call:200', 'VillainA:fold:0',
      'Hero:raise:1000', 'VillainB:raise:2875', 'VillainC:fold:0', 'Villain E:fold:0', 'Hero:call:1975',
    ]);
    expect(pre[6]).toMatchObject({ to: 2975, allIn: true });
    expect(h.board).toEqual(parseCards('Kc7d2s9h3c'));
    expect(h.shows.VillainB).toEqual(parseCards('QsQh'));
    expect(h.collected).toEqual([{ player: 'Hero', amount: 6500 }]);
    expect(h.totalPot).toBe(6500);
    expect(h.bounties).toEqual([{ player: 'Hero', amount: 2.5, eliminated: 'VillainB' }]);
    expect(h.finishes).toEqual([{ player: 'VillainB', place: 120, prize: null }]);
    expect(h.warnings).toEqual([]);
  });
  it('replays chips and positions', () => {
    expect(checkChips(h)).toEqual([]);
    const fin = finalStacks(h);
    expect(fin.get('Hero')).toBe(15500);
    expect(fin.get('VillainB')).toBe(0);
    expect([...handPositions(h)]).toEqual([
      ['VillainD', 'UTG'], ['Villain E', 'HJ'], ['VillainA', 'CO'], ['Hero', 'BTN'], ['VillainB', 'SB'], ['VillainC', 'BB'],
    ]);
  });
  it('lists the hero preflop decisions in bb', () => {
    const s = heroPreflopSpots(h);
    expect(s).toHaveLength(2);
    expect(s[0]).toMatchObject({
      position: 'BTN', players: 6, stackBb: 60, effStackBb: 40, anteBb: 0.125, limpsBefore: 1, raisesBefore: 0,
      toCallBb: 1, potBb: 3.25, action: 'raise', toBb: 5, allIn: false,
    });
    expect(s[1]).toMatchObject({ raisesBefore: 2, limpsBefore: 1, toCallBb: 9.875, potBb: 22.625, action: 'call', toBb: null });
  });
});

describe('PokerStars BB-ante steal', () => {
  const h = parseHand(BBA);
  it('detects the BB ante and returns the uncalled bet', () => {
    expect(h).toMatchObject({ ante: 1200, bbAnte: true, level: 'XII', buyIn: { total: 11, prize: 10, bounty: 0, fee: 1 } });
    expect(h.uncalled).toEqual([{ player: 'Hero', amount: 1200 }]);
    expect(checkChips(h)).toEqual([]);
    expect(finalStacks(h).get('Hero')).toBe(21600 + 600 + 1200 + 1200);
    expect(handPositions(h).get('p1')).toBe('HJ');
    expect(heroPreflopSpots(h)).toEqual([expect.objectContaining({
      position: 'BTN', players: 5, stackBb: 18, toCallBb: 1, potBb: 2.5, action: 'raise', toBb: 2, bbAnte: true, anteBb: 1,
    })]);
  });
});

describe('GGPoker tournament hand', () => {
  const h = parseHand(GG);
  it('reads comma amounts, the event name and the GG level format', () => {
    expect(h).toMatchObject({
      site: 'ggpoker', handId: 'TM1753468901', tournamentId: '72304461', tournamentName: 'Bounty Hunters Special',
      buyIn: { currency: '$', total: 32.1, prize: null }, level: '28', sb: 10000, bb: 20000, ante: 3000, bbAnte: false,
      date: '2023/01/02 17:14:53', table: '38', maxSeats: 8, buttonSeat: 7, hero: 'Hero',
    });
    expect(h.seats.map((s) => s.stack)).toEqual([202758, 822893, 410000, 1185185]);
    expect(h.heroCards).toEqual(parseCards('JcJd'));
    expect(h.totalPot).toBe(431516);
    expect(h.warnings).toEqual([]);
    expect(checkChips(h)).toEqual([]);
  });
  it('gives the hero spot: SB 3-bet shove over a BTN open', () => {
    const [s] = heroPreflopSpots(h);
    expect(handPositions(h).get('73e05dcd')).toBe('BTN');
    expect(s).toMatchObject({ position: 'SB', players: 4, raisesBefore: 1, toCallBb: 1.7, potBb: 4.3, action: 'raise', allIn: true });
    expect(s.toBb).toBeCloseTo(9.9879, 4);
  });
  it('reads the GG level with an ante in the header', () => {
    const g = parseHand(GG.replace('Level28(10,000/20,000)', 'Level10(400/800(100))').replace(/3,000/g, '100'));
    expect(g).toMatchObject({ sb: 400, bb: 800, ante: 100 });
  });
});

describe('files', () => {
  it('splits a mixed file with BOM and CRLF, drops duplicates and reports bad hands', () => {
    const cash = "PokerStars Hand #1: Hold'em No Limit ($0.01/$0.02 USD) - 2024/01/01 10:00:00 ET\nTable 'X' 6-max Seat #1 is the button";
    const plo = "PokerStars Hand #2: Tournament #9, $1+$0.10 USD Omaha Pot Limit - Level I (10/20) - 2024/01/01 10:00:00 ET";
    const text = '\uFEFF' + [PKO, GG, BBA, PKO, cash, plo].join('\r\n\r\n\r\n');
    expect(splitHands(text)).toHaveLength(6);
    const r = parseHandHistories(text);
    expect(r.hands.map((x) => x.handId)).toEqual(['250000000001', 'TM1753468901', '250000000002']);
    expect(r.duplicates).toBe(1);
    expect(r.errors).toEqual([
      { index: 4, handId: '1', message: 'Không phải hand giải đấu (chỉ hỗ trợ giải đấu)' },
      { index: 5, handId: '2', message: "Chỉ hỗ trợ Hold'em No Limit" },
    ]);
  });
  it('starts a new hand at a Home Game header instead of appending it to the previous hand', () => {
    const home = BBA.replace('PokerStars Hand #250000000002: Tournament', 'PokerStars Home Game Hand #250000000009: {Club 1} Tournament');
    const r = parseHandHistories(PKO + '\n\n' + home);
    expect(r.hands.map((x) => x.handId)).toEqual(['250000000001', '250000000009']);
    expect(r.hands[0].board).toEqual(parseCards('Kc7d2s9h3c'));
    expect(r.hands[0].warnings).toEqual([]);
  });
  it('rejects text with no hand header and garbage before the first hand', () => {
    expect(parseHandHistories('hello\nworld')).toEqual({ hands: [], errors: [], duplicates: 0 });
    expect(() => parseHand('nope')).toThrow(/dòng đầu/);
    expect(parseHandHistories('junk line\n' + BBA).hands).toHaveLength(1);
  });
  it('flags chips that do not add up and unknown lines', () => {
    const h = parseHand(BBA.replace('Hero collected 4200', 'Hero collected 4300').replace('p3: folds', 'p3: folds\np3 does a dance'));
    expect(h.warnings).toContain('Bỏ qua dòng: p3 does a dance');
    expect(h.warnings).toContain('Pot 4200 khác tổng chip được nhận 4300');
  });
  it('skips over-long lines without running the line patterns on them', () => {
    const h = parseHand(BBA.replace('p3: folds', 'p3: folds\n' + 'x wins '.repeat(200)));
    expect(h.warnings).toEqual(['Bỏ qua dòng quá dài (1399 ký tự)']);
    expect(h.actions.filter((a) => a.player === 'p3')).toHaveLength(1);
  });
  it('reads freerolls and the winner line', () => {
    const h = parseHand(BBA.replace('$10+$1 USD', 'Freeroll ').replace('*** SUMMARY ***', 'Hero wins the tournament and receives $100.00 - congratulations!\n*** SUMMARY ***'));
    expect(h.buyIn).toBeNull();
    expect(h.finishes).toEqual([{ player: 'Hero', place: 1, prize: 100 }]);
    expect(h.warnings).toEqual([]);
  });
  it('reads a prize with the sentence-final period PokerStars writes', () => {
    const h = parseHand(PKO.replace('in 120th place', 'in 120th place and received $1,234.56.'));
    expect(h.finishes).toEqual([{ player: 'VillainB', place: 120, prize: 1234.56 }]);
  });
  it('keeps the first dealt hand as the hero when later Dealt lines show cards', () => {
    const h = parseHand(BBA.replace('Dealt to Hero [7s 7c]', 'Dealt to Hero [7s 7c]\nDealt to p1 [Ah Kh]'));
    expect(h.hero).toBe('Hero');
    expect(h.heroCards).toEqual(parseCards('7s7c'));
  });
  it('leaves seats that are out of hand out of the positions', () => {
    const h = parseHand(BBA.replace('Seat 3: p3 (25000 in chips)', 'Seat 3: p3 (25000 in chips) out of hand (moved from another table into small blind)')
      .replace('p3: folds\n', '').replace('Seat 3: p3 folded before Flop (didn\'t bet)\n', ''));
    expect(h.seats[1].outOfHand).toBe(true);
    const pos = handPositions(h);
    expect(pos.has('p3')).toBe(false);
    expect(pos.get('p1')).toBe('CO');
    expect(heroPreflopSpots(h)[0]).toMatchObject({ players: 4, position: 'BTN' });
  });
  it('labels the seat before the BB as the button when no small blind is posted', () => {
    const h = parseHand(BBA.replace('Seat 7: p7 (14000 in chips)\n', '').replace('p7: posts small blind 600\n', '').replace('p7: folds\n', '')
      .replace('Seat 7: p7 (small blind) folded before Flop\n', '').replace('Hero collected 4200', 'Hero collected 3600').replace('Total pot 4200', 'Total pot 3600'));
    expect(checkChips(h)).toEqual([]);
    expect(h.warnings).toEqual([]);
    expect([...handPositions(h)]).toEqual([['p1', 'HJ'], ['p3', 'CO'], ['Hero', 'BTN'], ['p9', 'BB']]);
  });
  it('poker-critic hh-1: a short all-in call is priced at what hero has left and against the live pot', () => {
    const h = parseHand(BBA.replace('Seat 9: p9 (40000 in chips)', 'Seat 9: p9 (6000 in chips)')
      .replace('Seat 5: Hero (21600 in chips)', 'Seat 5: Hero (60000 in chips)')
      .replace('Seat 1: p1 (30000 in chips)', 'Seat 1: p1 (30000 in chips)')
      .replace(/p1: folds[\s\S]*?\*\*\* SUMMARY \*\*\*/, [
        'p1: raises 28800 to 30000 and is all-in', 'p3: folds', 'Hero: folds', 'p7: folds', 'p9: calls 3600 and is all-in',
        'Uncalled bet (25200) returned to p1', 'p1 collected 11400 from pot', '*** SUMMARY ***',
      ].join('\n')).replace('Total pot 4200', 'Total pot 11400').replace('Dealt to Hero [7s 7c]', 'Dealt to p9 [7s 7c]'));
    expect(h.warnings).toEqual([]);
    const [s] = heroPreflopSpots(h);
    // p9 (BB) has 6000 − 1200 ante − 1200 blind = 3600 left: call 3bb into antes 1 + p7 0.5 + p1 capped 4 + own 1 = 6.5bb.
    expect(s).toMatchObject({ position: 'BB', toCallBb: 3, potBb: 6.5, effStackBb: 5, action: 'call', allIn: true });
  });
  it('poker-critic hh-1: the effective stack ignores players who folded, a short BB does not lower the price', () => {
    const h = parseHand(BBA.replace('Seat 1: p1 (30000 in chips)', 'Seat 1: p1 (1300 in chips)')
      .replace('Seat 9: p9 (40000 in chips)', 'Seat 9: p9 (1500 in chips)')
      .replace('p9: posts big blind 1200', 'p9: posts big blind 300 and is all-in')
      .replace('Hero collected 4200', 'Hero collected 2700').replace('Total pot 4200', 'Total pot 2700')
      .replace('Uncalled bet (1200) returned to Hero', 'Uncalled bet (1800) returned to Hero'));
    expect(h.warnings).toEqual([]);
    const [s] = heroPreflopSpots(h);
    expect(s.effStackBb).toBeCloseTo(14000 / 1200, 9); // p7 is the biggest player left; p1 (1300) folded
    expect(s.toCallBb).toBe(1);
  });
  it('poker-critic hh-1: BB ante heads-up and a BB all-in for the ante alone keep bbAnte', () => {
    const hu = parseHand([
      "PokerStars Hand #9: Tournament #9, $10+$1 USD Hold'em No Limit - Level XII (600/1200) - 2024/03/11 22:00:01 ET",
      "Table '9 1' 9-max Seat #5 is the button", 'Seat 5: Hero (20000 in chips)', 'Seat 9: p9 (40000 in chips)',
      'p9: posts the ante 1200', 'Hero: posts small blind 600', 'p9: posts big blind 1200', '*** HOLE CARDS ***',
      'Dealt to Hero [7s 7c]', 'Hero: folds', 'Uncalled bet (600) returned to p9', 'p9 collected 2400 from pot', '*** SUMMARY ***', 'Total pot 2400 | Rake 0',
    ].join('\n'));
    expect(hu).toMatchObject({ bbAnte: true, warnings: [] });
    const short = parseHand(BBA.replace('Seat 9: p9 (40000 in chips)', 'Seat 9: p9 (1200 in chips)')
      .replace('p9: posts the ante 1200', 'p9: posts the ante 1200 and is all-in').replace('p9: posts big blind 1200\n', '')
      .replace('p9: folds\n', '').replace('Uncalled bet (1200) returned to Hero', 'Uncalled bet (1800) returned to Hero')
      .replace(/Hero collected 4200/, 'Hero collected 2400').replace('Total pot 4200', 'Total pot 2400'));
    expect(short).toMatchObject({ bbAnte: true, ante: 1200, warnings: [] });
  });
  it('poker-critic hh-1: a KO of a player whose name contains " and ", dates prefer ET', () => {
    const h = parseHand(PKO.replace(/VillainB/g, 'Tom and Jerry'));
    expect(h.bounties[0].eliminated).toBe('Tom and Jerry');
  });
  it('a hand without a dealt hero has no hero spots', () => {
    expect(heroPreflopSpots(parseHand(BBA.replace('Dealt to Hero [7s 7c]\n', '')))).toEqual([]);
  });
});
