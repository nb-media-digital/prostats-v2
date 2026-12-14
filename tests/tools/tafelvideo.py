# Künstliches Spielvideo zum Messen des Scans: LED-Anzeigetafel (7-Segment) mit bekannter Wahrheit je Sekunde
# auf bewegtem ffmpeg-Testbild (1280 × 720, 30 Bilder/s, H.264).
# Aufruf: python3 tests/tools/tafelvideo.py <sekunden> <ordner> [schluesselbild_abstand_s=1]
#           [--aufwaermen S] [--aufwaermen-stand H:G] [--sprung T:DX:DY]
#   --aufwaermen S: S Sekunden Aufwärmen vor dem Spiel (Uhr steht auf 10:00, Tafel zeigt --aufwaermen-stand, z. B. 12:10)
#   --sprung T:DX:DY: ab Sekunde T ist die Tafel um DX/DY Pixel verschoben (Kamera bewegt, mehr als der Ausgleich schafft)
# Ergebnis: <ordner>/spiel.mp4 und <ordner>/truth.json (state[t] = [heim, gast, uhr_s, viertel, uhr_läuft], start = Spielbeginn).
# Braucht Pillow und ffmpeg. Felder der Tafel für den Scan: siehe FIELDS in scanbench.py.
import json, random, sys, os, subprocess
from PIL import Image, ImageDraw
pos = [a for a in sys.argv[1:] if not a.startswith('--')]
opt = {a.split('=')[0]: (a.split('=', 1)[1] if '=' in a else '1') for a in sys.argv[1:] if a.startswith('--')}
SECONDS = int(pos[0]); OUT = pos[1]
GOP = float(pos[2]) if len(pos) > 2 else 1.0
WARM = int(opt.get('--aufwaermen', 0))
WSCORE = [int(x) for x in opt.get('--aufwaermen-stand', '0:0').split(':')]
JUMP = [int(x) for x in opt['--sprung'].split(':')] if '--sprung' in opt else None
random.seed(42)
os.makedirs(f'{OUT}/b', exist_ok=True)
SEG = {'0':'abcdef','1':'bc','2':'abdeg','3':'abcdg','4':'bcfg','5':'acdfg','6':'acdefg','7':'abc','8':'abcdefg','9':'abcdfg'}
def digit(d, x, y, w, h, col, dim=(40,10,10)):
    t = max(4, w // 6)
    segs = {'a': [(x+t, y), (x+w-t, y+t)], 'd': [(x+t, y+h-t), (x+w-t, y+h)], 'g': [(x+t, y+h//2-t//2), (x+w-t, y+h//2+t//2)],
            'f': [(x, y+t), (x+t, y+h//2-t//2)], 'b': [(x+w-t, y+t), (x+w, y+h//2-t//2)], 'e': [(x, y+h//2+t//2), (x+t, y+h-t)], 'c': [(x+w-t, y+h//2+t//2), (x+w, y+h-t)]}
    on = SEG.get(d, '')
    for k, r in segs.items(): dr.rectangle(r, fill=col if k in on else dim)
# Wahrheit
state = []
hs = as_ = 0; clock = 600; period = 1; running = False; stop_left = 15
for t in range(min(WARM, SECONDS)): state.append([WSCORE[0], WSCORE[1], 600, 1, False])   # Aufwärmen: Vorspiel-Stand, Uhr steht
for t in range(WARM, SECONDS):
    if running:
        clock -= 1
        if clock <= 0: clock = 600; period = min(4, period + 1); running = False; stop_left = 60
        elif random.random() < 0.06:
            if random.random() < 0.5: hs += random.choice([1, 2, 2, 2, 3])
            else: as_ += random.choice([1, 2, 2, 2, 3])
            if random.random() < 0.6: running = False; stop_left = random.randint(3, 25)
        elif random.random() < 0.03: running = False; stop_left = random.randint(3, 40)
    else:
        stop_left -= 1
        if stop_left <= 0: running = True
    state.append([hs, as_, clock, period, running])
W, H = 520, 130
for t, (h_, a_, c, p, _) in enumerate(state):
    img = Image.new('RGB', (W, H), (14, 14, 18)); dr = ImageDraw.Draw(img)
    RED, AMB = (255, 40, 30), (255, 170, 20)
    for i, ch in enumerate(f'{h_:>2}'.replace(' ', 'x')): (digit(ch, 20 + i * 46, 30, 36, 70, RED) if ch != 'x' else None)
    for i, ch in enumerate(f'{a_:>2}'.replace(' ', 'x')): (digit(ch, 410 + i * 46, 30, 36, 70, RED) if ch != 'x' else None)
    mm, ss = divmod(c, 60); txt = f'{mm:>2}{ss:02d}'
    for i, ch in enumerate(txt): (digit(ch, 165 + i * 44 + (14 if i >= 2 else 0), 20, 34, 64, AMB) if ch != ' ' else None)
    dr.rectangle([253, 40, 259, 46], fill=AMB); dr.rectangle([253, 62, 259, 68], fill=AMB)
    digit(str(p), 245, 92, 18, 32, (60, 220, 60), dim=(10, 30, 10))
    img.save(f'{OUT}/b/{t:05d}.png')
json.dump({'state': state, 'board': {'x': 380, 'y': 40, 'w': W, 'h': H}, 'size': [1280, 720], 'start': WARM + 14, 'warmup': WARM, 'sprung': JUMP}, open(f'{OUT}/truth.json', 'w'))
ox = f"if(gte(t\\,{JUMP[0]})\\,{380 + JUMP[1]}\\,380)" if JUMP else '380'
oy = f"if(gte(t\\,{JUMP[0]})\\,{40 + JUMP[2]}\\,40)" if JUMP else '40'
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'testsrc2=s=1280x720:r=30:d={SECONDS}',
                '-framerate', '1', '-i', f'{OUT}/b/%05d.png', '-filter_complex', f'[0][1]overlay=x={ox}:y={oy}:shortest=1',
                '-c:v', 'libx264', '-g', str(round(30 * GOP)), '-bf', '2', '-pix_fmt', 'yuv420p', '-an', f'{OUT}/spiel.mp4'], check=True)
print('ok', SECONDS, 's, Endstand', hs, as_, 'Viertel', period, '→', f'{OUT}/spiel.mp4')
