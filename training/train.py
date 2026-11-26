"""Trainiert das kleine Netz (896 -> 192 -> 96 -> 11) und schreibt src/core/model.js (Float16, Base64)."""
import numpy as np, sys, json, base64, time
from sklearn.neural_network import MLPClassifier

files = sys.argv[1:-1] if len(sys.argv) > 2 else ['data.npz']
out = sys.argv[-1] if len(sys.argv) > 2 else '../src/core/model.js'
X = np.concatenate([np.load(f)['X'] for f in files]); y = np.concatenate([np.load(f)['y'] for f in files])
print('Daten', X.shape)
t0 = time.time()
clf = MLPClassifier(hidden_layer_sizes=(192, 96), activation='relu', alpha=2e-4, batch_size=256,
                    learning_rate_init=1e-3, max_iter=40, early_stopping=True, validation_fraction=0.06,
                    n_iter_no_change=5, verbose=True, random_state=1)
clf.fit(X, y)
print('Genauigkeit (Validierung)', round(clf.best_validation_score_, 4), 'Zeit', round(time.time() - t0), 's')
layers = []
for W, b in zip(clf.coefs_, clf.intercepts_):
    Wt = np.ascontiguousarray(W.T.astype(np.float16))  # [out][in]
    layers.append({'in': int(W.shape[0]), 'out': int(W.shape[1]),
                   'W': base64.b64encode(Wt.tobytes()).decode(), 'b': base64.b64encode(b.astype(np.float16).tobytes()).decode()})
with open(out, 'w') as f:
    f.write('// Automatisch erzeugt von training/train.py – nicht von Hand bearbeiten.\n')
    f.write(f'// Netz fuer LED-Ziffern: 896 -> 192 -> 96 -> 11, Validierungsgenauigkeit {clf.best_validation_score_:.4f}\n')
    f.write('export const MODEL = ' + json.dumps({'layers': layers}) + ';\n')
print('geschrieben', out)
