// Parser for PokerStars and GGPoker tournament hand histories (No-Limit Hold'em, English client text) — ROADMAP
// phase 7, part 1. Pure: text in, structured hands out, with a chip-accounting replay that checks every hand adds up.
// Comparing hero decisions to solved spots (EV loss) builds on `heroPreflopSpots` in a later step.
import { parseCards } from './cards';
import { positionLabels } from './chips';

export type Site = 'pokerstars' | 'ggpoker';
export type Street = 'preflop' | 'flop' | 'turn' | 'river';
export type ActionType = 'ante' | 'sb' | 'bb' | 'fold' | 'check' | 'call' | 'bet' | 'raise';

export interface HHSeat {
  seat: number;
  name: string;
  /** Chips at the start of the hand, before antes and blinds. */
  stack: number;
  /** Bounty shown on the seat line (PokerStars KO / PKO), in the buy-in currency. */
  bounty: number | null;
  sittingOut: boolean;
  /** PokerStars "out of hand (moved from another table ...)": seated but not dealt in this hand. */
  outOfHand: boolean;
}

export interface HHAction {
  street: Street;
  player: string;
  type: ActionType;
  /** Chips this action puts in the pot (a raise: only the chips added, not the raise-to total). */
  amount: number;
  /** Raises: the player's total commitment on this street after the raise. */
  to: number | null;
  allIn: boolean;
}

export interface BuyIn {
  currency: string;
  total: number;
  /** Parts when the header splits them ("$4.40+$5+$0.60": prize 4.40, bounty 5, fee 0.60), else null. */
  prize: number | null;
  bounty: number | null;
  fee: number | null;
}

export interface ParsedHand {
  site: Site;
  handId: string;
  tournamentId: string;
  /** GGPoker names the event in the header ("Bounty Hunters Special"); PokerStars does not. */
  tournamentName: string | null;
  /** Null for a freeroll or a buy-in the header does not state. */
  buyIn: BuyIn | null;
  level: string | null;
  sb: number;
  bb: number;
  /** Largest ante one player posted (a BB ante: the BB's whole ante). */
  ante: number;
  /** Only the big blind posted an ante (BB-ante structure). */
  bbAnte: boolean;
  /** Date and time as written in the header ("2024/01/15 20:30:00 ET"). */
  date: string | null;
  table: string;
  maxSeats: number | null;
  buttonSeat: number;
  seats: HHSeat[];
  hero: string | null;
  heroCards: number[] | null;
  actions: HHAction[];
  board: number[];
  shows: Record<string, number[]>;
  collected: { player: string; amount: number }[];
  uncalled: { player: string; amount: number }[];
  totalPot: number | null;
  rake: number | null;
  /** Money won for knockouts ("wins the $5 bounty for eliminating X"). */
  bounties: { player: string; amount: number; eliminated: string }[];
  finishes: { player: string; place: number | null; prize: number | null }[];
  /** Lines the parser skipped or numbers that did not add up; the hand is still usable. */
  warnings: string[];
}

export interface ParseError {
  /** 0-based index of the hand in the input. */
  index: number;
  handId: string | null;
  message: string;
}

export interface ParseResult {
  hands: ParsedHand[];
  errors: ParseError[];
  /** Hands dropped because the same site + hand id was already parsed. */
  duplicates: number;
}

/** A money amount without a sentence's trailing period ("received $5.00." → "$5.00"). */
const MONEY = String.raw`[$€£]?\d[\d,]*(?:\.\d+)?`;
// Every PokerStars header form starts a new hand, so a Home Game or legacy "Game #" hand is never glued onto the one before.
const HEADER = /^(PokerStars (?:Zoom |Home Game )?(?:Hand|Game)|Poker Hand) #(\w+):\s*(.*)$/;
const MAX_WARNINGS = 20;
/** Longer lines are skipped unread: no real hand-history line comes close, and it bounds regex work on pasted junk. */
const MAX_LINE = 500;

/** A chip or money amount: "1,185,185", "32.10", "$4.40". */
function num(s: string): number {
  const n = Number(s.replace(/[^\d.]/g, ''));
  if (!Number.isFinite(n) || !/\d/.test(s)) throw new Error(`Số không hợp lệ: ${s}`);
  return n;
}

