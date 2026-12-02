"""Exporte le modèle Keras vers lecteur.json + lecteur.bin (BatchNorm repliée dans les convolutions)."""
import os, sys, json
os.environ.setdefault("KERAS_BACKEND", "jax")
import numpy as np, keras
sys.argv += []
m = keras.models.load_model(sys.argv[1], compile=False, safe_mode=False)
out = sys.argv[2]; os.makedirs(out, exist_ok=True)
couches, blobs, off = [], [], 0
L = m.layers
i = 0
while i < len(L):
    l = L[i]
    if isinstance(l, keras.layers.Conv2D):
        k = np.array(l.kernel)                      # (kh, kw, cin, cout)
        b = np.array(l.bias) if l.use_bias else np.zeros(k.shape[3], np.float32)
        relu = False
        if i + 1 < len(L) and isinstance(L[i + 1], keras.layers.BatchNormalization):
            bn = L[i + 1]
            g, be, mu, var = [np.array(v) for v in (bn.gamma, bn.beta, bn.moving_mean, bn.moving_variance)]
            s = g / np.sqrt(var + bn.epsilon)
            k = k * s; b = (b - mu) * s + be
            i += 1
        if i + 1 < len(L) and isinstance(L[i + 1], keras.layers.ReLU):
            relu = True; i += 1
        kh, kw, cin, cout = k.shape
        wt = np.transpose(k, (3, 2, 0, 1)).astype(np.float32).ravel()
        couches.append({"type": "conv", "cin": int(cin), "cout": int(cout), "kh": int(kh), "kw": int(kw),
                        "pad": l.padding, "relu": relu, "offset": off})
        blobs += [wt, b.astype(np.float32)]; off += wt.size + b.size
    elif isinstance(l, keras.layers.MaxPooling2D):
        couches.append({"type": "pool", "ph": int(l.pool_size[0]), "pw": int(l.pool_size[1])})
    i += 1
np.concatenate(blobs).astype("<f4").tofile(os.path.join(out, "lecteur.bin"))
json.dump({"version": 1, "entree": [3, 48, 160], "couches": couches}, open(os.path.join(out, "lecteur.json"), "w"))
print(len(couches), "couches,", off, "poids,", round(off * 4 / 1e6, 2), "Mo")
