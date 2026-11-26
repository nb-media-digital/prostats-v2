import numpy as np, cv2, json
fr=np.load('/tmp/clip/frames6_half.npy')
N=len(fr)
def tosec(s):
    if '.' in s: return float(s)            # ss.t
    m,ss=s.split(':'); return int(m)*60+int(ss)
A={}
def put(a,b,v):
    for s in range(a,b+1): A[s]=v
put(0,2,'20:00'); put(3,22,'10:00')
seq={23:'9:59',24:'9:57',25:'9:55',26:'9:53',27:'9:51',28:'9:49',29:'9:47',30:'9:45'}
A.update(seq); put(31,33,'9:44')
for s in range(34,69): t=582-2*(s-34); A[s]=f'{t//60}:{t%60:02d}'   # 34 -> 9:42
put(69,76,'8:33'); put(77,82,'8:31')
for s in range(83,87): t=509-2*(s-83); A[s]=f'{t//60}:{t%60:02d}'   # 83 -> 8:29
put(87,91,'8:21')
for s in range(92,95): t=499-2*(s-92); A[s]=f'{t//60}:{t%60:02d}'
put(95,102,'8:13')
for s in range(103,138):
    t=492 if s==103 else 490-2*(s-104); A[s]=f'{t//60}:{t%60:02d}'
A.update({138:'5:07',144:'4:56',145:'4:37',146:'4:16',147:'4:03',148:'3:36',151:'2:57',152:'2:55',156:'2:10',157:'2:03',158:'1:50',159:'1:24',160:'1:10',161:'1:08',162:'1:06',163:'1:04',164:'1:02',165:'55.2',166:'55.2',167:'53.2',168:'27.3',169:'13.5',170:'0:00',171:'0:04',172:'0:06',173:'0:08',174:'0:10'})
put(139,143,'5:05'); put(149,150,'3:23'); put(153,155,'2:16')
assert A[34]=='9:42' and A[68]=='8:34' and A[86]=='8:23' and A[94]=='8:15' and A[104]=='8:10' and A[137]=='7:04', (A[34],A[68],A[86],A[94],A[104],A[137])
assert len(A)==175
# per-frame clock label
clk=fr[:,92:162,72:250]
g=np.stack([cv2.resize(x.max(2),(60,24),interpolation=cv2.INTER_AREA).astype(float) for x in clk])
u=np.stack([cv2.resize(x[:,135:178].max(2),(16,24),interpolation=cv2.INTER_AREA).astype(float) for x in clk])
d=np.r_[0,[np.abs(u[i]-u[i-1]).mean() for i in range(1,N)]]
lab=[None]*N
for s in range(175):
    lab[s*6]=A[s]
for s in range(174):
    a,b=A[s],A[s+1]; i0=s*6
    if a==b:
        for i in range(i0,i0+6): lab[i]=a
        continue
    ta,tb=tosec(a),tosec(b)
    if ':' in a and ':' in b and 0<ta-tb<=3 and ta>60:
        k=int(ta-tb)
        if k!=2: continue
        sc=[sum(d[f] for f in range(max(1,i0-9),min(N,i0+16)) if f%3==r) for r in range(3)]
        r=int(np.argmax(sc)); v=ta
        for off in range(1,6):
            if (i0+off)%3==r: v-=1
            lab[i0+off]=f'{int(v)//60}:{int(v)%60:02d}'
    elif ':' in a and ':' in b and ta<tb and ta<60:   # break counting up
        pass
L={'clock':lab}
def score(i,ch):
    return ch
home=[]; away=[]
for i in range(N):
    h='0' if i<367 else '2' if i<736 else '5' if i<828 else '13' if i<881 else '15' if i<999 else '16'
    a='0' if i<773 else '2' if i<828 else '6' if i<887 else '8' if i<913 else '11' if i<938 else '12' if i<941 else '14' if i<1007 else '16'
    home.append(h); away.append(a)
chg_h=[367,736,828,881,999]; chg_a=[773,828,887,913,938,941,1007]
L['home']=[None if any(abs(i-c)<=1 or i==c-2 for c in chg_h) else v for i,v in enumerate(home)]
L['away']=[None if any(abs(i-c)<=1 or i==c-2 for c in chg_a) else v for i,v in enumerate(away)]
L['home_all']=home; L['away_all']=away
L['period']=[None if i<18 else '1' for i in range(N)]
L['anchors']={str(s*6):A[s] for s in range(175)}
json.dump(L,open('labels.json','w'))
print('clock labeled',sum(x is not None for x in lab),'of',N)
print('diff stats',np.percentile(d,[50,80,95]).round(2))
