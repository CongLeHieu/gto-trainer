# python3 qa/scripts/poker-kosim.py
# 50% PKO, chip-neutral random play: how much money does a doubled stack win later compared with a starting stack? (value of chips incl. future bounties)
import random
def run(n,stacks,heads):
    st=stacks[:];hd=heads[:];cash=[0.]*n;alive=list(range(n))
    while len(alive)>1:
        a,b=random.sample(alive,2);x=min(st[a],st[b]);
        if random.random()<.5:a,b=b,a
        st[a]+=x;st[b]-=x
        if st[b]<=1e-9:
            cash[a]+=hd[b]/2;hd[a]+=hd[b]/2;alive.remove(b)
    w=alive[0];cash[w]+=hd[w];return cash,w
random.seed(2);N=63;R=60000
def v(h0):
    a=b=0
    for _ in range(R):
        c,w=run(N,[2.]+[1.]*(N-1),[h0]+[.5]*(N-1)); a+=c[0]+(w==0)*32; b+=(sum(c[1:])+(w!=0)*32)/(N-1)
    return a/R,b/R
A=v(.75);B=v(.5);print('2S head 1.5x',A,'2S head 1x',B)
win=A[0]+.25-1;p=1/(1+win);print('first-hand all-in: gain',win,'lose 1; equity needed',p,'= bounty of',1/p-2,'starting stacks')
