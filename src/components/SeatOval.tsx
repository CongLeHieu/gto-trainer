// The oval table of the practice screens (look "men lam", docs/DESIGN-TOKENS.md): a porcelain plate with a painted
// lotus-petal rim. The player always sits at the bottom with the cards on the rim; the others follow clockwise, the
// dealer button and the chips in front of each seat are drawn. Seats stay in action order in the DOM.
import type { CSSProperties, ReactNode } from 'react';
import { buttonPos } from '../lib/chips';
import { fmtBb } from './display';
import { ovalPetals, seatAngle } from './oval';
import './seatOval.css';

export interface OvalSeat {
  label: string;
  /** Before blinds and antes, as the prompt says it. */
  stack: number;
  /** What the seat did, in words; shown at the player's own seat, read out at the others (card backs and chips show it). */
  act: string;
  /** Still holds cards / has every chip in front of it. */
  inHand: boolean;
  allIn?: boolean;
  /** Chips in front of the seat (blind or bet), bb. */
  bet: number;
  /** Next to the label of the player's own seat (seat number). */
  note?: ReactNode;
  bounty?: number | null;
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

export function SeatOval({ seats, hero, pot, antes, children }: { seats: OvalSeat[]; hero: number; /** Every chip on the table, antes included. */ pot: number; antes: number; children: ReactNode }) {
  const n = seats.length;
  const button = buttonPos(n);
  const at = (pos: number) => {
    const a = seatAngle((pos - hero + n) % n, n);
    return { '--x': (-Math.sin(a)).toFixed(3), '--y': Math.cos(a).toFixed(3) } as CSSProperties;
  };
  return (
    <div className="ov-box"><div className="ov" role="group" aria-label="Bàn">
      {ART.map((p) => <Plate key={p.name} {...p} />)}
      <div role="list">
      {seats.map((s, pos) => (
        <div key={s.label} role="listitem" className={`dr-seat${pos === hero ? ' dr-hero' : !s.inHand ? ' dr-fold' : s.allIn ? ' dr-shove' : ''}`} style={at(pos)}>
          <b>{s.label}{s.inHand && pos !== hero && <i className="ov-cards" aria-hidden="true" />}{pos === button && <i className="ov-button" role="img" aria-label="giữ button">D</i>}</b>
          {pos === hero && s.note}
          {/* All-in: the chips are in front of the seat, not behind it. */}
          {s.allIn ? <span className="ov-stack dr-act">all-in</span> : <span className="ov-stack">{fmtBb(s.stack)}bb</span>}
          {s.bounty != null && <span className="dr-bounty"><span className="sr-only">bounty</span><span aria-hidden="true">KO</span> {fmtBb(s.bounty)}×</span>}
          <span className={pos === hero ? 'dr-act' : 'dr-act sr-only'}>{s.act}</span>
          {s.bet > 0 && <span className="sr-only">đã đặt {fmtBb(s.bet)}bb</span>}
        </div>
      ))}
      </div>
      <span className="ov-pot"><span>{antes > 0 ? 'Pot, có ante' : 'Pot'}</span> {fmtBb(pot)}bb</span>
      <div aria-hidden="true">
        {seats.map((s, pos) => s.bet > 0 && <span key={s.label} className="ov-bet" style={at(pos)}>{fmtBb(s.bet)}</span>)}
      </div>
      <div className="hand">{children}</div>
    </div></div>
  );
}
