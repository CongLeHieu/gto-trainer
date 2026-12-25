// How often a showdown is run out while two or more players still have chips behind (at a table: flop betting), real solver strategy, hero plays the solver answer; plus how short-BB price looks
import { shippedTieMatrix } from '../../tests/helpers';
import { solveMultiPushFold } from '../../src/lib/pushfoldMulti';
import { dealPlan, defaultRunConfig, finishHand, resolveHand, startRun } from '../../src/lib/tourneyRun';
import { posts } from '../../src/lib/chips';
import { sitePreset, withEventType } from '../../src/lib/tournament';
const m=shippedTieMatrix(),base=withEventType(sitePreset('gg'),'freezeout');let hands=0,sd=0,cd=0,cdHero=0;const ex:string[]=[];
for(let i=0;hands<1500;i++){let st=startRun(base,{...defaultRunConfig(base),start:(['mid','nearBubble','finalTable'] as const)[i%3],model:'chipEV',avgBb:[10,15,20][i%3]},900+i);
 while(!st.finish&&st.no<60&&hands<1500){const p=dealPlan(st);const s:any=solveMultiPushFold(m,p.game,{maxIterations:120});let r:any=resolveHand(p,s);if(r.stop){const c=p.cls[p.heroPos];const f=r.stop.action==='open'?s.push[p.heroPos][c]:s.call[r.stop.opener][p.heroPos][c];r=resolveHand(p,s,Math.random()<f&&!(r.others.length)?'play':'fold')}
 hands++;if(r.inHand.length>1){sd++;const {live}=posts({stacks:p.stacks,ante:p.game.ante});const top=r.shover===null?1:Math.max(live[r.shover],1);const deep=r.inHand.filter((q:number)=>live[q]>top+1e-9);if(deep.length>1){cd++;if(deep.includes(p.heroPos))cdHero++;if(ex.length<4)ex.push(p.stacks.map((x,q)=>p.labels[q]+' '+x.toFixed(1)+' '+r.acts[q]).join('; '))}}
 st=finishHand(st,p,r,{auto:true})}}
console.log({hands,sd,cd,cdHero});console.log(ex.join('\n'));
// 3 players, BB all-in for 0.3 on his post, UTG shove 0.2
