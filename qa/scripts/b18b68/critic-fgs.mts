// B-68 poker-critic: FGS written from scratch (own blinds, chip accounting, rotation, equilibrium loop) vs pushfoldMulti.
import { HAND_CLASSES, rangePercent } from '../../../src/lib/hands';
import { icmEquity } from '../../../src/lib/icm';
import { loadEquityMatrix } from '../../../src/lib/pushfold';
import { withTies, matrixTables, solveMultiPushFold, futureValue, bountyPayoff } from '../../../src/lib/pushfoldMulti';
import md from '../../../src/lib/equity-matrix.json';
import td from '../../../src/lib/equity-ties.json';
const m=withTies(loadEquityMatrix(md as any),td as any),mt=matrixTables(m);const N=169,C=HAND_CLASSES.map(h=>h.combos.length);
type G={st:number[],pay:number[],d:number,u?:number[],b?:any};
const A=1;
function icmB(f:number[],pay:number[]){const al=f.filter(x=>x>1e-9);const e=al.length>1?icmEquity(al,pay):[pay[0]];let k=0;const nb=f.length-al.length;let s=0;for(let i=al.length;i<f.length;i++)s+=(pay[i]??0)/nb;return f.map(x=>x>1e-9?e[k++]:s);}
let ITER=250;
function util(g:G,f:number[],w=-1,l=-1):number[]{const u=icmB(f,g.pay);let un=g.u?.slice();const bust=w>=0&&f[l]<1e-9;
 if(un&&bust)un[w]+=un[l]*g.b.progressive;
 if(g.d>0){const al=f.map((_,i)=>i).filter(i=>f[i]>1e-9);if(al.length>1){const ord=[...al.slice(1),al[0]];const v=val({...g,st:ord.map(i=>f[i]),d:g.d-1,u:un&&ord.map(i=>un![i])}).v;ord.forEach((p,i)=>u[p]=v[i]);}}
 if(bust&&g.u)u[w]+=bountyPayoff({bounty:{...g.b,units:g.u}} as any,g.u[l]);return u;}
