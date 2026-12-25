// Writes stored runs with rare states to /tmp/vstates.json (found by seed search with the real engine)
import { writeFileSync } from 'node:fs';
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { dealPlan, defaultRunConfig, resolveHand, startRun, heroSeat } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType } from '../../src/lib/tournament';
const m=shippedTieMatrix(),base=withEventType(sitePreset('gg'),'freezeout');const out:any={};
// stacks in action order; hero = index; left players in the field
const mk=(stk:number[],hero:number,ft:boolean)=>{const n=stk.length;const st:any=startRun(base,{...defaultRunConfig(base),start:ft?'finalTable':'nearBubble',model:'chipEV'},5);const size=st.seats.length;st.seats=Array(size).fill(null);
 // action order p -> seat (p) ; button is third from the end (HU: seat 0)
 stk.forEach((c,p)=>st.seats[p]={id:p===hero?0:p+1,chips:c});st.nextId=20;st.button=n===2?0:n-3;if(ft){st.fieldCount=0;st.fieldChips=0;st.total=stk.reduce((a,b)=>a+b,0)}else st.total=stk.reduce((a,b)=>a+b,0)+st.fieldChips;return st};
const find=(k:string,st:any,ok:(p:any,r:any)=>boolean)=>{let p=dealPlan(structuredClone(st));const s:any=solveMultiPushFold(m,p.game,{maxIterations:400});for(let seed=1;seed<200000;seed++){const t=structuredClone(st);t.rng=seed;p=dealPlan(t);const r:any=resolveHand(p,s);if(ok(p,r)){const u=structuredClone(st);u.rng=seed;out[k]=u;console.log(k,seed,p.labels.join(),p.heroPos,JSON.stringify({...r,stop:r.stop}));return}}console.log('none',k)};
const O=[9,12,10,11,14,10];
find('postBB',mk([...O,13,0.8],7,false),(p,r)=>!r.stop&&r.shover!==null&&r.inHand.length>=3&&r.pots.length>1);
find('postBB1',mk([...O,13,1],7,false),(p,r)=>!r.stop&&r.shover!==null);
find('sub1',mk([0.7,...O.slice(1),13,15],7,false),(p,r)=>r.stop&&r.toCall<1e-9);
find('sub1co',mk([0.7,...O.slice(1),13,15],4,false),(p,r)=>r.stop&&r.others.length>0);
find('over',mk([5,12,10,11,14,10,13,25],7,false),(p,r)=>r.stop&&r.canOver);
find('sbVsShortBB',mk([...O,10,0.8],6,false),(p,r)=>r.stop&&r.stop.action==='open');
find('sbVsShortBBstrong',mk([...O,10,0.8],6,false),(p,r)=>r.stop&&r.stop.action==='open'&&p.cls[6]===0);
find('hu',mk([30,50],0,true),(p,r)=>!!r.stop);
find('three',mk([12,14,20],0,true),(p,r)=>!!r.stop);
find('btnOpenBBpost',mk([...O,13,0.8],5,false),(p,r)=>r.stop&&r.stop.action==='open');
writeFileSync('/tmp/vstates.json',JSON.stringify(out));
