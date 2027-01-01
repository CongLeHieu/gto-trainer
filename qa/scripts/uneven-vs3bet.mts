// "Stack lệch" PKO: how often the "you can win a bounty" note at vs3bet counts only players who have folded. npx vite-node qa/scripts/uneven-vs3bet.mts
import { rng } from '../../src/lib/cards';
import { preflopGameFromSettings, responderOf } from '../../src/lib/preflopStudy';
import { sitePreset, withEventType, withFieldSize, withStage } from '../../src/lib/tournament';
import * as U from '../../src/lib/unevenStacks';
const s = withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), 'pko'), 'mid'); let all = 0, open = 0, wrong = 0, deep = 0;
for (let i = 0; i < 1000; i++) {
  const t = U.drawUneven(s, rng(i)), g = preflopGameFromSettings(t, 0, true), st = g.stacks!;
  for (const u of U.unevenUnits(t, ['vs3bet'], false)) {
    const h = u.node.hero, covers = (p: number) => st[h] >= st[p], o = U.bountyOpen({ node: u.node, labels: st.map(String) } as any, covers, st.map(() => 1));
    all++; if (Math.min(st[h], st[responderOf(u.node)]) >= 40) deep++; if (o) { open++; if (!covers(responderOf(u.node))) wrong++; }
  }
}
console.log({ vs3betNodes: all, noteShown: open, noteButThe3bettorCoversHero: wrong, effective40plus: deep });
