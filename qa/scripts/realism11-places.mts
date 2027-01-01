// The hero and a player with MORE chips go out in the same hand at one table: who gets the better place? npx vite-node qa/scripts/realism11-places.mts
import { dealPlan, defaultRunConfig, finishHand, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType, withFieldSize } from '../../src/lib/tournament';
const s = { ...withEventType(withFieldSize(sitePreset('live'), 1000), 'freezeout'), tableSize: 9 };
for (const start of ['early','nearBubble','bubble','finalTable'] as const) { let wrong = 0, n = 0, ex = '', dup = 0;
 for (let seed = 1; seed <= 400; seed++) { let st; try { st = startRun(s, { ...defaultRunConfig(s), start: start as never, avgBb: 20 as never }, seed); } catch (e) { ex = String(e); break; }
  const plan = dealPlan(st), h = plan.heroPos, v = plan.stacks.map((x, p) => [x, p]).filter(([x, p]) => p !== h && x > plan.stacks[h] + 1)[0]; if (!v) continue;
  const w = plan.stacks.findIndex((_, p) => p !== h && p !== v[1]), final = plan.stacks.slice(); final[w] += final[h] + final[v[1]]; final[h] = 0; final[v[1]] = 0;
  const e = finishHand(st, plan, { final } as never, { table: { decisions: [], frees: [], text: '', involved: true } }); n++;
  const vp = +e.log[e.log.length - 1].text.match(new RegExp(`${plan.labels[v[1]].replace("+", "\\+")} bị loại \\(hạng (\\d+)\\)`))![1], hp = e.finish!.place; if (hp < vp) { wrong++; ex ||= `left ${plan.left} hero ${plan.stacks[h].toFixed(1)}bb place ${hp} prize ${e.finish!.prize}, villain ${v[0].toFixed(1)}bb place ${vp}`; } if (hp === vp) dup++; }
 console.log(start, 'hands', n, 'hero (shorter) placed above', wrong, 'same place', dup, ex); }
