"""Entraîne un petit lecteur de compteur (CNN + CTC) sur les vignettes étiquetées.
Entrée : la bande de l'image autour de la ligne de visée, comme dans l'appli (3 x 48 x 160).
Sortie : les chiffres affichés (zéros de tête compris, sans séparateurs ni dixièmes)."""
import os, sys, csv, re, json, random, math
os.environ.setdefault("KERAS_BACKEND", "jax")
import numpy as np, cv2, keras
from keras import layers, ops

D = sys.argv[1]                 # dossier serie2
OUT = sys.argv[2]               # dossier de sortie
EPOCHS = int(sys.argv[3]) if len(sys.argv) > 3 else 30
H, W = 48, 160
ASPECT = 0.9 * (31 / 20) / 0.42   # bande de l'appli : 90 % de la largeur du viseur, 42 % de sa hauteur
os.makedirs(OUT, exist_ok=True)

def cible(aff):
    s = aff.strip()
    m = re.match(r"^(.*?)[.,](\d)$", s)      # dixièmes (tambours) : on les retire
    if m: s = m.group(1)
    return re.sub(r"\D", "", s)

rows = list(csv.DictReader(open(os.path.join(D, "labels.csv")), delimiter=";"))
data = []
for r in rows:
    img = cv2.imread(os.path.join(D, "vignettes", r["vignette"]))
    q = np.array([[float(r[f"x{i}"]), float(r[f"y{i}"])] for i in range(1, 5)], np.float32)
    data.append((img, q, cible(r["affichage"]), r["vignette"]))
val = [d for d in data if d[3].startswith("sheet24")]
train = [d for d in data if not d[3].startswith("sheet24")]
print(len(train), "entraînement,", len(val), "validation")

def bande(img, q, rng, aug=True):
    """Découpe une bande rectangulaire centrée près des chiffres, comme le ferait l'appli."""
    c = q.mean(0)
    dw = max(np.linalg.norm(q[1] - q[0]), np.linalg.norm(q[2] - q[3]))
    dh = max(np.linalg.norm(q[3] - q[0]), np.linalg.norm(q[2] - q[1]))
    ang = math.degrees(math.atan2(q[1][1] - q[0][1], q[1][0] - q[0][0]))
    f = rng.uniform(0.38, 0.92) if aug else 0.7          # part de la largeur occupée par les chiffres
    bw = dw / f
    bw = max(bw, dh / 0.8 * ASPECT)                       # les chiffres tiennent en hauteur
    bh = bw / ASPECT
    if aug:
        c = c + np.array([rng.uniform(-0.1, 0.1) * bw, rng.uniform(-0.15, 0.15) * bh])
        ang = ang * rng.uniform(0.0, 1.0) + rng.uniform(-4, 4)   # l'utilisateur redresse plus ou moins
    else:
        ang = ang * 0.5
    M = cv2.getRotationMatrix2D((float(c[0]), float(c[1])), ang, W / bw)
    M[0, 2] += W / 2 - c[0]; M[1, 2] += H / 2 - c[1]
    bord = cv2.BORDER_REPLICATE if (aug and rng.random() < 0.5) else cv2.BORDER_CONSTANT
    out = cv2.warpAffine(img, M, (W, H), flags=cv2.INTER_AREA if W / bw < 1 else cv2.INTER_LINEAR, borderMode=bord)
    if aug:
        out = out.astype(np.float32)
        out = out * rng.uniform(0.6, 1.4) + rng.uniform(-40, 40)
        if rng.random() < 0.3: out = cv2.GaussianBlur(out, (0, 0), rng.uniform(0.3, 1.2))
        if rng.random() < 0.4: out = out + rng.normal(0, rng.uniform(2, 12), out.shape)
        if rng.random() < 0.15: out = np.repeat(out.mean(2, keepdims=True), 3, 2)
        out = np.clip(out, 0, 255).astype(np.uint8)
        if rng.random() < 0.3:
            ok, enc = cv2.imencode(".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, int(rng.uniform(30, 85))])
            out = cv2.imdecode(enc, 1)
    return out

def lot(items, n, rng, aug=True):
    x = np.zeros((n, H, W, 3), np.float32); y = -np.ones((n, 10), np.int32)
    for i in range(n):
        img, q, t, _ = items[rng.integers(len(items))] if aug else items[i]
        b = bande(img, q, rng, aug)
        x[i] = b[:, :, ::-1] / 255.0                     # BGR → RGB
        y[i, :len(t)] = [int(ch) + 1 for ch in t]        # 0 = blanc CTC, chiffres 1..10
    return x, y

def modele():
    i = keras.Input((H, W, 3))
    x = i
    def bloc(x, n, k=(3, 3), pad="same"):
        x = layers.Conv2D(n, k, padding=pad, use_bias=False)(x)
        x = layers.BatchNormalization()(x)
        return layers.ReLU()(x)
    x = bloc(x, 32); x = layers.MaxPooling2D((2, 2))(x)
    x = bloc(x, 64); x = layers.MaxPooling2D((2, 2))(x)
    x = bloc(x, 96); x = bloc(x, 96); x = layers.MaxPooling2D((2, 1))(x)
    x = bloc(x, 128); x = bloc(x, 128); x = layers.MaxPooling2D((2, 1))(x)
    x = bloc(x, 160, (3, 1), "valid")                    # → 1 x 40
    x = bloc(x, 160, (1, 5))
    x = layers.Dropout(0.2)(x)
    x = layers.Conv2D(11, (1, 1))(x)
    x = layers.Reshape((W // 4, 11))(x)
    return keras.Model(i, x)

def perte(y, out):
    y = ops.cast(y, "int32")
    lt = ops.sum(ops.cast(y >= 0, "int32"), axis=1)
    lo = ops.full((ops.shape(out)[0],), W // 4, dtype="int32")
    return ops.mean(ops.ctc_loss(ops.where(y >= 0, y, 0), out, lt, lo, mask_index=0))

def decoder(logits):
    res = []
    for seq in logits.argmax(-1):
        s, prev = "", 0
        for k in seq:
            if k != prev and k != 0: s += str(k - 1)
            prev = k
        res.append(s)
    return res

class Gen(keras.utils.PyDataset):
    def __init__(self, items, steps, bs, seed):
        super().__init__(); self.items, self.steps, self.bs = items, steps, bs
        self.rng = np.random.default_rng(seed)
    def __len__(self): return self.steps
    def __getitem__(self, k): return lot(self.items, self.bs, self.rng)

if __name__ == "__main__":
    m = modele(); m.summary(print_fn=lambda s: None)
    print("paramètres :", m.count_params())
    sched = keras.optimizers.schedules.CosineDecay(2e-3, EPOCHS * 120, alpha=0.02)
    m.compile(optimizer=keras.optimizers.Adam(sched), loss=perte)
    rng = np.random.default_rng(0)
    xv, yv = lot(val, len(val), rng, aug=False)
    tv = [d[2] for d in val]
    best = 0
    for ep in range(EPOCHS):
        h = m.fit(Gen(train, 120, 32, ep), epochs=1, verbose=0)
        pred = decoder(np.array(m.predict(xv, verbose=0)))
        acc = np.mean([p.lstrip("0") == t.lstrip("0") for p, t in zip(pred, tv)])
        print(f"époque {ep+1:2d}  perte {h.history['loss'][-1]:.3f}  validation {acc*100:.1f} %", flush=True)
        if acc >= best:
            best = acc; m.save(os.path.join(OUT, "lecteur.keras"))
    print("meilleur :", best)
