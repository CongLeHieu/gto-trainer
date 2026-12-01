// Compare ICM risk premium on a 9-handed FT with model payouts vs WSOP 2023 Main Event FT payouts.
import { generatePayouts, PAYOUT_CURVES } from '../../src/lib/tournament';
function icm(st:number[], pay:number[]):number[]{ const n=st.length; const eq=Array(n).fill(0);
  const rec=(rem:number[],p:number,prob:number)=>{ if(p>=pay.length||rem.length===0) return; const tot=rem.reduce((a,i)=>a+st[i],0);
    for(const i of rem){ const pr=prob*st[i]/tot; eq[i]+=pr*pay[p]; rec(rem.filter(j=>j!==i),p+1,pr);} };
  rec([...Array(n).keys()],0,1); return eq; }
function bf(st:number[],pay:number[],a:number,b:number){ // bubble factor of a vs b all-in for b's smaller of stacks
  const base=icm(st,pay)[a]; const x=Math.min(st[a],st[b]);
  const win=[...st]; win[a]+=x; win[b]-=x; const lose=[...st]; lose[a]-=x; lose[b]+=x;
  const clean=(s:number[])=>{const idx=s.map((v,i)=>[v,i]).filter(([v])=>v>1e-9); return idx;};
  const ev=(s:number[])=>{const k=clean(s); const sub=k.map(([v])=>v); const e=icm(sub, pay.slice(0,sub.length)); // eliminated busts in last place
    return e[k.findIndex(([,i])=>i===a)] ?? pay[8];};
  const gain=ev(win)-base, loss=base-ev(lose); return loss/gain; }
const wsop=[12.1,6.5,4.0,3.0,2.4,1.85,1.425,1.125,0.9].map(x=>x/93.3999);
const model=generatePayouts(10043,PAYOUT_CURVES.top15).slice(0,9);
const st=[40,35,30,25,20,18,15,12,5];
for (const [name,p] of [['WSOP23',wsop],['model top15 N=10043',model]] as const){
  console.log(name,'FT share',(p.reduce((a,b)=>a+b,0)*100).toFixed(1)+'%','1st',(p[0]*100).toFixed(2),'9th',(p[8]*100).toFixed(2));
  console.log('  BF chipleader(0) vs 2nd(1):',bf(st,p,0,1).toFixed(3),' BF mid(3) vs leader(0):',bf(st,p,3,0).toFixed(3),' BF 2nd-short(7) vs mid(3):',bf(st,p,7,3).toFixed(3));
}
