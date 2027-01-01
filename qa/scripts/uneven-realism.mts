// Engine replay of the exercise "Stack lệch" with an independent pot / price check. npx vite-node qa/scripts/uneven-realism.mts <event> <chipEV|icm> <stage> <limp|nolimp> <seed> <seconds> [players left]
import { rng } from '../../src/lib/cards';
import { HAND_CLASSES } from '../../src/lib/hands';
import * as D from '../../src/lib/drillPreflop';
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, summaryText, villainOf, responderOf, icmSituationText, besideText } from '../../src/lib/preflopStudy';
import { preflopGameErrors } from '../../src/lib/preflop';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize, withStage, validateSettings } from '../../src/lib/tournament';
import * as U from '../../src/lib/unevenStacks';
import { priceText } from '../../src/lib/pots';
import { shippedTieMatrix } from '../../tests/helpers';
const [event, model, stage, limp, seed, secs, left] = process.argv.slice(2);
let s:any = withStage(withEventType(withFieldSize(sitePreset('gg'), 1000), event as any), stage as any);
if (limp==='limp') s = {...s, open:{...s.open, sb:'limpRaise'}};
if (left) s = {...s, playersLeft:+left};
const bounty = event==='pko'||event==='ko', icm = model==='icm';
console.log('SETTINGS', event, model, stage, 'left', s.playersLeft, 'table', s.tableSize, 'paid', s.payouts?.length, 'avg', s.avgStackBb, 'seats', s.seats, 'ante', JSON.stringify(s.ante), 'errs', validateSettings(s), 'seatsdealt', U.unevenSeats(s));
const svc = preflopService({ m: shippedTieMatrix(), fetchFile: async () => { throw new Error('no grid'); } });
const end = Date.now()+ +secs*1000; let q=0, bestFold=0, openQ=0, bad=0, kinds:any={}, skipped=0;
for (let i=+seed; Date.now()<end; i++) {
  const r = rng(i), t = U.drawUneven(s, r), game = preflopGameFromSettings(t,0,true), errs = preflopGameErrors(game);
  if (errs.length) { console.log('ERR',errs); break; }
  const units = U.unevenUnits(t, U.unevenConfig('chipEV').kinds, icm), first = U.pickUneven(units, r);
  if (!first) { console.log(i,'no unit',game.stacks!.join(' ')); continue; }
  let res:any;
  if (icm) { const g = preflopIcmGame(t,0,true); if ('reason' in g) { console.log('ICMOFF',g.reason); break; } res = await svc.getIcm(game, first.node.opener, g.game, undefined, true); }
  else res = await svc.get(game, first.node.opener);
  const pay:any = bounty ? preflopIcmGame(t,0,true,{icm,bounty:true}) : null;
  const paid = pay ? pay.game.bounty.units.map((u:number)=>bountyPayoff(pay.game,u)/(res.icm?.chipValue??1)) : null;
  console.log(`\n== seed ${i} [${game.stacks!.join(' ')}]${t.bounties?` KO[${pay.game.bounty.units.join(' ')}] 1x=${(paid[0]/pay.game.bounty.units[0]).toFixed(1)}`:''} ${icm?icmSituationText(t,0,true):''}`);
  const us = units.filter(u=>u.node.opener===first.node.opener); let left2=3;
  while (left2 && us.length) {
    const u = U.pickUneven(us, r)!; us.splice(us.indexOf(u),1);
    const x = D.usableReport(res,u.node,res.equities); if (!x) { skipped++; continue; }
    const H=u.node.hero, st=game.stacks!, covers=(p:number)=>st[H]>=st[p], chips=x.r;
    const rr = paid ? U.withBounty(chips,covers,paid[villainOf(u.node)]) : chips, open=!!paid&&U.bountyOpen(rr,covers), deal=U.unevenClasses(rr,open,icm), hunted=!!paid&&U.heroHunted(rr,p=>st[p]>=st[H]);
    if (deal.length<20 || U.oneAnswer(rr)) { skipped++; continue; }
    left2--; q++; kinds[u.node.kind]=(kinds[u.node.kind]??0)+1;
    const hard=(rr===chips?x.hard:D.hardClassesPf(rr)).filter((h:number)=>deal.includes(h)), close=hard.length>0&&r()<0.85;
    const d=D.dealClass(rr, close?hard:deal, close), z=D.pfdSizes(res,u.node), pr=D.pfdPrice(game,u.node,z);
    // independent price
    const n=game.n, ante=game.ante.type==='bb'||game.ante.type==='bigBlind'?game.ante.amount:game.ante.amount, live=st.map((v,p)=>game.ante.type==='classic'?v-ante:(p===n-1?v-Math.min(ante,v):v));
    const bet=st.map((_,p)=>p===n-2?Math.min(.5,live[p]):p===n-1?Math.min(1,live[p]):0), k=u.node.opener, j=responderOf(u.node), K=u.node.kind;
    if (K==='vsRaise'||K==='vsCall') bet[k]=z.open!; if (K==='vsCall') bet[u.node.caller!]=z.open!;
    if (K==='vsJam') bet[k]=live[k]; if (K==='vs3bet'){bet[k]=z.open!;bet[j]=z.threeBet!;} if (K==='vs3betJam'){bet[k]=z.open!;bet[j]=live[j];} if (K==='vsLimp') bet[k]=1;
    const to=Math.min(Math.max(...bet),live[H]), call=Math.max(0,to-bet[H]), pot=(game.ante.type==='classic'?ante*n:st[n-1]-live[n-1])+bet.reduce((a,b)=>a+Math.min(b,Math.max(to,bet[H])),0);
    if (Math.abs(pr.pot-pot)>.01||Math.abs(pr.toCall-call)>.01) { bad++; console.log('  PRICE MISMATCH', pr, {pot,call}); }
    if (rr.best[d.cls]===rr.actions.indexOf('fold')) bestFold++; if (open) openQ++;
    const notes=D.pfdNotes(n,u.node,rr.actions,rr.stackBb,game.sbLimp); if (rr.beside!==undefined) notes.push(besideText(rr,rr.beside));
    console.log(` ${K} ${D.pfdPrompt(n,u.node,z,st[H],K==='vsJam'&&rr.actions.includes('allin'))} | ${priceText(pr,icm,rr.actions.includes('call'))}${open?' | OPEN-NOTE':''}${hunted?' | HUNTED':''}${rr!==chips?' | BOUNTY+':''} covers ${villainOf(u.node)!==H?covers(villainOf(u.node)):'-'}`);
    console.log(`   ${HAND_CLASSES[d.cls].label}${close?'*':''} best ${rr.actions[rr.best[d.cls]]}: `+D.actionLabels(rr).map((l,a)=>`${l} ${Math.round(100*rr.freq[a][d.cls])}% ${rr.evVsFold[a][d.cls].toFixed(2)}${rr.evVsFold[a][d.cls]!==chips.evVsFold[a][d.cls]?`(chip ${chips.evVsFold[a][d.cls].toFixed(2)})`:''}`).join(' | ')+` eq ${rr.equityVsOpener?.[d.cls]?.toFixed(2)}`);
    console.log('   '+summaryText(rr)); console.log('   NOTES: '+notes.join(' // '));
  }
}
console.log('\nTOTAL', {q,bestFold,openQ,bad,skipped}, kinds);
