// Exercise "Stack lệch": the bounty added to a call (withBounty) against the solver's own bounty payoffs, and players behind. npx vite-node qa/scripts/uneven-bounty.mts [seed] [secs]
import { rng } from '../../src/lib/cards';
import * as D from '../../src/lib/drillPreflop';
import { bountyPayoff } from '../../src/lib/pushfoldMulti';
import { preflopIcmGame } from '../../src/lib/preflopIcm';
import { preflopGameFromSettings, preflopReport, villainOf } from '../../src/lib/preflopStudy';
import { preflopService } from '../../src/lib/preflopService';
import { sitePreset, withEventType, withFieldSize, withStage } from '../../src/lib/tournament';
import * as U from '../../src/lib/unevenStacks';
import { shippedTieMatrix } from '../../tests/helpers';
const [seed='100', secs='70']=process.argv.slice(2), s=withStage(withEventType(withFieldSize(sitePreset('gg'),1000),'pko'),'mid');
const svc=preflopService({m:shippedTieMatrix(),fetchFile:async()=>{throw new Error('no grid');}}), end=Date.now()+ +secs*1000;
const pf=(r:any,a:string)=>r.summary.filter((x:any)=>x.action===a||r.actions[r.summary.indexOf(x)]===a).reduce((t:number,x:any)=>t+x.pct,0);
for(let i=+seed;Date.now()<end;i++){
  const t=U.drawUneven(s,rng(i)),g=preflopGameFromSettings(t,0,true),st=g.stacks!,us=U.unevenUnits(t,['vsJam','vsRaise'],false);
  const u=us.find(x=>x.node.kind==='vsJam'&&x.node.hero<g.n-1&&st[x.node.hero]>=st[x.node.opener]); if(!u) continue;
  const pg:any=preflopIcmGame(t,0,true,{icm:false,bounty:true}), a=await svc.get(g,u.node.opener), b:any=await svc.getIcm(g,u.node.opener,pg.game,undefined,true);
  const k=u.node.opener; console.log(`seed ${i} [${st.join(' ')}] KO[${pg.game.bounty.units.join(' ')}] shover ${k} ${st[k]}bb`);
  for(const v of us.filter(x=>x.node.opener===k&&x.node.kind==='vsJam'&&st[x.node.hero]>=st[k])){
    const x=D.usableReport(a,v.node,a.equities); if(!x) continue;
    const w=U.withBounty(x.r,p=>st[v.node.hero]>=st[p],bountyPayoff(pg.game,pg.game.bounty.units[k])), y=preflopReport(b,v.node,b.equities);
    console.log(`  hero seat ${v.node.hero} ${st[v.node.hero]}bb, ${g.n-1-v.node.hero} behind: fold% chip ${pf(x.r,'fold').toFixed(0)} | app ${pf(w,'fold').toFixed(0)} | solver with bounties ${pf(y,'fold').toFixed(0)} (shove range chips ${a.open.actions.map((n:string,q:number)=>n).join('/')})`);
  }
}
