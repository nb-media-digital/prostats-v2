"""Erzeugt kuenstliche LED-Ziffern (realistisch: Schein, Unschaerfe, niedrige Aufloesung, Beschriftung, Nachbarziffern)
und berechnet daraus dieselben Merkmale wie die App (src/core/net.js: features())."""
import numpy as np, cv2

BITS = {'0':'1111110','1':'0110000','2':'1101101','3':'1111001','4':'0110011','5':'1011011',
        '6':'1011111','7':'1110000','8':'1111111','9':'1111011'}
ALT = {'6':'0011111','7':'1110010','9':'1110011'}
FW, FH = 16, 28   # Merkmalsraster
rng = np.random.default_rng(0)

def hsv2rgb(h, s, v):
    c = np.uint8([[[h / 2, s * 255, v * 255]]]); return cv2.cvtColor(c, cv2.COLOR_HSV2RGB)[0, 0].astype(np.float32) / 255

def seg_polys(x0, y0, dw, dh, t, gap, skew, shape):
    tw = t * dh  # Strichdicke in px
    def P(x, y): return (x0 + x + skew * (dh - y), y0 + y)
    m = dh / 2
    segs = {
        'a': ('h', tw / 2 + gap, dw - tw / 2 - gap, tw / 2),
        'd': ('h', tw / 2 + gap, dw - tw / 2 - gap, dh - tw / 2),
        'g': ('h', tw / 2 + gap, dw - tw / 2 - gap, m),
        'f': ('v', tw / 2, tw / 2 + gap, m - gap),
        'b': ('v', dw - tw / 2, tw / 2 + gap, m - gap),
        'e': ('v', tw / 2, m + gap, dh - tw / 2 - gap),
        'c': ('v', dw - tw / 2, m + gap, dh - tw / 2 - gap),
    }
    out = []
    for k in 'abcdefg':
        o, p1, p2, p3 = segs[k]
        h = tw / 2
        if o == 'h':
            xa, xb, y = p1, p2, p3
            if shape == 0: pts = [P(xa, y - h), P(xb, y - h), P(xb, y + h), P(xa, y + h)]
            else: pts = [P(xa, y), P(xa + h, y - h), P(xb - h, y - h), P(xb, y), P(xb - h, y + h), P(xa + h, y + h)]
        else:
            x, ya, yb = p1, p2, p3
            if shape == 0: pts = [P(x - h, ya), P(x + h, ya), P(x + h, yb), P(x - h, yb)]
            else: pts = [P(x, ya), P(x + h, ya + h), P(x + h, yb - h), P(x, yb), P(x - h, yb - h), P(x - h, ya + h)]
        out.append(np.array(pts, np.float32))
    return out

