# Künstliches Hallen-Video zum Prüfen der Tafel-Suche und des Lesens unter harten Bedingungen:
# 4K-Bild, KLEINE Anzeigetafel (wie bei Niclas: Punkte rot oben, Uhr blau in der Mitte, Fouls blau, Viertel orange,
# graue Beschriftung HEIM/GÄSTE), LED-Flackern (dunkle Streifen wie bei Rolling Shutter + einzelne Ziffern aus),
# Schein um die LEDs, Spieler in roten und blauen Trikots, oranger Ball, Notausgang-Schild, Werbebande, Lampen.
#
# Aufruf: python3 tests/tools/hallenvideo.py <sekunden> <ordner> [--breite=3840] [--viertel=600] [--flackern=1]
#            [--tafel=X,Y] [--gop=1] [--crf=24] [--start=600]
#   --viertel: Länge eines Viertels in Sekunden (kürzer = mehr Viertel im kurzen Video)
#   --flackern=0: ohne Flackern (Vergleich)
# Ergebnis: <ordner>/halle.mp4, <ordner>/truth.json:
#   state[t] (je Sekunde) = [heim, gast, uhr_s, viertel, uhr_läuft, fouls_heim, fouls_gast], board = Tafel-Box (Pixel),
#   numbers = Boxen der Zahlen (Pixel).
# Braucht numpy, OpenCV (cv2) und ffmpeg.
import json, os, random, subprocess, sys
import numpy as np
import cv2

pos = [a for a in sys.argv[1:] if not a.startswith('--')]
opt = {a.split('=')[0]: (a.split('=', 1)[1] if '=' in a else '1') for a in sys.argv[1:] if a.startswith('--')}
SECONDS = int(pos[0]); OUT = pos[1]
W = int(opt.get('--breite', 3840)); H = W * 9 // 16
S = W / 3840                                   # Maßstab gegen 4K
QLEN = int(opt.get('--viertel', 600))
FLICKER = opt.get('--flackern', '1') != '0'
GOP = float(opt.get('--gop', 1))
CRF = opt.get('--crf', '24')
FPS = 30
os.makedirs(OUT, exist_ok=True)
rng = random.Random(7)
np_rng = np.random.default_rng(7)

# ---------------------------------------------------------------- Wahrheit (je Sekunde)
state = []
hs = as_ = 0; clock = int(opt.get('--start', QLEN)); period = 1; running = False; stop_left = 12; fh = fa = 0
for t in range(SECONDS + 1):
    if running:
        clock -= 1
        if clock <= 0:
            clock = QLEN; period = min(4, period + 1); running = False; stop_left = 20; fh = fa = 0
        elif rng.random() < 0.07:
            if rng.random() < 0.5: hs += rng.choice([1, 2, 2, 2, 3])
            else: as_ += rng.choice([1, 2, 2, 2, 3])
            if rng.random() < 0.6: running = False; stop_left = rng.randint(3, 20)
        elif rng.random() < 0.03:
            if rng.random() < 0.5: fh = min(9, fh + 1)
            else: fa = min(9, fa + 1)
            running = False; stop_left = rng.randint(3, 15)
    else:
        stop_left -= 1
        if stop_left <= 0: running = True
    state.append([hs, as_, clock, period, running, fh, fa])

# ---------------------------------------------------------------- Tafel zeichnen
BW, BH = round(340 * S), round(215 * S)
BX, BY = [round(float(v) * S) for v in opt.get('--tafel', '1730,330').split(',')]
SEGS = {'0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg', '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg'}
K = 4                                           # Überabtastung (glatte Kanten)
SLANT = 0.1

