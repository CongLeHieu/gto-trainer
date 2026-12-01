import { generatePayouts, PAYOUT_CURVES, presetPayouts, defaultSeats, paidPlaces, withEventType, withFieldSize, withPayoutPreset, defaultSettings, validateSettings, sitePreset, parsePayoutTable } from '../../src/lib/tournament';
const fmt=(x:number)=>(x*100).toFixed(2)+'%';
for (const p of ['top10','top12_5','top15','top20','winnerHeavy','flat'] as const) {
  console.log('== '+p);
  for (const n of [6,9,18,45,100,1000,10000]) {
    const t = generatePayouts(n, PAYOUT_CURVES[p]);
    const ft = t.slice(0,9).reduce((a,b)=>a+b,0);
    console.log(n, 'paid',t.length,'1st',fmt(t[0]),'2nd',fmt(t[1]??0),'3rd',fmt(t[2]??0),'9th',fmt(t[8]??0),'min',fmt(t[t.length-1]),'minx',(t[t.length-1]*n).toFixed(2),'1st x',(t[0]*n).toFixed(0),'FT',fmt(ft), '1/2',(t[0]/(t[1]??1)).toFixed(2));
  }
}
// first 12 places of 10000 top15
console.log(generatePayouts(10000,PAYOUT_CURVES.top15).slice(0,12).map(x=>(x*10000).toFixed(0)).join(' '));
console.log(generatePayouts(100,PAYOUT_CURVES.top15).map(x=>(x*100).toFixed(2)).join(' '));
console.log(generatePayouts(1000,PAYOUT_CURVES.top15).slice(0,20).map(x=>(x*1000).toFixed(1)).join(' '));
// number of distinct pay jumps near bubble
const t=generatePayouts(1000,PAYOUT_CURVES.top15); console.log('last 10 x buyin', t.slice(-10).map(x=>(x*1000).toFixed(3)).join(' '));
// satellite
for (const n of [9,10,11,15,45,100]) { console.log('sat',n,defaultSeats(n)); }
let s = withEventType(withFieldSize(defaultSettings(),10),'satellite'); console.log('sat10', s.seats, s.payouts, validateSettings(s));
s = withEventType(withFieldSize(defaultSettings(),9),'satellite'); console.log('sat9', s.seats, validateSettings(s));
s = withFieldSize(withEventType(defaultSettings(),'satellite'),50); console.log('sat after field change 1000->50', s.seats, s.payouts.length, validateSettings(s));
s = withFieldSize(withEventType(defaultSettings(),'satellite'),5); console.log('sat 1000->5', s.seats, validateSettings(s));
// sng type
s = withEventType(withFieldSize(defaultSettings(),6),'sng'); console.log('sng6', s.payouts.map(fmt), s.tableSize);
s = withEventType(withFieldSize(defaultSettings(),9),'sng'); console.log('sng9', s.payouts.map(fmt));
// PKO -> KO preserving
s = withEventType(defaultSettings(),'ko'); console.log('ko', s.bounty);
// satellite preset with non-satellite event
s = withPayoutPreset(defaultSettings(),'satellite'); console.log('freezeout with sat preset', s.eventType, s.seats, validateSettings(s));
// stage vs field
s = {...defaultSettings(), fieldSize: 9, stage:'bubble'}; console.log(validateSettings(s));
console.log(parsePayoutTable('1. 20%\n2. 12.5%\n3. 9%'));
console.log(parsePayoutTable('$1,200 $800 $500'));
console.log(parsePayoutTable('1st: 1000\n2nd: 600'));
console.log(parsePayoutTable('1-2: 500\n3-5: 200'));