def draw_digit(layer, ch, x0, y0, dw, dh, t, gap, skew, shape, dots, S):
    bits = BITS[ch] if ch in BITS else '0000000'
    if ch in ALT and rng.random() < 0.3: bits = ALT[ch]
    polys = seg_polys(x0, y0, dw, dh, t, gap, skew, shape)
    for b, p in zip(bits, polys):
        if b != '1': continue
        if dots:  # LED-Punkte statt durchgehender Segmente
            mask = np.zeros_like(layer); cv2.fillPoly(mask, [(p * S).astype(np.int32)], 1.0, cv2.LINE_AA)
            step = max(2, int(t * dh * S * 0.9))
            yy, xx = np.mgrid[0:layer.shape[0], 0:layer.shape[1]]
            dotm = (((xx // step) + (yy // step)) % 1 == 0) & ((xx % step) < step * 0.75) & ((yy % step) < step * 0.75)
            layer[:] = np.maximum(layer, mask * dotm)
        else:
            cv2.fillPoly(layer, [(p * S).astype(np.int32)], 1.0, cv2.LINE_AA)

def unlit_all(layer, x0, y0, dw, dh, t, gap, skew, shape, S, a):
    for p in seg_polys(x0, y0, dw, dh, t, gap, skew, shape):
        tmp = np.zeros_like(layer); cv2.fillPoly(tmp, [(p * S).astype(np.int32)], 1.0, cv2.LINE_AA); layer[:] = np.maximum(layer, tmp * a)

def area_resample(img, x0, x1, y0, y1, ow, oh):
    """Flaechenmittel wie in net.js (Bereich -> ow x oh), ausserhalb des Bildes zaehlt 0."""
    h, w = img.shape[:2]
    ii = cv2.integral(np.ascontiguousarray(img.astype(np.float64)))  # (h+1)x(w+1)
    def I(x, y):
        x = np.clip(x, 0, w); y = np.clip(y, 0, h)
        xf = np.floor(x).astype(int); yf = np.floor(y).astype(int); ax = x - xf; ay = y - yf
        xf2 = np.minimum(xf + 1, w); yf2 = np.minimum(yf + 1, h)
        return ii[yf, xf] * (1 - ax) * (1 - ay) + ii[yf, xf2] * ax * (1 - ay) + ii[yf2, xf] * (1 - ax) * ay + ii[yf2, xf2] * ax * ay
    sx, sy = (x1 - x0) / ow, (y1 - y0) / oh
    tx, ty = np.meshgrid(np.arange(ow), np.arange(oh))
    xa, xb = x0 + tx * sx, x0 + (tx + 1) * sx
    ya, yb = y0 + ty * sy, y0 + (ty + 1) * sy
    s = I(xb, yb) - I(xa, yb) - I(xb, ya) + I(xa, ya)
    return (s / (sx * sy)).astype(np.float32)

def features(rgb, x0, x1, y0, y1):
    """rgb float 0..1 HxWx3; Slot-Rechteck. Gleiche Rechnung wie net.js."""
    mx = rgb.max(2); mn = rgb.min(2)
    W = x1 - x0; H = y1 - y0
    X0, X1, Y0, Y1 = x0 - 0.12 * W, x1 + 0.12 * W, y0 - 0.08 * H, y1 + 0.08 * H
    feats = []
    for ch in (mx, mn):
        v = area_resample(ch, X0, X1, Y0, Y1, FW, FH).ravel()
        v = (v - v.mean()) / max(v.std(), 0.03)
        feats.append(v)
    return np.concatenate(feats).astype(np.float32)

def sample(label):
    """Ein Slot-Bild. label '0'..'9', 'x' (leer) oder 'm' (Platz verrutscht: halb auf einer Ziffer).
    Gibt Merkmalsvektor zurueck."""
    shift = 0
    if label == 'm':
        label = str(rng.integers(0, 10)); shift = rng.choice([-1, 1]) * rng.uniform(0.38, 0.7)
    dh = rng.uniform(26, 60)                # Ziffernhoehe im 64-px-Ausschnitt der App
    wr = rng.uniform(0.45, 0.72); dw = dh * wr
    t = rng.uniform(0.1, 0.3); gap = rng.uniform(0, 0.05) * dh; skew = rng.choice([0, 0, rng.uniform(0.03, 0.2)])
    shape = rng.integers(0, 2); dots = rng.random() < 0.15
    spacing = dw * rng.uniform(1.15, 1.5)
    Wimg, Himg = int(dw + spacing * 2 + 20), int(dh * 1.6 + 10)
    S = 4
    lit = np.zeros((Himg * S, Wimg * S), np.float32); unlit = np.zeros_like(lit)
    x0 = (Wimg - dw) / 2 + rng.uniform(-0.06, 0.06) * dw - skew * dh * 0.5; y0 = (Himg - dh) / 2 + rng.uniform(-0.05, 0.05) * dh
    if label != 'x': draw_digit(lit, label, x0, y0, dw, dh, t, gap, skew, shape, dots, S)
    a_unlit = rng.choice([0, 0, 0, rng.uniform(0.03, 0.15)])
    if a_unlit: unlit_all(unlit, x0, y0, dw, dh, t, gap, skew, shape, S, a_unlit)
    # Nachbarziffern links/rechts (oft sichtbar)
    for side in (-1, 1):
        if rng.random() < 0.55:
            nb = str(rng.integers(0, 10))
            draw_digit(lit, nb, x0 + side * spacing, y0, dw, dh, t, gap, skew, shape, dots, S)
            if a_unlit: unlit_all(unlit, x0 + side * spacing, y0, dw, dh, t, gap, skew, shape, S, a_unlit)
    if rng.random() < 0.5:  # abgerundete, "pillenfoermige" Segmente
        k = t * dh * S * rng.uniform(0.2, 0.45)
        lit = (cv2.GaussianBlur(lit, (0, 0), k) > 0.5).astype(np.float32)
    lit = cv2.resize(lit, (Wimg, Himg), interpolation=cv2.INTER_AREA); unlit = cv2.resize(unlit, (Wimg, Himg), interpolation=cv2.INTER_AREA)
    # Farben
    hue = rng.choice([0, 0, 0, 355, 10, 25, 45, 120, 210, 190, -1])
    if hue < 0: color = np.array([1, 1, 1], np.float32) * rng.uniform(0.75, 1); core = color
    else:
        color = hsv2rgb(hue % 360, rng.uniform(0.75, 1), rng.uniform(0.75, 1))
        core = color * (1 - (cw := rng.uniform(0, 0.75))) + np.array([1, 0.92, 0.95], np.float32) * cw
    bg = np.array(rng.uniform(0, 0.28, 3), np.float32) * rng.uniform(0.3, 1)
    img = np.ones((Himg, Wimg, 3), np.float32) * bg
    img += rng.normal(0, rng.uniform(0.005, 0.04), img.shape).astype(np.float32)
    # Beschriftung (weiss) unter/ueber den Ziffern, wie "HEIM"/"GÄSTE"
    if rng.random() < 0.4:
        ytxt = int(y0 + dh + rng.uniform(0.05, 0.25) * dh) if rng.random() < 0.8 else int(y0 - rng.uniform(0.3, 0.5) * dh)
        for k in range(int(rng.integers(3, 7))):
            xx = int(rng.uniform(0, Wimg)); cv2.rectangle(img, (xx, ytxt), (xx + int(rng.uniform(2, 8)), ytxt + int(rng.uniform(4, 12))), tuple(float(c) for c in np.ones(3) * rng.uniform(0.5, 0.9)), -1)
    glow_s = rng.uniform(0.5, 5); glow_a = rng.uniform(0, 1.2)
    if rng.random() < 0.3:  # starkes Ueberstrahlen (rote Tafeln in der Halle): Ziffernfeld wird ein Farbblock,
        glow_s = rng.uniform(1, 4); glow_a = rng.uniform(1.2, 3.5)  # die Striche sieht man nur noch als helleren Kern
        core = color * 0.35 + np.array([1, 0.9, 0.92], np.float32) * 0.65
    glow = cv2.GaussianBlur(lit, (0, 0), glow_s * dh / 30)
    img = img * (1 - np.clip(unlit, 0, 1)[..., None]) + unlit[..., None] * color * 0.6 + unlit[..., None] * bg * 0.4
    img += glow[..., None] * color * glow_a
    img = img * (1 - lit[..., None]) + lit[..., None] * core
    # Aufnahme: niedrige Aufloesung, Unschaerfe, Kompression
    low = rng.uniform(1.0, 5.5)
    if low > 1.05:
        sw, sh = max(4, int(Wimg / low)), max(4, int(Himg / low))
        img = cv2.resize(cv2.resize(img, (sw, sh), interpolation=cv2.INTER_AREA), (Wimg, Himg), interpolation=cv2.INTER_LINEAR)
    if rng.random() < 0.7: img = cv2.GaussianBlur(img, (0, 0), rng.uniform(0.3, 1.8))
    img = np.clip(img * rng.uniform(0.7, 1.25), 0, 1)
    if rng.random() < 0.5:
        ok, enc = cv2.imencode('.jpg', (img[..., ::-1] * 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, int(rng.uniform(30, 85))])
        img = cv2.imdecode(enc, cv2.IMREAD_COLOR)[..., ::-1].astype(np.float32) / 255
    # Slot-Rechteck (so wie die App es aus dem Video bestimmt, mit etwas Ungenauigkeit)
    jit = lambda s: rng.uniform(-s, s)
    sx0 = x0 + (shift + jit(0.15)) * dw; sx1 = x0 + dw + skew * dh + (shift + jit(0.15)) * dw; sy0 = y0 + jit(0.1) * dh; sy1 = y0 + dh + jit(0.1) * dh
    return features(img, sx0, sx1, sy0, sy1)

LABELS = list('0123456789') + ['x', 'm']

if __name__ == '__main__':
    import sys, time
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 2000
    seed = int(sys.argv[2]) if len(sys.argv) > 2 else 0
    out = sys.argv[3] if len(sys.argv) > 3 else 'data.npz'
    rng = np.random.default_rng(seed)
    t0 = time.time(); X = []; y = []
    for i in range(n):
        lab = LABELS[i % len(LABELS)]
        X.append(sample(lab)); y.append(i % len(LABELS))
    np.savez_compressed(out, X=np.array(X), y=np.array(y))
    print(n, 'samples', round(time.time() - t0, 1), 's')