/** Split a file (one or many hands, any line endings, optional BOM) into the text of each hand. */
export function splitHands(text: string): string[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const out: string[][] = [];
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (HEADER.test(line.trimStart())) out.push([line.trimStart()]);
    else if (out.length) out[out.length - 1].push(line);
  }
  return out.map((l) => l.join('\n').trim());
}

/** Parse every hand in `text`. A hand that cannot be read becomes an error; the others still parse. */
export function parseHandHistories(text: string): ParseResult {
  const hands: ParsedHand[] = [];
  const errors: ParseError[] = [];
  const seen = new Set<string>();
  let duplicates = 0;
  splitHands(text).forEach((chunk, index) => {
    try {
      const h = parseHand(chunk);
      const key = `${h.site}:${h.handId}`;
      if (seen.has(key)) duplicates++;
      else {
        seen.add(key);
        hands.push(h);
      }
    } catch (e) {
      errors.push({ index, handId: HEADER.exec(chunk.split('\n', 1)[0])?.[2] ?? null, message: e instanceof Error ? e.message : String(e) });
    }
  });
  return { hands, errors, duplicates };
}

function parseBuyIn(desc: string): { buyIn: BuyIn | null; name: string | null } {
  if (/freeroll/i.test(desc)) return { buyIn: null, name: desc.replace(/\s*freeroll\s*/i, '').trim() || null };
  // PokerStars: "$10+$1 USD", "$4.40+$5+$0.60 USD", "1000+100" (play money).
  const split = /([$€£]?)(\d[\d,]*(?:\.\d+)?)((?:\+[$€£]?\d[\d,]*(?:\.\d+)?)+)(?:\s+([A-Z]{3}))?/.exec(desc);
  if (split) {
    const parts = [split[2], ...split[3].split('+').slice(1)].map(num);
    const total = Math.round(parts.reduce((a, b) => a + b, 0) * 100) / 100;
    const [prize, bounty, fee] = parts.length === 3 ? parts : [parts[0], 0, parts[parts.length - 1]];
    const name = desc.slice(0, split.index).trim();
    return { buyIn: { currency: split[4] ?? split[1], total, prize, bounty, fee }, name: name || null };
  }
  // GGPoker: "Bounty Hunters Special $32.10" — one total after the event name.
  const single = /([$€£])(\d[\d,]*(?:\.\d+)?)\s*$/.exec(desc);
  if (single) {
    const name = desc.slice(0, single.index).trim();
    return { buyIn: { currency: single[1], total: num(single[2]), prize: null, bounty: null, fee: null }, name: name || null };
  }
  return { buyIn: null, name: desc.trim() || null };
}

