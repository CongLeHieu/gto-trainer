import { chipChop, icmEquity, poolBuyIns, bountyValue } from '../../../src/lib/icm';
import { presetPayouts, satellitePayouts } from '../../../src/lib/tournament';
const f=(a:number[],k=1)=>a.map(x=>(x*k).toFixed(4)).join(' ');
const show=(n:string,s:number[],p:number[],k=1)=>console.log(n,'\n chop',f(chipChop(s,p),k),'\n icm ',f(icmEquity(s,p),k),'\n sums',chipChop(s,p).reduce((a,b)=>a+b),icmEquity(s,p).reduce((a,b)=>a+b));
show('HU 70/30',[70,30],[.5,.3,.2]);
show('3-way 50/30/20',[50,30,20],[.5,.3,.2]);
show('3-way 90/5/5 > 1st',[90,5,5],[.5,.3,.2]);
show('4 left, 3 paid (FT bubble)',[40,30,20,10],[.5,.3,.2]);
show('satellite bubble 4 left 3 seats, in seats',[60,20,15,5],satellitePayouts(3),3);
show('satellite 3 left 3 seats',[60,20,15],satellitePayouts(3),3);
show('satellite 2 left 3 seats',[60,20],satellitePayouts(3),3);
show('equal stacks',[1,1,1],[.5,.3,.2]);
const p=presetPayouts('top15',1000)!; show('1000 entries FT 9',[80,60,50,40,30,25,20,15,10],p,1000);
// random: leader chop>=icm? share of second/short below; over first
let s=7;const r=()=>(s=(s*48271)%2147483647)/2147483647;
let N=0,lead=0,first=0,shortMore=0,midUp=0;const bySize:Record<number,[number,number]>={};
for(let t=0;t<4000;t++){const n=3+Math.floor(r()*7);const st=Array.from({length:n},()=>-Math.log(r())+.05).sort((a,b)=>b-a);
const c=chipChop(st,p),e=icmEquity(st,p);N++;if(c[0]>=e[0]-1e-12)lead++;if(c[0]>p[0])first++;if(c[n-1]>e[n-1]+1e-12)shortMore++;if(c[1]>e[1])midUp++;}
console.log({N,leaderAtLeastIcm:lead,leaderOverFirst:first,shortMore,secondMore:midUp});
// PKO, 100 entries, 10 buy-in half bounty; 2 left with bounties 30 and 20 units
const b={share:.5,progressive:.5},pp=presetPayouts('top15',100)!,pool=poolBuyIns(100,.5);
console.log('PKO 100x10, 2 left',f(chipChop([70,30],pp),pool*10),'| 1st/2nd',f(pp.slice(0,2),pool*10),'| bounty 30u/20u (example) cash,head',bountyValue(30,b),bountyValue(20,b));
console.log('fee: $10 ticket at 8%: pool shown 1000 vs real',100*10*.92);
const h=(u:number)=>{const v=bountyValue(u,b);return (v.cash+v.toHead)*10;};
console.log('PKO heads in money',h(Math.sqrt(50)),h(Math.sqrt(50)),'prizes split',(pp[0]+pp[1])*pool*10);
