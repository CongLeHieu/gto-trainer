# Reads logs of realism6-referee.mts (V=1): postflop grades given after a street with three or more players; pairs of limps and short flats.
import re, sys
g = n = 0; ex = []
for f in sys.argv[1:]:
    L = open(f).read().split('\n')
    for i, l in enumerate(L):
        if not l.startswith('    ['): continue
        d = re.findall(r'\[([^\]]*)\]', l); many = False
        for x in d:
            if 'người' in x and 'pot' in x and 'người: ' in x: many = True; continue
            if many and re.match(r'(Flop|Turn|River), pot [\d.]+bb:', x) and 'vòng cược' not in x:
                n += 1; m = re.search(r' (best|correct|inaccuracy|mistake|blunder) ([\d.]+)', x)
                if m: g += 1; ex.append((L[i-1].split(' ')[1], x))
print('decisions heads-up after a street with 3+ players:', n, 'graded:', g); print(*ex, sep='\n')