const ACTION = /^(.+?): (posts the ante|posts small blind|posts big blind|folds|checks|calls|bets|raises)(?: (.*))?$/;
const STREET = /^\*\*\* (HOLE CARDS|FLOP|TURN|RIVER|SHOW ?DOWN|SUMMARY) \*\*\*(.*)$/;
const SEAT = /^Seat (\d+): (.+?) \(([\d,.]+) in chips(?:, ([$€£]?[\d,.]+) bounty)?\)(.*)$/;
const KO = new RegExp(`^(.+?) wins (?:the )?(${MONEY}) (?:bounty )?for (?:eliminating|splitting the elimination of) (.+?)(?: and .*)?$`);
const FINISH = new RegExp(`^(.+?) finished the tournament(?: in (\\d+)(?:st|nd|rd|th) place)?(?: and received (${MONEY}))?`);
const WIN = new RegExp(`^(.+?) wins the tournament(?: and receives (${MONEY}))?`);
const IGNORE = [
  / said, "/, /: (?:is sitting out|sits out|has timed out|is disconnected|is connected|has returned|mucks hand|doesn't show hand)/,
  / (?:has timed out|is disconnected|is connected|has returned|joins the table|leaves the table|will be allowed to play)/,
  /^\S+ (?:is sitting out|has returned)$/, /: shows \[/, /^Dealt to /, /^Hand was run /,
];

/** Parse one hand (its text from the header line to the summary). Throws for a hand it cannot read. */
export function parseHand(text: string): ParsedHand {
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  const head = HEADER.exec(lines[0] ?? '');
  if (!head) throw new Error('Không nhận ra dòng đầu của hand (PokerStars hoặc GGPoker)');
  const site: Site = head[1] === 'Poker Hand' ? 'ggpoker' : 'pokerstars';
  const handId = head[2];
  const rest = head[3];
  const tour = /Tournament #(\d+),\s*(.*?)\s*Hold'em No Limit/.exec(rest);
  if (!tour) {
    if (!/Tournament #/.test(rest)) throw new Error('Không phải hand giải đấu (chỉ hỗ trợ giải đấu)');
    throw new Error("Chỉ hỗ trợ Hold'em No Limit");
  }
  const { buyIn, name } = parseBuyIn(tour[2]);
  const lvl = /Level\s*([^\s(]+)\s*\(([\d,.]+)\/([\d,.]+)(?:\(([\d,.]+)\))?\)/.exec(rest);
  if (!lvl) throw new Error('Không đọc được mức blind (Level) ở dòng đầu');
  // PokerStars may write the client's zone then "[... ET]": prefer ET so dates from one account share a zone.
  const dates = [...rest.matchAll(/(\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2}:\d{2}(?: [A-Z]{2,4})?)/g)].map((m) => m[1]);
  const date = dates.find((d) => d.endsWith(' ET')) ?? dates[0] ?? null;

  const tableLine = /^Table '([^']*)'\s+(?:(\d+)-max\s+)?.*?Seat #(\d+) is the button/.exec(lines[1] ?? '');
  if (!tableLine) throw new Error('Không đọc được dòng Table / nút Button');

  const hand: ParsedHand = {
    site, handId, tournamentId: tour[1], tournamentName: site === 'ggpoker' ? name : null, buyIn,
    level: lvl[1], sb: num(lvl[2]), bb: num(lvl[3]), ante: lvl[4] ? num(lvl[4]) : 0, bbAnte: false, date,
    table: tableLine[1], maxSeats: tableLine[2] ? Number(tableLine[2]) : null, buttonSeat: Number(tableLine[3]),
    seats: [], hero: null, heroCards: null, actions: [], board: [], shows: {}, collected: [], uncalled: [],
    totalPot: null, rake: null, bounties: [], finishes: [], warnings: [],
  };
  const warn = (m: string) => {
    if (hand.warnings.length < MAX_WARNINGS) hand.warnings.push(m);
  };

  let street: Street = 'preflop';
  let section: 'seats' | 'actions' | 'summary' = 'seats';
  const committed = new Map<string, number>(); // chips put in on the current street (not antes)
  const names = new Set<string>();

  for (const line of lines.slice(2)) {
    if (line.length > MAX_LINE) {
      warn(`Bỏ qua dòng quá dài (${line.length} ký tự)`);
      continue;
    }
    const st = STREET.exec(line);
    if (st) {
      const tag = st[1];
      if (tag === 'SUMMARY') section = 'summary';
      else {
        section = 'actions';
        if (tag === 'FLOP' || tag === 'TURN' || tag === 'RIVER') {
          street = tag.toLowerCase() as Street;
          committed.clear();
          const cards = [...st[2].matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]).join(' ');
          hand.board = parseCards(cards);
        }
      }
      continue;
    }

    if (section === 'seats') {
      const s = SEAT.exec(line);
      if (s) {
        hand.seats.push({
          seat: Number(s[1]), name: s[2], stack: num(s[3]), bounty: s[4] ? num(s[4]) : null,
          sittingOut: /sitting out/.test(s[5]), outOfHand: /out of hand/.test(s[5]),
        });
        names.add(s[2]);
        continue;
      }
    }

    if (section !== 'summary') {
      const a = ACTION.exec(line);
      if (a && names.has(a[1])) {
        const [, player, verb, args = ''] = a;
        const allIn = /and is all-in/.test(args);
        const prev = committed.get(player) ?? 0;
        let act: HHAction;
        if (verb === 'posts the ante') act = { street, player, type: 'ante', amount: num(args.split(' ')[0]), to: null, allIn };
        else if (verb === 'folds' || verb === 'checks') act = { street, player, type: verb === 'folds' ? 'fold' : 'check', amount: 0, to: null, allIn: false };
        else if (verb === 'raises') {
          const m = /^([\d,.]+) to ([\d,.]+)/.exec(args);
          if (!m) throw new Error(`Không đọc được: ${line}`);
          const to = num(m[2]);
          act = { street, player, type: 'raise', amount: to - prev, to, allIn };
        } else {
          const type: ActionType = verb === 'posts small blind' ? 'sb' : verb === 'posts big blind' ? 'bb' : verb === 'calls' ? 'call' : 'bet';
          act = { street, player, type, amount: num(args.split(' ')[0]), to: null, allIn };
        }
        if (act.type !== 'ante') committed.set(player, prev + act.amount);
        hand.actions.push(act);
        continue;
      }
      const dealt = /^Dealt to (.+?)(?: \[([^\]]+)\])?$/.exec(line);
      if (dealt && dealt[2] && hand.hero === null) {
        hand.hero = dealt[1];
        hand.heroCards = parseCards(dealt[2]);
        continue;
      }
      const unc = /^Uncalled bet \(([\d,.]+)\) returned to (.+)$/.exec(line);
      if (unc) {
        hand.uncalled.push({ player: unc[2], amount: num(unc[1]) });
        continue;
      }
      const shows = /^(.+?): shows \[([^\]]+)\]/.exec(line);
      if (shows) {
        hand.shows[shows[1]] = parseCards(shows[2]);
        continue;
      }
    }

    const col = /^(.+?) collected ([\d,.]+) from /.exec(line);
    if (col && names.has(col[1])) {
      if (section !== 'summary') hand.collected.push({ player: col[1], amount: num(col[2]) });
      continue;
    }
    const pot = /^Total pot ([\d,.]+).*?\|\s*Rake ([\d,.]+)/.exec(line);
    if (pot) {
      hand.totalPot = num(pot[1]);
      hand.rake = num(pot[2]);
      continue;
    }
    const ko = KO.exec(line);
    if (ko) {
      // " and their own bounty increases…" ends the name, but a seat name may itself contain " and ".
      const tail = /(?:eliminating|elimination of) (.*)$/.exec(line)![1];
      const seat = [...names].filter((n) => tail === n || tail.startsWith(`${n} `)).sort((x, y) => y.length - x.length)[0];
      hand.bounties.push({ player: ko[1], amount: num(ko[2]), eliminated: seat ?? ko[3] });
      continue;
    }
    const fin = FINISH.exec(line);
    if (fin) {
      hand.finishes.push({ player: fin[1], place: fin[2] ? Number(fin[2]) : null, prize: fin[3] ? num(fin[3]) : null });
      continue;
    }
    const win = WIN.exec(line);
    if (win) {
      hand.finishes.push({ player: win[1], place: 1, prize: win[2] ? num(win[2]) : null });
      continue;
    }
    if (section === 'summary' || IGNORE.some((r) => r.test(line))) continue;
    warn(`Bỏ qua dòng: ${line}`);
  }

  if (!hand.seats.length) throw new Error('Hand không có dòng Seat nào');
  const antes = hand.actions.filter((a) => a.type === 'ante');
  if (antes.length) {
    hand.ante = Math.max(...antes.map((a) => a.amount));
    // The BB by position too: a BB all-in for the ante alone posts no big blind line.
    hand.bbAnte = antes.length === 1 && handPositions(hand).get(antes[0].player) === 'BB';
  }
  for (const m of checkChips(hand)) warn(m);
  return hand;
}