def seg_polys(x, y, w, h):
    t = 0.17 * h
    hw = h / 2
    def P(pts): return [(px + SLANT * (y + h - py), py) for px, py in pts]
    return {
        'a': P([(x + t * 0.6, y), (x + w - t * 0.6, y), (x + w - t * 1.2, y + t), (x + t * 1.2, y + t)]),
        'd': P([(x + t * 1.2, y + h - t), (x + w - t * 1.2, y + h - t), (x + w - t * 0.6, y + h), (x + t * 0.6, y + h)]),
        'g': P([(x + t * 0.9, y + hw - t / 2), (x + w - t * 0.9, y + hw - t / 2), (x + w - t * 0.5, y + hw), (x + w - t * 0.9, y + hw + t / 2), (x + t * 0.9, y + hw + t / 2), (x + t * 0.5, y + hw)]),
        'f': P([(x, y + t * 0.6), (x + t, y + t * 1.2), (x + t, y + hw - t * 0.6), (x, y + hw - t * 0.2)]),
        'e': P([(x, y + hw + t * 0.2), (x + t, y + hw + t * 0.6), (x + t, y + h - t * 1.2), (x, y + h - t * 0.6)]),
        'b': P([(x + w - t, y + t * 1.2), (x + w, y + t * 0.6), (x + w, y + hw - t * 0.2), (x + w - t, y + hw - t * 0.6)]),
        'c': P([(x + w - t, y + hw + t * 0.6), (x + w, y + hw + t * 0.2), (x + w, y + h - t * 0.6), (x + w - t, y + h - t * 1.2)]),
    }

# Zahlen auf der Tafel (Board-Koordinaten in 4K-Pixeln; Ziffern: x, y, w, h)
RED, BLUE, ORANGE = (60, 30, 255), (255, 150, 60), (60, 175, 255)        # BGR
LAYOUT = {
    'home': {'cells': [(48, 14, 22, 34), (76, 14, 22, 34)], 'col': RED},
    'away': {'cells': [(236, 14, 22, 34), (262, 14, 22, 34)], 'col': RED},
    'clock': {'cells': [(96, 98, 20, 30), (120, 98, 20, 30), (152, 98, 20, 30), (176, 98, 20, 30)], 'col': BLUE, 'colon': (144, 104, 144, 122)},
    'foulsHome': {'cells': [(40, 160, 15, 24)], 'col': BLUE},
    'foulsAway': {'cells': [(282, 160, 15, 24)], 'col': BLUE},
    'period': {'cells': [(240, 160, 16, 26)], 'col': ORANGE},
}

def texts(st):
    h_, a_, c, p, _, fh_, fa_ = st
    mm, ss = divmod(c, 60)
    return {'home': f'{h_:>2}'[-2:], 'away': f'{a_:>2}'[-2:], 'clock': f'{mm:>2}{ss:02d}', 'foulsHome': str(fh_), 'foulsAway': str(fa_), 'period': str(p)}

def board_panel():
    img = np.zeros((BH * K, BW * K, 3), np.uint8); img[:] = (38, 36, 34)
    cv2.rectangle(img, (0, 0), (BW * K - 1, BH * K - 1), (70, 70, 72), 6 * K)
    for txt, x, y in [('HEIM', 20, 70), ('GASTE', 196, 70), ('FOULS', 22, 150), ('FOULS', 258, 150), ('SPIELZEIT', 108, 196), ('VIERTEL', 222, 152)]:
        scale = (0.9 if len(txt) <= 5 else 0.55) * S * K * (0.7 if txt in ('FOULS', 'VIERTEL', 'SPIELZEIT') else 1)
        cv2.putText(img, txt, (round(x * S * K), round(y * S * K)), cv2.FONT_HERSHEY_SIMPLEX, scale, (175, 175, 180), max(1, round(2 * S * K)), cv2.LINE_AA)
    return cv2.resize(img, (BW, BH), interpolation=cv2.INTER_AREA)

PANEL = board_panel()
DIGIT_CACHE = {}

