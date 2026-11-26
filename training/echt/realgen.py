"""Trainingsbeispiele aus dem echten Clip: zufaellige Box wie vom Nutzer gezogen, App-Skalierung (Hoehe 64),
niedrige Aufloesung, Farbe/Helligkeit/JPEG variiert, Slot-Rechtecke leicht verschoben."""
import numpy as np, cv2, json, sys
sys.path.insert(0, '/home/claude/prostats-v2/training')
import gen
from gen import features
OFF={'home':(20,0),'away':(420,0),'clock':(110,170),'period':(260,10)}
# Ziffernplaetze in Vollbild-Koordinaten (Clip 640x464)
SLOTS={'home':([(56,130),(138,212)],(33,125)),'away':([(461,535),(543,617)],(33,125)),
       'clock':([(160,220),(238,298),(336,396),(406,466)],(226,304)),'period':([(294,342)],(36,120))}
def clock_chars(s):
    if '.' in s: d=s.replace('.',''); return list(d.ljust(4,'x')[:4]) if len(d)==3 else None
    m,ss=s.split(':'); d=str(int(m))+ss; return list(d.rjust(4,'x'))
def score_chars(s): return list(s.rjust(2,'x'))
def make(rng, W, L, k, i):
    lab=L[k][i]
    if lab is None: return []
    chars=clock_chars(lab) if k=='clock' else score_chars(lab) if k in('home','away') else [lab]
    if chars is None: return []
    img=W[k][i].astype(np.float32)/255; ox,oy=OFF[k]
    slots,(by0,by1)=SLOTS[k]; slots=[(a-ox,b-ox) for a,b in slots]; by0-=oy; by1-=oy
    sw=np.mean([b-a for a,b in slots]); bh=by1-by0
    # Box wie vom Nutzer gezogen
    x0=slots[0][0]+rng.uniform(-0.5,0.55)*sw; x1=slots[-1][1]+rng.uniform(-0.05,0.6)*sw
    y0=by0-rng.uniform(-0.04,0.35)*bh; y1=by1+rng.uniform(-0.04,0.35)*bh
    H,Wd=img.shape[:2]; x0=max(0,x0); y0=max(0,y0); x1=min(Wd,x1); y1=min(H,y1)
    c=img[int(y0):int(np.ceil(y1)), int(x0):int(np.ceil(x1))]
    ch,cw=c.shape[:2]
    # niedrige Quellaufloesung
    f=rng.uniform(0.15,1.0)
    if f<0.95: c=cv2.resize(c,(max(3,int(cw*f)),max(3,int(ch*f))),interpolation=cv2.INTER_AREA)
    ow=max(8,round(cw/ch*64))
    c=cv2.resize(c,(ow,64),interpolation=cv2.INTER_AREA if c.shape[0]>64 else cv2.INTER_LINEAR)
    # Farbe / Helligkeit
    if rng.random()<0.25:  # andere LED-Farbe (Kanaele tauschen)
        c=c[...,rng.permutation(3)]
    g=rng.uniform(0.7,1.4); c=np.clip(c,0,1)**g*rng.uniform(0.7,1.3)+rng.uniform(-0.05,0.05)
    if rng.random()<0.4: c=cv2.GaussianBlur(c,(0,0),rng.uniform(0.3,1.5))
    c+=rng.normal(0,rng.uniform(0,0.03),c.shape).astype(np.float32); c=np.clip(c,0,1)
    if rng.random()<0.5:
        ok,enc=cv2.imencode('.jpg',(c[...,::-1]*255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,int(rng.uniform(35,90))])
        c=cv2.imdecode(enc,cv2.IMREAD_COLOR)[...,::-1].astype(np.float32)/255
    s=64/ch
    out=[]
    sl=list(slots); labs=list(chars)
    if k in('home','away') and rng.random()<0.2:  # Hunderterstelle (leer)
        p=slots[1][0]-slots[0][0]; sl=[(slots[0][0]-p,slots[0][1]-p)]+sl; labs=['x']+labs
    for (a,b),lc in zip(sl,labs):
        if (b-x0)<0.2*sw: continue   # Platz liegt (fast) ganz ausserhalb der Box: kommt in der App nicht vor
        j=lambda q: rng.uniform(-q,q)
        # Platz so ungenau wie ihn die App aus dem Leuchten bestimmt (oft etwas breiter/verschoben durch Schein)
        cx=(a+b)/2+j(0.2)*sw; ww=(b-a)*rng.uniform(0.8,1.35)
        X0=(cx-ww/2-x0)*s; X1=(cx+ww/2-x0)*s; Y0=(by0-y0+j(0.1)*bh)*s; Y1=(by1-y0+j(0.1)*bh)*s
        out.append((features(c,X0,X1,Y0,Y1),gen.LABELS.index(lc)))
    # verrutschte Plaetze ("m"): Fenster halb auf einer leuchtenden Ziffer
    lit=[(a,b) for (a,b),lc in zip(sl,labs) if lc!='x']
    if lit and rng.random()<0.6:
        a,b=lit[rng.integers(len(lit))]
        cx=(a+b)/2+rng.choice([-1,1])*rng.uniform(0.38,0.7)*sw; ww=(b-a)*rng.uniform(0.8,1.3)
        if rng.random()<0.25: ww=(b-a)*rng.choice([rng.uniform(0.4,0.6),rng.uniform(1.8,2.3)]); cx=(a+b)/2+rng.uniform(-0.2,0.2)*sw
        if cx-ww/2>x0-0.3*sw and cx+ww/2<x1+0.3*sw:
            X0=(cx-ww/2-x0)*s; X1=(cx+ww/2-x0)*s; Y0=(by0-y0+j(0.1)*bh)*s; Y1=(by1-y0+j(0.1)*bh)*s
            out.append((features(c,X0,X1,Y0,Y1),gen.LABELS.index('m')))
    return out
if __name__=='__main__':
    Wz=np.load('wide6.npz'); W={k:Wz[k] for k in Wz.files}; L=json.load(open('labels.json'))
    seed=int(sys.argv[1]); outp=sys.argv[2]; holdout=lambda i: i%7==3
    rng=np.random.default_rng(seed); gen.rng=rng
    X=[];y=[]
    for k,K in [('home',10),('away',10),('clock',5),('period',2)]:
        for i in range(len(L[k])):
            if holdout(i): continue
            for _ in range(K):
                for f,l in make(rng,W,L,k,i): X.append(f); y.append(l)
    X=np.array(X,np.float32); y=np.array(y)
    np.savez_compressed(outp,X=X,y=y); print(outp,X.shape,np.bincount(y,minlength=12))
