# Tafel-Testpaket (ZIP aus dem Reiter Scan) entpacken: JPEG-Blätter in einzelne Ausschnitte (RGBA) zerlegen,
# damit tests/tools/echtmessung.mjs sie ohne Bildbibliothek lesen kann.
# Aufruf: python3 tests/tools/paket_roh.py <paket.zip> <ziel-ordner>
# Ergebnis: <ziel>/paket.json, <ziel>/<feld>.bin, <ziel>/flimmern_<NN>_<feld>.bin
# .bin = int32 n, dann je Ausschnitt int32 breite, int32 höhe, breite*höhe*4 Byte RGBA (breite 0 = Bild fehlt).
import io, json, os, struct, sys, zipfile
from PIL import Image


def kacheln(blatt_bytes, breiten, hoehe):
    im = Image.open(io.BytesIO(blatt_bytes)).convert('RGBA')
    out = []
    for i, w in enumerate(breiten):
        if not w:
            out.append(None)
            continue
        out.append(im.crop((0, i * hoehe, w, (i + 1) * hoehe)).tobytes())
    return out


def schreiben(pfad, liste, breiten, hoehe):
    with open(pfad, 'wb') as fh:
        fh.write(struct.pack('<i', len(liste)))
        for data, w in zip(liste, breiten):
            if data is None:
                fh.write(struct.pack('<ii', 0, 0))
            else:
                fh.write(struct.pack('<ii', w, hoehe))
                fh.write(data)


def main(zpfad, ziel):
    os.makedirs(ziel, exist_ok=True)
    z = zipfile.ZipFile(zpfad)
    m = json.loads(z.read('paket.json'))
    if m.get('format') != 'prostats-v2/tafel-testpaket':
        sys.exit('Kein Tafel-Testpaket')
    H, K = m['kachel_hoehe'], m['kacheln_pro_blatt']
    with open(os.path.join(ziel, 'paket.json'), 'w') as fh:
        json.dump(m, fh)
    for feld, info in m['felder'].items():
        alle, br = [], info['breiten']
        for b, name in enumerate(info['blaetter']):
            teil = br[b * K:(b + 1) * K]
            alle += kacheln(z.read(name), teil, H) if name in z.namelist() else [None] * len(teil)
        schreiben(os.path.join(ziel, f'{feld}.bin'), alle, br, H)
        print(feld, sum(1 for x in alle if x is not None), 'Ausschnitte')
    for k, fl in enumerate(m.get('flimmern') or []):
        for feld, name in fl['blaetter'].items():
            br = fl['breiten'][feld]
            schreiben(os.path.join(ziel, f'flimmern_{k:02d}_{feld}.bin'), kacheln(z.read(name), br, H), br, H)
    print('Flimmer-Stellen', len(m.get('flimmern') or []))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
