"""Erzeugt einen kuenstlichen TeamSL-aehnlichen Spielbericht als PDF zum Testen.
Nur fuer Tests: braucht reportlab. Aufruf: python3 make_report_fixture.py out.pdf"""
import random, sys, json
from reportlab.pdfgen import canvas

W, H = 595, 842
ASC = 0.718
random.seed(7)


def txt(c, x, top, s, size=8):
    c.setFont("Helvetica", size)
    c.drawString(x, H - top - size * ASC, s)


def ctr(c, cx, top, s, size=8):
    c.setFont("Helvetica", size)
    c.drawCentredString(cx, H - top - size * ASC, s)


def make(path):
    c = canvas.Canvas(path, pagesize=(W, H))
    txt(c, 60, 45, "TSV Peiting", 9)
    txt(c, 360, 45, "TSV Gastverein", 9)
    txt(c, 60, 60, "Spielklasse"); txt(c, 110, 60, "U16")
    txt(c, 60, 72, "Datum"); txt(c, 85, 72, "22.11.2026")
    txt(c, 160, 72, "Zeit"); txt(c, 180, 72, "14:00")
    txt(c, 230, 72, "Ort"); txt(c, 248, 72, "Peiting")
    txt(c, 420, 72, "Spiel-Nr."); txt(c, 458, 72, "4711")

    kader = {"A": [(4, "Lindner, Sam"), (5, "Wagner, Tim"), (7, "Brandt, Leo"), (9, "Maier, Finn"),
                   (10, "Huber, Jan"), (11, "Hofer, Kai"), (14, "Stoeckl, Max"), (23, "Berger, Nick")],
             "B": [(3, "Alpha, Ben"), (6, "Beta, Tom"), (8, "Gamma, Lars"), (12, "Delta, Jonas"),
                   (15, "Epsilon, Paul"), (21, "Zeta, Elias")]}
    for tk, top0 in (("A", 100), ("B", 330)):
        txt(c, 60, top0, "MMB"); txt(c, 85, top0, "Name"); txt(c, 200, top0, "Nr."); txt(c, 236, top0, "Fouls")
        for i, cx in enumerate((215, 225, 235, 245, 255)):
            ctr(c, cx, top0 + 12, str(i + 1))
        for j, (nr, name) in enumerate(kader[tk]):
            top = top0 + 24 + j * 12
            txt(c, 60, top, f"({40 + j:03d})")
            x = 85
            for part in name.split(" "):
                txt(c, x, top, part); x += 6 * len(part) + 4
            txt(c, 200, top, str(nr))
            for k in range(random.randint(0, 3)):
                ctr(c, 215 + 10 * k, top, str(random.randint(1, 9)))

    # Laufendes Ergebnis: 4 Viertel, Spalten A-Nr | A-Stand | Minute | B-Nr | B-Stand
    links, spalte = 320.0, 12.0
    def col(b, k):
        return links + (b * 5 + k + 0.5) * spalte
    for b in range(4):
        ctr(c, col(b, 0.5), 100, "A"); ctr(c, col(b, 2), 100, "M"); ctr(c, col(b, 3.5), 100, "B")
    stand = {"A": 0, "B": 0}
    truth = {"A": [], "B": []}
    viertel = {"A": [], "B": []}
    for b in range(4):
        row, q0 = 0, dict(stand)
        minute = b * 10
        while minute < (b + 1) * 10 - 0.5:
            minute += random.uniform(0.3, 1.2)
            if minute >= (b + 1) * 10: break
            tk = random.choice("AB")
            nrs = [n for n, _ in kader[tk]]
            nr = random.choice(nrs)
            kind = random.choices(["2", "3", "ft"], [6, 2, 2])[0]
            m = str(int(minute) + 1)
            kcols = (0, 1) if tk == "A" else (3, 4)
            if kind == "ft":
                for k in range(2):
                    made = random.random() < 0.7
                    top = 115 + row * 9
                    if k == 0: ctr(c, col(b, kcols[0]), top, str(nr))
                    if made:
                        stand[tk] += 1
                        ctr(c, col(b, kcols[1]), top, str(stand[tk]))
                        truth[tk].append({"nr": str(nr), "pts": 1, "stand": stand[tk], "viertel": b + 1})
                    else:
                        ctr(c, col(b, kcols[1]), top, "-")
                        truth[tk].append({"nr": str(nr), "pts": 0, "stand": stand[tk], "viertel": b + 1})
                    if k == 0: ctr(c, col(b, 2), top, m)
                    row += 1
            else:
                top = 115 + row * 9
                stand[tk] += int(kind)
                ctr(c, col(b, kcols[0]), top, str(nr))
                ctr(c, col(b, kcols[1]), top, str(stand[tk]))
                ctr(c, col(b, 2), top, m)
                truth[tk].append({"nr": str(nr), "pts": int(kind), "stand": stand[tk], "viertel": b + 1})
                row += 1
        for tk in "AB":
            viertel[tk].append(stand[tk] - q0[tk])

    # Grosse Kaesten unten
    for top, vals in ((700, viertel["A"]), (725, viertel["B"])):
        for i, v in enumerate(vals):
            txt(c, 330 + 60 * i, top, str(v), 17)
    txt(c, 330, 760, str(stand["A"]), 17)
    txt(c, 330, 785, str(stand["B"]), 17)
    c.showPage(); c.save()
    return {"stand": stand, "viertel": viertel, "events": truth}


if __name__ == "__main__":
    t = make(sys.argv[1])
    json.dump(t, open(sys.argv[1] + ".truth.json", "w"), indent=1)
    print("Endstand", t["stand"])