/**
 * Replay the chip flow: every action must be covered by the player's stack, the pot (contributions minus uncalled
 * bets) must equal what was collected plus rake and, when stated, the header's total pot. Returns the mismatches.
 */
export function checkChips(hand: ParsedHand): string[] {
  const out: string[] = [];
  const stack = new Map(hand.seats.map((s) => [s.name, s.stack]));
  let pot = 0;
  for (const a of hand.actions) {
    const left = stack.get(a.player) ?? 0;
    if (a.amount < 0 || a.amount > left + 1e-9) out.push(`${a.player} ${a.type} ${a.amount} vượt quá số chip còn lại (${left})`);
    stack.set(a.player, left - a.amount);
    pot += a.amount;
  }
  for (const u of hand.uncalled) pot -= u.amount;
  const won = hand.collected.reduce((s, c) => s + c.amount, 0) + (hand.rake ?? 0);
  if (Math.abs(pot - won) > 1e-6) out.push(`Pot ${pot} khác tổng chip được nhận ${won}`);
  if (hand.totalPot !== null && Math.abs(hand.totalPot - pot) > 1e-6) out.push(`Total pot ${hand.totalPot} khác pot tính lại ${pot}`);
  return out;
}

/** Each player's stack after the hand (start − contributions + uncalled bets + winnings). */
export function finalStacks(hand: ParsedHand): Map<string, number> {
  const st = new Map(hand.seats.map((s) => [s.name, s.stack]));
  const add = (p: string, x: number) => st.set(p, (st.get(p) ?? 0) + x);
  for (const a of hand.actions) add(a.player, -a.amount);
  for (const u of hand.uncalled) add(u.player, u.amount);
  for (const c of hand.collected) add(c.player, c.amount);
  return st;
}

