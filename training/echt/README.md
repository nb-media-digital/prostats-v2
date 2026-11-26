# Training mit echten Bildern (Peiting, Halle)

Quelle: Bildschirmaufnahme eines Spielvideos (1. Viertel, 175 s, Tafel gezoomt). Das Video selbst liegt nicht im Repo.

1. `extract.py` / `extract_wide.py`: Ausschnitte (Heim, Gast, Uhr, Viertel) mit 6 Bildern/s aus der Aufnahme.
2. `labels.py` → `labels.json`: wahre Werte je Bild. Punkte und Uhr an jeder vollen Sekunde von Hand abgelesen,
   dazwischen über den Sekundentakt der Uhr ergänzt (geprüft an Stichproben).
3. `realgen.py SEED out.npz`: daraus Trainingsbeispiele wie in der App (Box zufällig gezogen, auf 64 px Höhe skaliert,
   niedrige Auflösung, Farbe/Helligkeit/JPEG variiert, Ziffernplätze ungenau).
4. `../train.py realm*.npz real3.npz synm*.npz bloom*.npz data*.npz ../../src/core/model.js` (zusammen mit künstlichen Ziffern aus `../gen.py`).
5. `evalclip.mjs [--refine]`: misst die ganze App-Kette am Clip (Plätze finden, lesen, Verlauf).

Stand 26.11. (Netz mit 12 Klassen: 0–9, leer, "Platz verrutscht"), gemessen mit vier Box-Varianten
(normal, eng, weit, automatisch aus "Ganze Tafel markieren"):
Heim 100 %, Gast 98,3–100 % je Bild (nach Verlauf 99–100 %), Uhr 98,8–98,9 % sekundengenau, Viertel 100 %.
Im Browser (Chrome) mit dem Clip: 20 von 20 Kacheln richtig, Scan 175 s Video in 12 s, alle Körbe gefunden.
