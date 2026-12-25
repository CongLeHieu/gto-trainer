// B-68 poker-critic: size, direction, horizon and noise of the FGS effect. Usage: vite-node critic-fgs2.mts <part>
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { HAND_CLASSES, rangePercent } from '../../../src/lib/hands';
import { icmEquity, realisticField } from '../../../src/lib/icm';
import { loadEquityMatrix } from '../../../src/lib/pushfold';
import * as app from '../../../src/lib/pushfoldMulti';
import { generatePayouts, PAYOUT_CURVES } from '../../../src/lib/tournament';
import md from '../../../src/lib/equity-matrix.json';
import td from '../../../src/lib/equity-ties.json';
const root=new URL('../../../src/lib/',import.meta.url).pathname;
const m=app.withTies(loadEquityMatrix(md as any),td as any);
const FT9=[.3,.2,.14,.1,.08,.065,.05,.037,.028];
const G=(stacks:number[],fgs:number,x:any={}):any=>({stacks,ante:{type:'bb',amount:1},mode:'icm',payouts:FT9,field:[],fgs,...x});
const p=(r:number[])=>rangePercent(r).toFixed(1);
const ev=(r:any)=>{const c=r.evs.chipValue;return `fold ${(r.evs.pushFold[0]/c).toFixed(3)}bbeq`;};
const run=(nm:string,g:any,lib:any=app)=>{const t0=performance.now();const r=lib.solveMultiPushFold(m,g,{evs:true,target:0.0005,maxIterations:1500});console.log(nm.padEnd(34),'push%',r.push.map(p).join(' '),'| UTG',ev(r),'expl',r.exploitabilityBySeat[0].toFixed(4),((performance.now()-t0)/1000).toFixed(1)+'s');return r;};
const part=process.argv[2];
const nine=[3,10,10,10,10,10,10,10,10];
if(part==='nine'){
 run('9max FT UTG3 chipEV',{...G(nine,0),mode:'chipEV'});const a=run('9max FT UTG3 ICM',G(nine,0));const b=run('9max FT UTG3 FGS1',G(nine,1));
 const h=(l:string)=>HAND_CLASSES.findIndex(x=>x.label===l);
 for(const l of ['72o','J5o','T8o','A2o','AA'])console.log('  ',l,'shove-fold bbeq ICM',((a.evs!.push[0][h(l)]-a.evs!.pushFold[0])/a.evs!.chipValue).toFixed(3),'FGS',((b.evs!.push[0][h(l)]-b.evs!.pushFold[0])/b.evs!.chipValue).toFixed(3));
 console.log('  callers vs UTG FGS1:',b.call[0].slice(1).map(p).join(' '),' ICM:',a.call[0].slice(1).map(p).join(' '));
}
if(part==='nine2'){const s=[10,3,10,10,10,10,10,10,10];run('9max FT UTG+1=3 ICM',G(s,0));run('9max FT UTG+1=3 FGS1',G(s,1));run('9max FT all 10 ICM',G(Array(9).fill(10),0));run('9max FT all 10 FGS1',G(Array(9).fill(10),1));}
if(part==='bub'){const pay=generatePayouts(1000,PAYOUT_CURVES.top15);const f=realisticField(142,30);for(const d of [0,1])run('9max bubble UTG3 rest10 fgs'+d,G(nine,d,{payouts:pay,field:f}));}
if(part==='four'){for(const s of [[3,10,10,10],[10,3,10,10],[10,10,10,10]])for(const d of [0,1,2,3])if(d<3||s[0]===3)run('4max '+s.join('/')+' fgs'+d,G(s,d,{payouts:[.4,.28,.19,.13]}));}
if(part==='five'){for(const s of [[10,3,10,10,10],[3,10,10,10,10]])for(const d of [0,1,2])run('5max '+s.join('/')+' fgs'+d,G(s,d,{payouts:[.35,.25,.18,.13,.09]}));}
if(part==='tight'){const src=readFileSync(root+'pushfoldMulti.ts','utf8').replace('FUTURE_TARGET = 0.02','FUTURE_TARGET = 0.0005').replace('FUTURE_MAX_ITERATIONS = 60','FUTURE_MAX_ITERATIONS = 1500').replace(/from '\.\//g,`from '${root}`);
 const d=mkdtempSync(tmpdir()+'/fgs-');writeFileSync(d+'/tight.ts',src);const T=await import(d+'/tight.ts');
 for(const [nm,g] of [['4max 3/9/12/6 bubble',G([3,9,12,6],1,{payouts:[.5,.3,.2]})],['3max 3/8/14',G([3,8,14],1,{payouts:[.5,.3,.2]})],['5max 3/8/14/6/9',G([3,8,14,6,9],1,{payouts:[.4,.25,.15,.1,.06]})],['5max 10s',G(Array(5).fill(10),1,{payouts:[.35,.25,.18,.13,.09]})]] as any[]){
  const a=run(nm+' app',g),b=run(nm+' tight',g,T);const c=a.evs!.chipValue;let mx=0,flip=0;const n=g.stacks.length;
  for(let k=0;k<n-1;k++)for(let h=0;h<169;h++){const da=(a.evs!.push[k][h]-a.evs!.pushFold[k])/c,db=(b.evs!.push[k][h]-b.evs!.pushFold[k])/c;mx=Math.max(mx,Math.abs(da-db));if(da*db<0&&Math.abs(da)>0.01)flip++;}
  const va=app.futureGames(g).map(x=>{const y=app.futureValue(app.matrixTables(m),x),z=T.futureValue(app.matrixTables(m),x);return Math.max(...Array.from(y,(q:number,i)=>Math.abs(q-z[i])))/c;});
  console.log('   max |d(shove-fold)|',mx.toFixed(4),'bbeq; sign flips outside the app tie band 0.01bb:',flip,'; future value error max',Math.max(...va).toFixed(4),'bbeq');}}
if(part==='deep'||part==='deepAll'){const src=readFileSync(root+'pushfoldMulti.ts','utf8').replace('FUTURE_TARGET = 0.02','FUTURE_TARGET = 0.001').replace('FUTURE_MAX_ITERATIONS = 60','FUTURE_MAX_ITERATIONS = 1000').replace(/from '\.\//g,`from '${root}`);
 const d=mkdtempSync(tmpdir()+'/fgs-');writeFileSync(d+'/tight.ts',src);const T=await import(d+'/tight.ts');
 const list=[['3max 3/10/10 fgs3',G([3,10,10],3,{payouts:[.5,.3,.2]})],['3max 10/3/10 fgs3',G([10,3,10],3,{payouts:[.5,.3,.2]})],['4max 10s fgs2',G([10,10,10,10],2,{payouts:[.4,.28,.19,.13]})]] as any[];
 for(const [nm,g] of list){const a=run(nm+' app',g),b=run(nm+' tight',g,T);const c=a.evs!.chipValue;let mx=0;const n=g.stacks.length;for(let k=0;k<n-1;k++)for(let h=0;h<169;h++)mx=Math.max(mx,Math.abs((a.evs!.push[k][h]-a.evs!.pushFold[k]-b.evs!.push[k][h]+b.evs!.pushFold[k])/c));console.log('   max |d(shove-fold)|',mx.toFixed(4),'bbeq');}}
if(part==='misc'){
 // satellite bubble: 5 left, 4 seats
 for(const d of [0,1])run('5max satellite 4 seats, UTG3 fgs'+d,G([3,10,10,10,10],d,{payouts:[.25,.25,.25,.25]}));
 for(const s of [[3,10,10],[10,3,10]])for(const d of [0,1,2,3])run('3max '+s.join('/')+' fgs'+d,G(s,d,{payouts:[.5,.3,.2]}));
 const b={units:[1,2,1,4,1],share:.5,progressive:.5,buyIn:.02};
 for(const d of [0,1])run('5max PKO 3/10/8/4/12 fgs'+d,G([3,10,8,4,12],d,{payouts:[.35,.25,.18,.13,.09],bounty:b}));
 const v=app.futureValue(app.matrixTables(m),G([10,10,10,10],0,{payouts:[1,0,0,0]}));console.log('WTA 4x10 next-hand value (chips/40):',Array.from(v,x=>(x*40).toFixed(3)).join(' '));
}
if(part==='short'){ // next hand of a folded UTG short stack: how often the all-in blind loses its chips without a showdown
 for(const s of [2,3]){const g=G([10,10,10,10,10,10,10,10,s],0);const r=app.solveMultiPushFold(m,g);let reach=1,lost=0,walkShow=0;
  for(let k=0;k<8;k++){const P=rangePercent(r.push[k])/100;let q=1;for(let j=k+1;j<8;j++)q*=1-rangePercent(r.call[k][j])/100;lost+=reach*P*(1-q);walkShow+=reach*P*q;reach*=1-P;}
  const v=app.futureValue(app.matrixTables(m),g);console.log(`BB ${s}bb: P(shove+call before BB)=${(100*lost).toFixed(1)}% heads-up with shover ${(100*walkShow).toFixed(1)}% walk ${(100*reach).toFixed(1)}%; value ${v[8].toFixed(5)} vs ICM ${icmEquity(g.stacks,FT9)[8].toFixed(5)}`);}
 for(const d of [0,1])run('9max UTG2 fgs'+d,G([2,10,10,10,10,10,10,10,10],d));}