def led_layer(st, mult):
    """LED-Ebene (float 0..1 je Kanal) – mult: Helligkeit je Ziffer (Flackern)."""
    lay = np.zeros((BH * K, BW * K, 3), np.float32)
    tx = texts(st)
    for key, spec in LAYOUT.items():
        s = tx[key].rjust(len(spec['cells']))
        for i, (x, y, w, h) in enumerate(spec['cells']):
            ch = s[i]
            m = mult.get((key, i), 1.0)
            if ch == ' ' or m <= 0: continue
            polys = seg_polys(x * S * K, y * S * K, w * S * K, h * S * K)
            col = tuple(c / 255 * m for c in spec['col'])
            for sg in SEGS[ch]:
                cv2.fillPoly(lay, [np.array(polys[sg], np.int32)], col, cv2.LINE_AA)
        if 'colon' in spec:
            m = mult.get((key, 'colon'), 1.0)
            x0, y0, x1, y1 = spec['colon']
            for yy in (y0, y1):
                cv2.circle(lay, (round(x0 * S * K), round(yy * S * K)), round(2.2 * S * K), tuple(c / 255 * m for c in spec['col']), -1, cv2.LINE_AA)
    lay = cv2.resize(lay, (BW, BH), interpolation=cv2.INTER_AREA)
    return lay

def render_board(st, frame_rng):
    mult = {}
    if FLICKER:
        for key, spec in LAYOUT.items():
            for i in range(len(spec['cells'])):
                if frame_rng.random() < 0.08: mult[(key, i)] = 0.1
    lay = led_layer(st, mult)
    if FLICKER and frame_rng.random() < 0.6:
        # dunkler Streifen (Multiplex + Rolling Shutter)
        yc = frame_rng.uniform(0, BH); hh = BH * frame_rng.uniform(0.15, 0.35)
        ys = np.arange(BH)[:, None, None]
        band = np.where(np.abs(ys - yc) < hh, 0.12, 1.0).astype(np.float32)
        lay = lay * band
    glow = cv2.GaussianBlur(lay, (0, 0), 2.2 * S + 0.5) * 1.6
    core = np.clip(lay * 1.15, 0, 1)
    out = PANEL.astype(np.float32) / 255 * 0.9 + core + glow * 0.55
    return np.clip(out * 255, 0, 255).astype(np.uint8)

