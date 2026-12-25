// Independent check of resolveHand pots: random stacks, strategies and hero actions vs a chip-by-chip peel written from the rules
import { shippedTieMatrix } from '../../tests/helpers';
import { dealPlan, resolveHand, startRun, defaultRunConfig, bustPlaces } from '../../src/lib/tourneyRun';
import { sitePreset, withEventType } from '../../src/lib/tournament';
import { evaluate } from '../../src/lib/evaluator';
import { posts } from '../../src/lib/chips';
let s=12345;const R=()=>{s=(s*1103515245+12345)&0x7fffffff;return s/0x7fffffff};
const base=withEventType(sitePreset('gg'),'freezeout');let bad=0,stops=0,over=0,side=0,offer:Record<string,number>={},sbVsBb=0,ex:any[]=[];
for(let i=0;i<40000;i++){const st=startRun(base,{...defaultRunConfig(base),start:'nearBubble',model:'chipEV'},i);
 const keep=2+Math.floor(R()*7);let k=0;st.seats.forEach((x,j)=>{if(x&&x.id!==0&&k>=keep-1)st.seats[j]=null;else if(x&&x.id!==0)k++});
 st.seats.forEach(x=>{if(x)x.chips=R()<.35?Math.round(R()*20)/10+.1:Math.round(R()*250)/10+.1});const o=st.seats.map((x,j)=>x?j:-1).filter(j=>j>=0);st.button=o[Math.floor(R()*o.length)];
 st.fieldChips=100;st.fieldCount=10;let pl;try{pl=dealPlan(st)}catch(e){continue}
 const n=pl.stacks.length;const mk=(v:number)=>Array(169).fill(v);const strat:any={push:Array.from({length:n},()=>mk(.4)),call:Array.from({length:n},()=>Array.from({length:n},()=>mk(.6))),forced:Array.from({length:n},()=>Array(n).fill(false))};
 let r:any=resolveHand(pl,strat);const P=posts({stacks:pl.stacks,ante:pl.game.ante});
 if(r.stop){stops++;const key=r.stop.action+(r.others.length?'+others':'')+(r.canOver?'+over':'')+(r.toCall<=1e-9?'+0':'');offer[key]=(offer[key]??0)+1;
  if(r.canOver)over++;if(r.stop.action==='open'&&r.stop.hero===n-2&&r.others.includes(n-1)){sbVsBb++;if(ex.length<1)ex.push([pl.stacks,r])}
  r=resolveHand(pl,strat,r.canOver&&R()<.5?'over':R()<.7?'play':'fold')}
 // reference: contributions from acts
 const h=r.inHand;const {blind,ante,live}=P;let to=0;r.acts.forEach((a:any,p:number)=>{if(a==='over'||a==='shove')to=Math.max(to,live[p])});if(r.shover!==null)to=Math.max(to,process.env.FULL==="0"?blind[n-1]:1);
 const first=r.shover!==null?Math.max(live[r.shover],blind[n-1],+(process.env.FULL??1)):0;const overAt=r.acts.indexOf('over');
 const put=pl.stacks.map((_:any,p:number)=>{const a=r.acts[p];if(a==='shove'||a==='over')return live[p];if(a==='call')return Math.max(blind[p],Math.min(to,live[p]));return blind[p]});
 // a caller who folded to the re-raise: contribution unknown from acts, so take it from the chips he lost
 pl.stacks.forEach((x:number,p:number)=>{if(r.acts[p]==='fold'&&overAt>p&&p>r.shover&&x-r.final[p]-ante[p]>blind[p]+1e-9)put[p]=Math.min(first,live[p])});
 const fin=pl.stacks.map((x:number,p:number)=>x-ante[p]-put[p]);let rem=[...put];const sc=(p:number)=>evaluate([...pl.cards[p],...pl.board] as any);let elig=[...h];let dead=ante.reduce((a,b)=>a+b,0);
 while(elig.length){const lv=Math.min(...elig.map(p=>rem[p]));const lay=rem.map(x=>Math.min(x,lv));const amt=lay.reduce((a,b)=>a+b,0)+dead;dead=0;const m=elig.length===1?elig:elig.filter(p=>sc(p)===Math.max(...elig.map(sc)));m.forEach(p=>fin[p]+=amt/m.length);rem=rem.map((x,p)=>x-lay[p]);elig=elig.filter(p=>rem[p]>1e-9)}
 rem.forEach((x,p)=>fin[p]+=x);
 if(r.pots.length>1)side++;
 if(fin.some((x,p)=>Math.abs(x-r.final[p])>1e-6)){if(bad++<3)console.log('DIFF',i,pl.stacks,r.acts,fin.map(x=>x.toFixed(2)),r.final.map((x:number)=>x.toFixed(2)),r.pots)}
}
console.log({bad,stops,over,side,sbVsBb,offer});console.log(JSON.stringify(ex));
