// B-46: SB limp vs raise-only at a stack list, per-hand EVs. Usage: npx tsx qa/scripts/b46-limp-probe.mts 15,25,60 72o,AA
import { withTies } from '../../src/lib/chips';
import { loadEquityMatrix } from '../../src/lib/pushfold';
import a from '../../src/lib/equity-matrix.json';
import b from '../../src/lib/equity-ties.json';
import { solvePreflopOpener } from '../../src/lib/preflop';
import { HAND_CLASSES } from '../../src/lib/hands';
const m = withTies(loadEquityMatrix(a as any), b as any);
const C = HAND_CLASSES.map(h => h.combos.length);
const mix=(s:any,w?:any)=>{let t=0;const o=s.actions.map(()=>0);for(let h=0;h<169;h++){const q=C[h]*(w?w[h]:1);t+=q;s.freq.forEach((f:any,i:number)=>o[i]+=q*f[h]);}return s.actions.map((x:string,i:number)=>`${x} ${(100*o[i]/t).toFixed(1)}`).join(' ')};
for (const [n,o] of [[9,2],[2,2.2]] as const) for (const S of (process.argv[2]??'15,20,25,40,60').split(',').map(Number)) for (const limp of [false,true]) {
  const g:any={n,stackBb:S,ante:{type:'bb',amount:1},openBb:o,sbLimp:limp}; const k=n-2,j=n-1; const t0=Date.now();
  const r:any=solvePreflopOpener(m,g,k,{target:0.001,maxIterations:4000});
  let ev=0;for(let h=0;h<169;h++)r.open.actions.forEach((_:any,i:number)=>ev+=C[h]/1326*r.open.freq[i][h]*r.open.ev[i][h]);
  console.log(`n${n} ${S}bb limp=${limp} it ${r.iterations} ${Date.now()-t0}ms ex ${r.exploitability.toFixed(5)} EV ${ev.toFixed(4)} | ${mix(r.open)} | BBvsR ${mix(r.vsRaise[j])}`);
  if(limp){const L=r.open.freq[1],I=r.vsLimp[j].freq[1];console.log('   BB vs limp',mix(r.vsLimp[j]), r.vsIso[j]?'| SB vs iso '+mix(r.vsIso[j],L)+' | BB vs limpjam '+mix(r.vsLimpRaise[j],I):'','| SB vs jam',mix(r.vsLimpJam[j],L));
   if(process.argv[3]) for(const l of process.argv[3].split(',')){const h=HAND_CLASSES.findIndex(x=>x.label===l);console.log('    ',l,r.open.actions.map((x:string,i:number)=>`${x} ${(100*r.open.freq[i][h]).toFixed(0)}% ${(r.open.ev[i][h]-r.open.ev[0][h]).toFixed(2)}`).join(' | '),' BB:',r.vsLimp[j].actions.map((x:string,i:number)=>`${x} ${(100*r.vsLimp[j].freq[i][h]).toFixed(0)}% ${(r.vsLimp[j].ev[i][h]-r.vsLimp[j].ev[0][h]).toFixed(2)}`).join(' | '))}
  }
}