# ---------------------------------------------------------------- Halle
def hall_background():
    bg = np.zeros((H, W, 3), np.uint8)
    wall_h = int(H * 0.42)
    # Wand: helle Ziegel
    bg[:wall_h] = (190, 200, 205)
    for y in range(0, wall_h, max(4, round(36 * S))):
        cv2.line(bg, (0, y), (W, y), (160, 168, 172), max(1, round(3 * S)))
    # Fenster oben, Lampen
    cv2.rectangle(bg, (round(300 * S), round(60 * S)), (round(1300 * S), round(260 * S)), (235, 235, 230), -1)
    for x in range(200, 3800, 600):
        cv2.ellipse(bg, (round(x * S), round(30 * S)), (round(120 * S), round(22 * S)), 0, 0, 360, (255, 255, 255), -1)
    # Holzboden mit Linien
    floor = bg[wall_h:]
    floor[:] = (80, 140, 200)
    noise = np_rng.integers(0, 25, floor.shape[:2], dtype=np.uint8)
    floor[..., 1] = cv2.add(floor[..., 1], noise)
    cv2.line(bg, (0, round(H * 0.62)), (W, round(H * 0.62)), (40, 40, 210), max(2, round(10 * S)))
    cv2.line(bg, (0, round(H * 0.9)), (W, round(H * 0.9)), (210, 80, 30), max(2, round(10 * S)))
    cv2.ellipse(bg, (W // 2, round(H * 0.75)), (round(500 * S), round(180 * S)), 0, 0, 360, (40, 40, 210), max(2, round(8 * S)))
    # Werbebande (rote und blaue Schrift auf Weiß) und Notausgang (grün)
    cv2.rectangle(bg, (0, wall_h - round(110 * S)), (W, wall_h), (245, 245, 245), -1)
    for i, txt in enumerate(['SPORT', 'BANK', 'AUTOHAUS', 'BAECKEREI', 'ENERGIE']):
        cv2.putText(bg, txt, (round((150 + i * 760) * S), wall_h - round(25 * S)), cv2.FONT_HERSHEY_DUPLEX, 2.6 * S, (30, 30, 220) if i % 2 == 0 else (200, 90, 20), max(2, round(6 * S)), cv2.LINE_AA)
    cv2.rectangle(bg, (round(3300 * S), round(380 * S)), (round(3520 * S), round(470 * S)), (60, 200, 40), -1)
    cv2.putText(bg, 'EXIT', (round(3330 * S), round(450 * S)), cv2.FONT_HERSHEY_SIMPLEX, 2.0 * S, (255, 255, 255), max(2, round(5 * S)), cv2.LINE_AA)
    return bg

BG = hall_background()
# Spieler: (x, y, vx, vy, farbe)
players = [[rng.uniform(300, 3500) * S, rng.uniform(1100, 1950) * S, 0, 0, RED if i < 5 else (200, 70, 20)] for i in range(10)]
bench = [[(400 + 130 * i) * S, 1000 * S, RED] for i in range(4)]
ball = [W / 2, H * 0.7]

def step_players():
    for p in players:
        p[2] = 0.85 * p[2] + rng.uniform(-6, 6) * S; p[3] = 0.85 * p[3] + rng.uniform(-4, 4) * S
        p[0] = min(3700 * S, max(150 * S, p[0] + p[2])); p[1] = min(2000 * S, max(1000 * S, p[1] + p[3]))
    tgt = players[int(rng.random() * 10) if rng.random() < 0.02 else 0]
    ball[0] += (tgt[0] - ball[0]) * 0.1; ball[1] += (tgt[1] - 150 * S - ball[1]) * 0.1

def draw_people(img):
    for x, y, col in bench:
        cv2.ellipse(img, (round(x), round(y)), (round(45 * S), round(70 * S)), 0, 0, 360, col, -1)
        cv2.circle(img, (round(x), round(y - 100 * S)), round(28 * S), (120, 160, 210), -1)
    for x, y, _, _, col in players:
        cv2.ellipse(img, (round(x), round(y)), (round(55 * S), round(95 * S)), 0, 0, 360, col, -1)
        cv2.rectangle(img, (round(x - 45 * S), round(y + 80 * S)), (round(x + 45 * S), round(y + 220 * S)), (40, 40, 40), -1)
        cv2.circle(img, (round(x), round(y - 130 * S)), round(35 * S), (120, 160, 210), -1)
        cv2.putText(img, str(int(x) % 15), (round(x - 30 * S), round(y + 20 * S)), cv2.FONT_HERSHEY_SIMPLEX, 1.8 * S, (255, 255, 255), max(2, round(5 * S)))
    cv2.circle(img, (round(ball[0]), round(ball[1])), round(30 * S), (30, 120, 240), -1)

# ---------------------------------------------------------------- Video
proc = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                         '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', CRF, '-g', str(round(FPS * GOP)), '-bf', '0', '-pix_fmt', 'yuv420p', '-an',
                         '-movflags', '+faststart', f'{OUT}/halle.mp4'], stdin=subprocess.PIPE)
frame_rng = random.Random(11)
board_cache = {}
for fi in range(SECONDS * FPS):
    t = fi // FPS
    st = state[t]
    step_players()
    img = BG.copy()
    draw_people(img)
    img[BY:BY + BH, BX:BX + BW] = render_board(st, frame_rng)
    # leichtes Rauschen nur um die Tafel (Rechenzeit)
    proc.stdin.write(img.tobytes())
proc.stdin.close(); proc.wait()

def box(spec):
    xs = [c[0] for c in spec['cells']] + [c[0] + c[2] for c in spec['cells']]
    ys = [c[1] for c in spec['cells']] + [c[1] + c[3] for c in spec['cells']]
    return [round(BX + min(xs) * S), round(BY + min(ys) * S), round((max(xs) - min(xs)) * S), round((max(ys) - min(ys)) * S)]

json.dump({'state': state, 'fps': FPS, 'size': [W, H], 'board': [BX, BY, BW, BH], 'numbers': {k: box(v) for k, v in LAYOUT.items()}, 'flackern': FLICKER},
          open(f'{OUT}/truth.json', 'w'))
print('ok', W, H, SECONDS)
