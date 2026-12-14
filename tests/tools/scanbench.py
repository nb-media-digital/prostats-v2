# Scan im Browser messen: schneller Weg (fast) oder alter Weg (old) an einem künstlichen Tafel-Video (tafelvideo.py).
# Vorher die App ohne Konto starten: Kopie mit leerer src/config.js, darin `python3 -m http.server 8765`.
# Aufruf: python3 tests/tools/scanbench.py fast|old <video.mp4> <ergebnis.json> [schritt 1|0.5]
# Umgebung: PS2_URL (Standard http://localhost:8765), CHROME (Pfad zu Chrome, sonst Playwright-Chromium).
import json, os, sys, time
from playwright.sync_api import sync_playwright
mode, video, outp = sys.argv[1], sys.argv[2], sys.argv[3]
step = sys.argv[4] if len(sys.argv) > 4 else '1'
URL = os.environ.get('PS2_URL', 'http://localhost:8765')
W, H = 1280, 720
N = lambda x, y, w, h: {'x': x / W, 'y': y / H, 'w': w / W, 'h': h / H}
FIELDS = {'home': N(395, 64, 95, 82), 'away': N(785, 64, 95, 82), 'clock': N(540, 56, 192, 72), 'period': N(618, 128, 32, 40)}
# Seit 2026-12-14 startet der Scan erst, wenn Heim, Gast und Uhr bestätigt sind: Bestätigung wie in src/core/tafel.js (fieldSig).
# Vor dem Scan läuft die 60-Sekunden-Probe (einige Sekunden, zählt in die Wand-Zeit).
sig = lambda f: ','.join(str(int(f[k] * 1000 + 0.5)) for k in ('x', 'y', 'w', 'h'))
OK = {k: {'sig': sig(FIELDS[k]), 't': 5, 'wert': ''} for k in ('home', 'away', 'clock')}
game = {'id': 'sb1', 'heim': 'Heim Test', 'gast': 'Gast Test', 'datum': '2026-12-08', 'progress': {'mode': 'auto'},
        'calibration': {'fields': FIELDS, 'refT': 5, 'bestaetigt': OK}}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    pg = b.new_page(viewport={'width': 1440, 'height': 900})
    errs = []
    pg.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
    pg.on('console', lambda m: errs.append(f'{m.type}: {m.text}') if m.type in ('error', 'warning') else None)
    pg.goto(f'{URL}/index.html')
    pg.evaluate("""(g) => { localStorage.clear(); localStorage.setItem('ps2:games', JSON.stringify([g])); localStorage.setItem('ps2:profile', JSON.stringify([{id:'p',name:'Profil',done:true,rolle:'team'}]));
        localStorage.setItem('ps2:paddle','0'); localStorage.setItem('ps2:tracks','2'); }""", game)
    pg.evaluate(f"localStorage.setItem('ps2:fast', '{'1' if mode == 'fast' else '0'}')")
    pg.goto(f'{URL}/index.html#/spiel/sb1'); pg.wait_for_timeout(1200)
    pg.set_input_files('input[type=file][accept^="video"]', video); pg.wait_for_timeout(2500)
    pg.get_by_role('tab', name='Scan').click(); pg.wait_for_timeout(1500)
    print('WEG:', pg.evaluate("document.querySelector('.scan-way')?.textContent"))
    if step == '0.5': pg.select_option('select[aria-label="Ablesungen pro Sekunde"]', '0.5')
    t0 = time.time()
    pg.get_by_role('button', name='Scan starten').click()
    last = ''
    while True:
        pg.wait_for_timeout(2000)
        s = pg.evaluate("(() => { const g = JSON.parse(localStorage.getItem('ps2:games'))[0]; return g.scan ? { fin: g.scan.finished, stats: g.scan.stats || null } : null })()")
        st = pg.evaluate("[...document.querySelectorAll('.panel .muted.small')].map(e=>e.textContent).join(' | ')")[:160]
        if st != last: print(f'{time.time()-t0:6.0f}s', st); last = st
        if s and s['fin'] and s['stats']: break
        if time.time() - t0 > 3000: print('ZEITLIMIT'); break
    wall = time.time() - t0
    data = pg.evaluate("JSON.parse(localStorage.getItem('ps2:games'))[0].scan")
    json.dump({'wall_s': wall, 'scan': data}, open(outp, 'w'))
    print('WAND-ZEIT', round(wall, 1), 's; Ablesungen', len(data['samples']), '; Phasen', data['stats'].get('phasen_ms'))
    print('ERRORS', [e for e in errs if 'favicon' not in e][:8])
    pg.screenshot(path=outp.replace('.json', '.png'))
    b.close()
