import { writeFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { dealPlan, defaultRunConfig, resolveHand, startRun } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType } from '../../src/lib/tournament';
const m=shippedTieMatrix(),base=withEventType(sitePreset('gg'),'freezeout');const out:any={};
const mk=(stk:number[],hero:number,ft:boolean)=>{const st:any=startRun(base,{...defaultRunConfig(base),start:ft?'finalTable':'nearBubble',model:'chipEV'},5);st.seats=Array(8).fill(null);stk.forEach((c,p)=>st.seats[p]={id:p===hero?0:p+1,chips:c});st.nextId=20;st.button=stk.length-3;if(ft){st.fieldCount=0;st.fieldChips=0}st.total=stk.reduce((a,b)=>a+b,0)+st.fieldChips;return st};
const go=(k:string,st:any,ok:any)=>{let p=dealPlan(structuredClone(st));const s:any=solveMultiPushFold(m,p.game,{maxIterations:300});for(let q=1;q<90000;q++){const t={...structuredClone(st),rng:q};p=dealPlan(t);const r:any=resolveHand(p,s);if(ok(r)){out[k]={...structuredClone(st),rng:q};return}}console.log('none',k)};
go('price',mk([0.7,12,10,11,14,10,13,0.4],5,false),(r:any)=>r.stop&&r.stop.action==='call'&&r.others.length>=2);
go('price2',mk([0.3,12,10,11,14,10,13,0.4],5,false),(r:any)=>r.stop&&r.stop.action==='call');
for(let i=0;i<4;i++){const s=mk([6,6,60],2,true);s.rng=1000+i;out['t'+i]=s}
writeFileSync('/tmp/v2.json',JSON.stringify(out));
