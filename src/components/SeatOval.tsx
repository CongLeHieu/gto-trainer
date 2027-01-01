// The oval table of the practice screens (look "men lam", docs/DESIGN-TOKENS.md): a porcelain plate with a painted
// lotus-petal rim. The player always sits at the bottom with the cards on the rim; the others follow clockwise, the
// dealer button and the chips in front of each seat are drawn. Seats stay in action order in the DOM.
import type { CSSProperties, ReactNode } from 'react';
import { buttonPos } from '../lib/chips';
import { cardToString } from '../lib/cards';
import { Card } from './Card';
import { fmtBb } from './display';
import { ovalPetals, seatAngle } from './oval';
import './seatOval.css';

export interface OvalSeat {
  label: string;
  /** Chips left behind, the ones in front of the seat (`bet`) not among them; once the hand is over, with what it won. */
  stack: number;
  /** What the seat did, in words; shown at the player's own seat, read out at the others unless `say` (card backs and chips show it). */
  act: string;
  /** Show `act` at the seat: a played hand, where the chips alone do not tell a raise from a call. */
  say?: boolean;
  /** Cards turned up. */
  cards?: readonly number[] | null;
  /** Still holds cards / has every chip in front of it. */
  inHand: boolean;
  allIn?: boolean;
  /** Chips in front of the seat (blind or bet), bb. */
  bet: number;
  /** Who sits there, before the position. */
  name?: string;
  /** Next to the label of the seat (seat number). */
  note?: ReactNode;
  /** Worth of the bounty, as text ("1.5×"). */
  bounty?: string | null;
}

/** Plates of the two layouts (viewBox px): about square on a phone, wide from 480px of room on (seatOval.css). */
const PLATES = [['tall', 342, 340, 20], ['wide', 560, 330, 24]] as const;
const ART = PLATES.map(([name, w, h, rail]) => ({ name, w, h, rail, ...ovalPetals(w, h, rail) }));

function Plate({ name, w, h, rail, line, fill }: (typeof ART)[number]) {
  const ring = (d: number, sw: number) => <ellipse cx={w / 2} cy={h / 2} rx={w / 2 - 2 - d} ry={h / 2 - 2 - d} strokeWidth={sw} />;
  return (
    <svg className={`ov-plate ov-${name}`} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true" focusable="false" fill="none" stroke="var(--brand)">
      <ellipse cx={w / 2} cy={h / 2} rx={w / 2 - 2} ry={h / 2 - 2} fill="var(--panel)" strokeWidth="2" />
      <path d={line} strokeWidth="1.2" />
      <path d={fill} fill="var(--brand)" stroke="none" />
      {ring(rail + 4, 1)}
      {ring(rail + 8, 2.2)}
    </svg>
  );
}

/** Slots for the cards to come, when a street is played. */
const SLOTS = [0, 1, 2, 3, 4];

/** `board`: the hand is played past the flop (empty: no flop yet); the chips of a street then stand at the seats, where the board leaves room. */
export function SeatOval({ seats, hero, pot, antes = 0, potLabel = antes > 0 ? 'Pot, có ante' : 'Pot', board, button = buttonPos(seats.length), label = 'Bàn', children }: {
  seats: OvalSeat[]; hero: number; /** Every chip on the table, antes included. */ pot: number; antes?: number; potLabel?: string; board?: readonly number[]; /** Index of the seat with the dealer button; −1: nobody shown here. */ button?: number; label?: string; children: ReactNode;
}) {
  const n = seats.length;
  const at = (pos: number) => {
    const a = seatAngle((pos - hero + n) % n, n);
    return { '--x': (-Math.sin(a)).toFixed(3), '--y': Math.cos(a).toFixed(3) } as CSSProperties;
  };
  return (
    <div className="ov-box"><div className={`ov${n <= 3 ? ' ov-few' : ''}${board?.length ? ' ov-street' : ''}`} role="group" aria-label={label}>
      {ART.map((p) => <Plate key={p.name} {...p} />)}
      <div role="list">
      {seats.map((s, pos) => (
        <div key={s.label} role="listitem" className={`dr-seat${pos === hero ? ' dr-hero' : !s.inHand ? ' dr-fold' : s.allIn ? ' dr-shove' : ''}${s.cards && pos !== hero ? ' ov-open' : ''}`} style={at(pos)}>
          <b>{s.name && `${s.name} · `}{s.label}{s.inHand && pos !== hero && !s.cards && <i className="ov-cards" aria-hidden="true" />}{pos === button && <i className="ov-button" role="img" aria-label="giữ button">D</i>}</b>
          {s.note}
          {s.cards && pos !== hero && <span className="ov-shown" role="img" aria-label={s.cards.map(cardToString).join(' ')}>{s.cards.map((c) => <Card key={c} c={c} />)}</span>}
          {/* All-in: the chips are in front of the seat, not behind it. */}
          {s.allIn ? !s.say && <span className="ov-stack dr-act">all-in</span> : <span className="ov-stack">{fmtBb(s.stack)}bb</span>}
          {s.bounty != null && <span className="dr-bounty"><span className="sr-only">bounty</span><span aria-hidden="true">KO</span> {s.bounty}</span>}
          {s.act && <span className={pos === hero || (s.say && !(s.cards && s.inHand)) ? 'dr-act' : 'dr-act sr-only'}>{s.act}</span>}
          {s.bet > 0 && <span className="sr-only">đã đặt {fmtBb(s.bet)}bb</span>}
        </div>
      ))}
      </div>
      <div className="ov-mid">
        {!!board?.length && (
          <div className="ov-board" role="img" aria-label={`Board ${board.map(cardToString).join(' ')}`}>
            {SLOTS.map((i) => (board[i] === undefined ? <span key={i} className="card ov-slot" /> : <Card key={i} c={board[i]} />))}
          </div>
        )}
        <span className="ov-pot"><span>{potLabel}</span> {fmtBb(Math.round(10 * pot) / 10)}bb</span>
      </div>
      <div aria-hidden="true">
        {seats.map((s, pos) => s.bet > 0 && !s.cards && <span key={s.label} className="ov-bet" style={at(pos)}>{fmtBb(s.bet)}</span>)}
      </div>
      <div className="hand" role="group" aria-label="Bài của bạn">{children}</div>
    </div></div>
  );
}
