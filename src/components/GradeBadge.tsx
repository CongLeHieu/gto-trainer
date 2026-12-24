import type { ReactNode } from 'react';
import { DrillGrade, GRADE_LABELS } from '../lib/drill';

/**
 * Badge shapes (B-75): the brand's lacquer chip, breaking a little more with every grade, so a grade reads without its
 * colour. Chuẩn: whole chip with the check mark; Ổn: whole chip; Hơi lệch: a wedge chipped off; Sai: split in two;
 * Sai nặng: shards.
 */
const SHAPES: Record<DrillGrade, ReactNode> = {
  best: <path fillRule="evenodd" d="M8 .8a7.2 7.2 0 1 0 0 14.4A7.2 7.2 0 0 0 8 .8ZM6.9 11.6 3.6 8.3l1.5-1.5 1.8 1.8 4-4.2 1.5 1.5Z" />,
  correct: <path fillRule="evenodd" d="M8 .8a7.2 7.2 0 1 0 0 14.4A7.2 7.2 0 0 0 8 .8ZM8 5.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6Z" />,
  inaccuracy: <path d="M8 8 8 .8a7.2 7.2 0 1 0 7.2 7.2Z" />,
  mistake: <path d="M9.2.9 6 7l2.2 1.6-3 6A7.2 7.2 0 0 1 9.2.9ZM11.4 1.7a7.2 7.2 0 0 1-4 13.4l3-6L8.2 7.5Z" />,
  blunder: <path d="M1 6.2 5.6 1l1.2 5.2Zm8-5.4 5.4 3.4-5 2.4ZM1.2 8.8l5 .2-1.4 5Zm7.4.2 6.2-1.2-1.6 5Zm-1.2 1.8 2.8 3.8-4 .4Z" />,
};

/** The grade of a decision as a chip shape and its Vietnamese name; `children`: what follows the name (a count). */
export function GradeBadge({ grade, children }: { grade: DrillGrade; children?: ReactNode }) {
  return (
    <span className={`dr-grade dr-g-${grade}`}>
      <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false">{SHAPES[grade]}</svg>
      {GRADE_LABELS[grade]}{children !== undefined && <> {children}</>}
    </span>
  );
}