/**
 * Position label of every player dealt in (stack > 0, not out of hand), the action order of positionLabels: the big blind poster
 * closes the order (else the second seat after the button), so a heads-up hand is SB (button) / BB.
 */
export function handPositions(hand: ParsedHand): Map<string, string> {
  const dealt = hand.seats.filter((s) => s.stack > 0 && !s.outOfHand).sort((a, b) => a.seat - b.seat);
  const n = dealt.length;
  if (n < 2) return new Map(dealt.map((s) => [s.name, 'BTN']));
  const bbName = hand.actions.find((a) => a.type === 'bb')?.player;
  let bbIdx = dealt.findIndex((s) => s.name === bbName);
  if (bbIdx < 0) {
    const btn = Math.max(0, dealt.findIndex((s) => s.seat >= hand.buttonSeat));
    bbIdx = (btn + (n === 2 ? 1 : 2)) % n;
  }
  // Dead small blind (no SB posted, the button sits right before the BB): no one holds the SB position.
  const deadSb = n > 2 && !hand.actions.some((a) => a.type === 'sb') && dealt[(bbIdx + n - 1) % n].seat === hand.buttonSeat;
  const labels = deadSb ? positionLabels(n + 1).filter((l) => l !== 'SB') : positionLabels(n);
  return new Map(labels.map((l, p) => [dealt[(bbIdx + 1 + p) % n].name, l]));
}

/** One preflop decision of the hero, in big blinds: the input a later EV-loss check compares with a solved spot. */
export interface HeroPreflopSpot {
  handId: string;
  position: string;
  players: number;
  heroCards: number[];
  /** Hero's stack at the start of the hand (before antes and blinds), in bb. */
  stackBb: number;
  /** min(hero, largest opponent still in the hand at this decision), start-of-hand stacks, in bb. */
  effStackBb: number;
  anteBb: number;
  bbAnte: boolean;
  /** Raises (all-ins included) and limps before this decision. */
  raisesBefore: number;
  limpsBefore: number;
  /**
   * Chips hero must add to call, in bb (0 = may check or open): at least the full big blind even when the BB posted
   * short all-in, at most what hero has left (a short all-in call).
   */
  toCallBb: number;
  /** The pot hero can win before acting, in bb: antes plus every bet capped at hero's own all-in amount. */
  potBb: number;
  action: 'fold' | 'check' | 'call' | 'raise';
  /** For a raise: hero's total preflop commitment after it, in bb. */
  toBb: number | null;
  allIn: boolean;
  /** Start-of-hand stacks (bb) of every player dealt in, in action order (handPositions), and hero's index there. */
  stacksBb: number[];
  heroIndex: number;
  /** The first raiser before this decision (index in stacksBb), his raise-to (bb) and whether it was all-in; null when unopened. */
  opener: { index: number; toBb: number; allIn: boolean } | null;
  /** The second raise before this decision, a 3-bet: like `opener`; null before one. */
  threeBet: { index: number; toBb: number; allIn: boolean } | null;
  /** The first limper before this decision (index in stacksBb); null when nobody limped. */
  limper: number | null;
  /** Calls of a raise (cold calls) before this decision. */
  callsBefore: number;
  /** Who made them (index in stacksBb), and the raises there were by then. */
  callers: { index: number; raises: number }[];
  /** The first raiser folded before this decision. */
  openerFolded: boolean;
}

