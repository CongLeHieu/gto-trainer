// B-18 poker-critic: icm.ts against three oracles written from scratch (permutations, log-t trapezoid integral, Monte Carlo).
import { icm, icmReport, realisticField, bubbleFactor } from '../../../src/lib/icm';
import { generatePayouts, PAYOUT_CURVES, satellitePayouts } from '../../../src/lib/tournament';
const S=(a:ArrayLike<number>)=>Array.from(a).reduce((x,y)=>x+y,0);
const md=(a:ArrayLike<number>,b:ArrayLike<number>)=>Math.max(...Array.from(a,(x,i)=>Math.abs(x-b[i])));
// 1. plain finishing-order recursion (all permutations)
function perm(st:number[],pay:number[]){const eq=st.map(()=>0);const rec=(left:number[],pl:number,p:number)=>{if(pl>=pay.length||!left.length)return;const tot=left.reduce((a,i)=>a+st[i],0);for(const i of left){const q=p*st[i]/tot;eq[i]+=q*pay[pl];rec(left.filter(x=>x!==i),pl+1,q);}};rec(st.map((_,i)=>i),0,1);return eq;}
let seed=7;const rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
let worst=0;
for(let r=0;r<150;r++){const n=2+Math.floor(rnd()*6),g=Math.floor(rnd()*(8-n));const st=Array.from({length:n},()=>10**(rnd()*4-2));const fs=10**(rnd()*3-1);
 let pay=Array.from({length:1+Math.floor(rnd()*(n+g))},()=>rnd()).sort((a,b)=>b-a);const z=S(pay);pay=pay.map(x=>x/z);
 const o=perm([...st,...Array(g).fill(fs)],pay);const x=icm(st,pay,g?[{count:g,stack:fs}]:undefined);
 worst=Math.max(worst,md(x.equity,o.slice(0,n)),g?Math.abs(x.groupEach[0]-o[n]):0);}
console.log('permutations, 150 random spots <=8 players: max diff',worst.toExponential(2));
console.log('classic 50/30/20 with 50/30/20:',icm([50,30,20],[.5,.3,.2]).equity.map(x=>x.toFixed(5)).join(' '));
// 2. integral in u = ln t, trapezoid, full pmfs with lgamma
const lf:number[]=[0];for(let i=1;i<40000;i++)lf[i]=lf[i-1]+Math.log(i);
function pmf(n:number,s:number,t:number){const lp=Math.log(-Math.expm1(-s*t)),lq=-s*t;return Float64Array.from({length:n+1},(_,k)=>Math.exp(lf[n]-lf[k]-lf[n-k]+(k?k*lp:0)+(n-k)*lq));}
function conv(a:Float64Array,b:Float64Array){const o=new Float64Array(a.length+b.length-1);for(let i=0;i<a.length;i++){if(a[i]<1e-18)continue;for(let j=0;j<b.length;j++)o[i+j]+=a[i]*b[j];}return o;}
function integ(st:number[],pay:number[],f:{count:number,stack:number}[],du:number){const tot=S(st)+S(f.map(g=>g.count*g.stack));const eq=st.map(()=>0);
 for(let u=Math.log(1e-13/tot);u<Math.log(45/Math.min(...st));u+=du){const t=Math.exp(u);let F=Float64Array.of(1);for(const g of f)F=conv(F,pmf(g.count,g.stack,t));
  const W=st.map((_,c)=>{let v=0;for(let i=0;i<F.length&&i+c<pay.length;i++)v+=F[i]*pay[i+c];return v;});
  st.forEach((s,i)=>{let P=[1];st.forEach((x,j)=>{if(j===i)return;const q=Math.exp(-x*t);const N=Array(P.length+1).fill(0);P.forEach((p,k)=>{N[k]+=p*q;N[k+1]+=p*(1-q);});P=N;});eq[i]+=du*t*s*Math.exp(-s*t)*S(P.map((p,c)=>p*W[c]));});}
 return eq;}
const tab=[1.5,4,9,14,20,33,60,75,130];
for(const [name,left,pay] of [['bubble 1,000 entries, 151 left',151,generatePayouts(1000,PAYOUT_CURVES.top15)],['satellite 200 seats, 201 left',201,satellitePayouts(200)],['bubble 5,000 entries, 751 left',751,generatePayouts(5000,PAYOUT_CURVES.top15)]] as [string,number,number[]][]){
 const f=realisticField(left-9,30);const t0=performance.now();const r=icmReport({stacks:tab,payouts:pay,others:f});const ms=performance.now()-t0;const o=integ(tab,pay,f,0.08);const mc=pay[Math.min(left,pay.length)-1]||1;
 console.log(name,'paid',pay.length,'max |diff| / min-cash',(md(r.equity,o)/mc).toExponential(2),'report ms',ms.toFixed(0),'sum err',(S(r.equity)+S(f.map((g,i)=>g.count*r.groupEach[i]))-S(pay.slice(0,left))).toExponential(1),'\n  equity/min-cash',r.equity.map(x=>(x/mc).toFixed(3)).join(' '),'BF 14v20',bubbleFactor(tab,pay,3,4,f).toFixed(3));
}
// 3. Monte Carlo, individual players, no groups
{const pay=generatePayouts(1000,PAYOUT_CURVES.top15);const f=realisticField(142,30);const all=[...tab,...f.flatMap(g=>Array(g.count).fill(g.stack))];const n=all.length;const K=60000;const a=new Float64Array(9),b=new Float64Array(9);
 for(let s=0;s<K;s++){const key=all.map(x=>-Math.log(1-Math.random())/x);for(let i=0;i<9;i++){let r=0;for(let j=0;j<n;j++)if(key[j]<key[i])r++;const v=pay[r]??0;a[i]+=v;b[i]+=v*v;}}
 const r=icm(tab,pay,f).equity;console.log('MC z-scores (151 left):',Array.from(a,(x,i)=>((x/K-r[i])/Math.sqrt((b[i]/K-(x/K)**2)/K)).toFixed(2)).join(' '));}
