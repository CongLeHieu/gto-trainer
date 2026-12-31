// writes PokerStars hands for the import test: /tmp/hh/h1.txt (6 hands), /tmp/hh/h.txt (15 hands); mkdir -p /tmp/hh first
// seats: BTN is seat 1; SB 2, BB 3, UTG 4, UTG+1 5, LJ 6, HJ 7, CO 8
const N=['BTN','SB','BB','UTG','UTG1','LJ','HJ','CO'];
function hand(id,hero,stacks,cards,acts,tail){const nm=(p)=>p===hero?'HeroVN':'p_'+p;
let s=`PokerStars Hand #${id}: Tournament #3912345678, $10.00+$1.00 USD Hold'em No Limit - Level XII (500/1000) - 2026/12/28 20:1${id%10}:05 ET\nTable '3912345678 14' 8-max Seat #1 is the button\n`;
N.forEach((p,i)=>s+=`Seat ${i+1}: ${nm(p)} (${stacks[p]} in chips)\n`);N.forEach(p=>s+=`${nm(p)}: posts the ante 125\n`);
s+=`${nm('SB')}: posts small blind 500\n${nm('BB')}: posts big blind 1000\n*** HOLE CARDS ***\nDealt to HeroVN [${cards}]\n`;
for(const [p,a] of acts)s+=`${nm(p)}: ${a}\n`;return s+tail(nm)+'\n\n\n';}
const st=(o)=>Object.assign({BTN:40125,SB:40125,BB:40125,UTG:40125,UTG1:40125,LJ:40125,HJ:40125,CO:40125},o);
let o='';
// 1 cold call AJs BTN vs HJ, SB squeeze shove 22bb, hero folds
o+=hand(250000000001,'BTN',st({SB:22125}),'As Js',[['UTG','folds'],['UTG1','folds'],['LJ','folds'],['HJ','raises 1100 to 2100'],['CO','folds'],['BTN','calls 2100'],['SB','raises 19900 to 22000 and is all-in'],['BB','folds'],['HJ','folds'],['BTN','folds']],n=>`Uncalled bet (19900) returned to ${n('SB')}\n${n('SB')} collected 8300 from pot\n*** SUMMARY ***\nTotal pot 8300 | Rake 0`);
// 2 resteal K9o SB 18bb vs CO open, hero shoves
o+=hand(250000000002,'SB',st({SB:18125}),'Kd 9c',[['UTG','folds'],['UTG1','folds'],['LJ','folds'],['HJ','folds'],['CO','raises 1100 to 2100'],['BTN','folds'],['SB','raises 15900 to 18000 and is all-in'],['BB','folds'],['CO','folds']],n=>`Uncalled bet (15900) returned to ${n('SB')}\n${n('SB')} collected 6200 from pot\n*** SUMMARY ***\nTotal pot 6200 | Rake 0`);
// 3 BB 54s, UTG open HJ call 20bb, folds
o+=hand(250000000003,'BB',st({BTN:20125,SB:20125,BB:20125,UTG:20125,UTG1:20125,LJ:20125,HJ:20125,CO:20125}),'5s 4s',[['UTG','raises 1000 to 2000'],['UTG1','folds'],['LJ','folds'],['HJ','calls 2000'],['CO','folds'],['BTN','folds'],['SB','folds'],['BB','calls 1000']],n=>`*** FLOP *** [Ah Kd 8c]\n${n('BB')}: checks\n${n('UTG')}: bets 2000\n${n('HJ')}: folds\n${n('BB')}: folds\nUncalled bet (2000) returned to ${n('UTG')}\n${n('UTG')} collected 7500 from pot\n*** SUMMARY ***\nTotal pot 7500 | Rake 0`);
// 4 QQ UTG+1 vs UTG open, 3-bet 40bb; UTG folds
o+=hand(250000000004,'UTG1',st({}),'Qs Qd',[['UTG','raises 1000 to 2000'],['UTG1','raises 4000 to 6000'],['LJ','folds'],['HJ','folds'],['CO','folds'],['BTN','folds'],['SB','folds'],['BB','folds'],['UTG','folds']],n=>`Uncalled bet (4000) returned to ${n('UTG1')}\n${n('UTG1')} collected 6500 from pot\n*** SUMMARY ***\nTotal pot 6500 | Rake 0`);
// 5 hero opens TT UTG, UTG+1 calls, BB squeezes, hero folds
o+=hand(250000000005,'UTG',st({}),'9s 9d',[['UTG','raises 1000 to 2000'],['UTG1','calls 2000'],['LJ','folds'],['HJ','folds'],['CO','folds'],['BTN','folds'],['SB','folds'],['BB','raises 8000 to 10000'],['UTG','calls 8000'],['UTG1','folds']],n=>`*** FLOP *** [2h 7d 8c]\n${n('BB')}: checks\n${n('UTG')}: checks\n*** TURN *** [2h 7d 8c] [Kc]\n${n('BB')}: checks\n${n('UTG')}: checks\n*** RIVER *** [2h 7d 8c Kc] [3c]\n${n('BB')}: checks\n${n('UTG')}: checks\n*** SHOW DOWN ***\n${n('BB')}: shows [Ah Qh] (high card Ace)\n${n('UTG')}: shows [9s 9d] (a pair of Nines)\n${n('UTG')} collected 23500 from pot\n*** SUMMARY ***\nTotal pot 23500 | Rake 0`);
// 6 hero AQo CO call behind open + call (over-call) BTN; 
o+=hand(250000000006,'BTN',st({}),'8h 8d',[['UTG','folds'],['UTG1','folds'],['LJ','raises 1200 to 2200'],['HJ','folds'],['CO','calls 2200'],['BTN','calls 2200'],['SB','folds'],['BB','folds']],n=>`*** FLOP *** [Ah Kd 8c]\n${n('LJ')}: checks\n${n('CO')}: checks\n${n('BTN')}: bets 3000\n${n('LJ')}: folds\n${n('CO')}: folds\nUncalled bet (3000) returned to ${n('BTN')}\n${n('BTN')} collected 9100 from pot\n*** SUMMARY ***\nTotal pot 9100 | Rake 0`);
require('fs').writeFileSync('/tmp/hh/h1.txt',o);
o='';let id=250000000010;
for(const c of ['As Qs','Ks Qs','Js Jd','As Js'])o+=hand(id++,'HJ',st({}),c,[['UTG','folds'],['UTG1','folds'],['LJ','raises 1000 to 2000'],['HJ','raises 4000 to 6000'],['CO','folds'],['BTN','folds'],['SB','folds'],['BB','folds'],['LJ','folds']],n=>`Uncalled bet (4000) returned to ${n('HJ')}\n${n('HJ')} collected 6500 from pot\n*** SUMMARY ***\nTotal pot 6500 | Rake 0`);
o+=hand(id++,'UTG1',st({}),'As Qs',[['UTG','raises 1000 to 2000'],['UTG1','raises 4000 to 6000'],['LJ','folds'],['HJ','folds'],['CO','folds'],['BTN','folds'],['SB','folds'],['BB','folds'],['UTG','folds']],n=>`Uncalled bet (4000) returned to ${n('UTG1')}\n${n('UTG1')} collected 6500 from pot\n*** SUMMARY ***\nTotal pot 6500 | Rake 0`);
for(const s of [15,20,25,30,40])for(const c of ['As Js','Ts Td']){const a=s*1000,call=[ 'raises '+(a-2000)+' to '+a+' and is all-in'];
o+=hand(id++,'BTN',st({SB:a+125}),c,[['UTG','folds'],['UTG1','folds'],['LJ','folds'],['HJ','raises 1000 to 2000'],['CO','folds'],['BTN','calls 2000'],['SB',call[0]],['BB','folds'],['HJ','folds'],['BTN','folds']],n=>`Uncalled bet (${a-2000}) returned to ${n('SB')}\n${n('SB')} collected 8000 from pot\n*** SUMMARY ***\nTotal pot 8000 | Rake 0`);}
require('fs').writeFileSync('/tmp/hh/h.txt',o);
