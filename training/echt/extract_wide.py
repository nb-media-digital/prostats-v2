import subprocess, numpy as np
V='/mnt/user-data/uploads/f531a84b-Aufzeichnung_2026-11-26_105534.mp4'
WIDE={'home':(20,270,0,160),'away':(420,640,0,160),'clock':(110,500,170,345),'period':(260,400,10,150)}
W,H=640,464
p=subprocess.Popen(['ffmpeg','-v','error','-i',V,'-vf','fps=6','-f','rawvideo','-pix_fmt','rgb24','-'],stdout=subprocess.PIPE)
raw={k:[] for k in WIDE}
while True:
    b=p.stdout.read(W*H*3)
    if len(b)<W*H*3: break
    f=np.frombuffer(b,np.uint8).reshape(H,W,3)
    for k,(x0,x1,y0,y1) in WIDE.items(): raw[k].append(f[y0:y1,x0:x1].copy())
np.savez('wide6.npz',**{k:np.stack(v) for k,v in raw.items()})
print({k:np.stack(v).shape for k,v in raw.items()})