/** Hero's voluntary preflop decisions (blinds and antes are not decisions). Empty when the hero is unknown. */
export function heroPreflopSpots(hand: ParsedHand): HeroPreflopSpot[] {
  const { hero, heroCards, bb } = hand;
  if (!hero || !heroCards || !(bb > 0)) return [];
  const pos = handPositions(hand);
  const heroSeat = hand.seats.find((s) => s.name === hero);
  if (!heroSeat || !pos.has(hero)) return [];
  const startStack = new Map(hand.seats.map((s) => [s.name, s.stack]));
  const folded = new Set<string>();
  const committed = new Map<string, number>();
  let antes = 0;
  let heroLeft = heroSeat.stack;
  let level = 0; // largest preflop commitment so far
  let raises = 0;
  let limps = 0;
  const callers: HeroPreflopSpot['callers'] = [];
  let opener: HeroPreflopSpot['opener'] = null;
  let threeBet: HeroPreflopSpot['threeBet'] = null;
  let limper: number | null = null;
  const order = [...pos.keys()];
  const stacksBb = order.map((p) => (startStack.get(p) ?? 0) / bb);
  const heroIndex = order.indexOf(hero);
  const out: HeroPreflopSpot[] = [];
  for (const a of hand.actions) {
    if (a.street !== 'preflop') break;
    const prev = committed.get(a.player) ?? 0;
    if (a.player === hero && a.type !== 'ante' && a.type !== 'sb' && a.type !== 'bb') {
      const cap = prev + heroLeft;
      let live = antes;
      for (const c of committed.values()) live += Math.min(c, cap);
      const opp = [...pos.keys()].filter((p) => p !== hero && !folded.has(p)).map((p) => startStack.get(p) ?? 0);
      out.push({
        handId: hand.handId, position: pos.get(hero)!, players: pos.size, heroCards,
        stackBb: heroSeat.stack / bb, effStackBb: Math.min(heroSeat.stack, opp.length ? Math.max(...opp) : 0) / bb,
        anteBb: hand.ante / bb, bbAnte: hand.bbAnte, raisesBefore: raises, limpsBefore: limps,
        toCallBb: Math.min(heroLeft, Math.max(0, Math.max(level, bb) - prev)) / bb, potBb: live / bb,
        action: a.type === 'bet' ? 'raise' : (a.type as HeroPreflopSpot['action']),
        toBb: a.type === 'raise' || a.type === 'bet' ? (prev + a.amount) / bb : null, allIn: a.allIn,
        stacksBb, heroIndex, opener, threeBet, limper, callsBefore: callers.length, callers: callers.slice(), openerFolded: opener !== null && folded.has(order[opener.index]),
      });
    }
    if (a.player === hero) heroLeft -= a.amount;
    if (a.type === 'fold') folded.add(a.player);
    if (a.type === 'ante') {
      antes += a.amount;
      continue;
    }
    const now = prev + a.amount;
    committed.set(a.player, now);
    if (a.type === 'raise' || a.type === 'bet') {
      if (!raises) opener = { index: order.indexOf(a.player), toBb: now / bb, allIn: a.allIn };
      else if (raises === 1) threeBet = { index: order.indexOf(a.player), toBb: now / bb, allIn: a.allIn };
      raises++;
    } else if (a.type === 'call') {
      if (raises === 0) {
        limps++;
        limper ??= order.indexOf(a.player);
      } else callers.push({ index: order.indexOf(a.player), raises });
    }
    level = Math.max(level, now);
  }
  return out;
}