function val(g:G):{v:number[],push:number[][]}{const n=g.st.length;const bl=g.st.map((s,i)=>Math.min(s,i===n-1?1:i===n-2?.5:0));const an=g.st.map((s,i)=>i===n-1?Math.min(s-1<0?0:s-1,A):0);
 const live=g.st.map((s,i)=>s-an[i]);
 const end=(k:number,j:number,r:number)=>{ // r: 1 k wins, 0 j wins, .5 tie, j=-1 steal
  const E=j<0?live[k]:Math.min(live[k],live[j]);const put=g.st.map((_,i)=>an[i]+(i===k||i===j?(j<0?bl[i]:E):Math.min(bl[i],E)));const pot=put.reduce((a,b)=>a+b,0);
  return g.st.map((s,i)=>s-put[i]+(i===k?pot*r:i===j?pot*(1-r):0));};
 let V=util(g,end(n-1,-1,1));const pushes:number[][]=[];
 for(let k=n-2;k>=0;k--){const J=Array.from({length:n-1-k},(_,c)=>k+1+c);const U0=util(g,end(k,-1,1));const W=J.map(j=>util(g,end(k,j,1),k,j)),L=J.map(j=>util(g,end(k,j,0),j,k)),T=J.map(j=>util(g,end(k,j,.5)));
  const forced=J.map(j=>bl[j]>0&&bl[j]>=Math.min(live[k],live[j])-1e-9);
  const p=new Float64Array(N).fill(.5),c=J.map((_,i)=>new Float64Array(N).fill(forced[i]?1:.5));const ap=new Float64Array(N),ac=J.map(()=>new Float64Array(N));const rp=[new Float64Array(N),new Float64Array(N)],rc=J.map(()=>[new Float64Array(N),new Float64Array(N)]);
  const pass=(p:Float64Array,c:Float64Array[])=>{ // a,b,t per caller & hand
   return c.map(cl=>{const a=new Float64Array(N),b=new Float64Array(N),t=new Float64Array(N);for(let h=0;h<N;h++){let q=0,x=0,y=0,tot=0;for(let z=0;z<N;z++){const w=mt.w[h*N+z];tot+=w;q+=w*cl[z];x+=w*cl[z]*mt.win[h*N+z];y+=w*cl[z]*mt.tie[h*N+z];}a[h]=q/tot;b[h]=x/tot;t[h]=y/tot;}return{a,b,t};});};
  const after=(X:any[],h:number,from:number,pl:number)=>{let re=1,e=0;for(let i=from;i<J.length;i++){const{a,b,t}=X[i];e+=re*(b[h]*W[i][pl]+t[h]*T[i][pl]+(a[h]-b[h]-t[h])*L[i][pl]);re*=1-a[h];}return e+re*U0[pl];};
  let sw=0;for(let it=1;it<=ITER;it++){const X=pass(p,c);const rg=(r:Float64Array[],h:number,e1:number,e0:number,s:number,w:number)=>{const v=s*e1+(1-s)*e0;r[0][h]=Math.max(0,r[0][h]+w*(e1-v));r[1][h]=Math.max(0,r[1][h]+w*(e0-v));};
   J.forEach((j,i)=>{if(forced[i])return;const fold=new Float64Array(N),re=new Float64Array(N);for(let h=0;h<N;h++){let q=p[h];for(let d=0;d<i;d++)q*=1-X[d].a[h];re[h]=q;fold[h]=q?after(X,h,i+1,j):0;}
    for(let x=0;x<N;x++){let w0=0,ec=0,ef=0;for(let h=0;h<N;h++){const w=re[h]*mt.w[h*N+x];if(!w)continue;w0+=w;const wi=mt.win[h*N+x],ti=mt.tie[h*N+x];ec+=w*(wi*W[i][j]+ti*T[i][j]+(1-wi-ti)*L[i][j]);ef+=w*fold[h];}if(w0>0)rg(rc[i],x,ec/w0,ef/w0,c[i][x],w0);}});
   for(let h=0;h<N;h++)rg(rp,h,after(X,h,0,k),V[k],p[h],1);
   sw+=it;const f=it/sw;for(let h=0;h<N;h++){ap[h]+=(p[h]-ap[h])*f;const s=rp[0][h]+rp[1][h];p[h]=s>0?rp[0][h]/s:.5;}
   c.forEach((q,i)=>{for(let h=0;h<N;h++){ac[i][h]+=(q[h]-ac[i][h])*f;if(forced[i])continue;const s=rc[i][0][h]+rc[i][1][h];q[h]=s>0?rc[i][0][h]/s:.5;}});}
  const X=pass(ap,ac);const nv=V.map(()=>0);for(let h=0;h<N;h++)for(let pl=0;pl<n;pl++)nv[pl]+=C[h]/1326*(ap[h]*after(X,h,0,pl)+(1-ap[h])*V[pl]);V=nv;pushes[k]=Array.from(ap);}
 return{v:V,push:pushes};}
const FT=[.4,.25,.15,.1,.06,.04];const f4=(a:ArrayLike<number>)=>Array.from(a,x=>x.toFixed(5)).join(' ');
for(const [nm,st,pay,b] of [['3-max',[3,8,14],FT.slice(0,3)],['3-max, BB 1.5bb',[9,6,1.5],FT.slice(0,3)],['HU',[4,9],[.65,.35]],['3-max PKO',[10,4,7],FT.slice(0,3),{units:[1,3,2],share:.5,progressive:.5,buyIn:.02}],['4-max bubble',[3,9,12,6],[.5,.3,.2]]] as any[]){
 const t0=performance.now();const g={st,pay,d:1,u:b?.units,b};const o=val(g);const mg:any={stacks:st,ante:{type:'bb',amount:A},mode:'icm',payouts:pay,field:[],fgs:1,...(b?{bounty:b}:{})};
 const a=futureValue(mt,mg),r=solveMultiPushFold(m,mg);
 console.log(nm,st.join('/'),'\n  own ',f4(o.v),'\n  app ',f4(a),'\n  ICM ',f4(icmEquity(st,pay)),'\n  push% own',o.push.map(x=>rangePercent(x).toFixed(1)).join(' '),'app',r.push.map(x=>rangePercent(x).toFixed(1)).join(' '),((performance.now()-t0)/1000).toFixed(1)+'s');
}
