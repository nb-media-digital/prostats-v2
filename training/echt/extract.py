import subprocess, numpy as np, cv2, sys, json
V='/mnt/user-data/uploads/f531a84b-Aufzeichnung_2026-11-26_105534.mp4'
BOX={'home':(70,225,22,130),'away':(468,622,22,130),'clock':(150,492,190,318),'period':(295,372,28,125)}
W,H=640,464
p=subprocess.Popen(['ffmpeg','-v','error','-i',V,'-vf','fps=6','-f','rawvideo','-pix_fmt','rgb24','-'],stdout=subprocess.PIPE)
raw={k:[] for k in BOX}
while True:
    b=p.stdout.read(W*H*3)
    if len(b)<W*H*3: break
    f=np.frombuffer(b,np.uint8).reshape(H,W,3)
    for k,(x0,x1,y0,y1) in BOX.items(): raw[k].append(f[y0:y1,x0:x1].copy())
np.savez_compressed('raw6.npz',**{k:np.stack(v) for k,v in raw.items()})
# app-like: resized to height 64, RGBA binary
for k,v in raw.items():
    h,w=v[0].shape[:2]; ow=max(8,round(w/h*64))
    arr=np.stack([cv2.resize(x,(ow,64),interpolation=cv2.INTER_AREA) for x in v])
    rgba=np.concatenate([arr,np.full(arr.shape[:3]+(1,),255,np.uint8)],3)
    with open(f'{k}.bin','wb') as fh:
        fh.write(np.array([len(arr),ow,64],np.int32).tobytes()); fh.write(rgba.tobytes())
    print(k,arr.shape)
