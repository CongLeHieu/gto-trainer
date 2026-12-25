import { go } from './places';
import { planBar } from './trainerView';

/** The plan step being played (T-8), above the drills: its progress and the way back to the plan. */
export function PlanBar({ uid }: { uid: string }) {
  const { step } = planBar.use();
  if (!step || step.uid !== uid) return null;
  const over = step.of > 0 && step.done >= step.of;
  return (
    <div className="row small tp-bar">
      <span>{over && 'Xong: '}{step.title}{step.of > 0 && <> · <b>{step.done}/{step.of}</b></>}</span>
      <button className={over ? 'primary' : ''} onClick={() => { planBar.set({ back: true }); go('plan'); }}>Về kế hoạch</button>
      <span className="sr-only" role="status">{over && 'Xong bước này của kế hoạch'}</span>
    </div>
  );
}
