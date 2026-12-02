/* Lecteur de compteur entraîné (petit réseau de neurones convolutif + décodage CTC).
   Entraîné sur des milliers de compteurs étiquetés : tambours, LCD 7/14 segments,
   matrices à points, écrans TFT. Fonctionne entièrement dans le téléphone, en JavaScript pur.
   Entrée : la bande de l'image autour de la ligne de visée (160 x 48, couleur).
   Sortie : les chiffres lus et un indice de confiance (0 à 1). */
(function () {
  const W = 160, H = 48;
  let modele = null;   // Promise<{couches, poids}>

  function charger() {
    if (modele) return modele;
    const base = new URL('vendor/lecteur/', document.baseURI).href;
    modele = Promise.all([
      fetch(base + 'lecteur.json').then(r => r.json()),
      fetch(base + 'lecteur.bin').then(r => r.arrayBuffer())
    ]).then(([desc, buf]) => ({ couches: desc.couches, poids: new Float32Array(buf) }));
    modele.catch(() => { modele = null; });
    return modele;
  }

  // Convolution (C, H, W) → (Cout, H', W'), poids rangés [cout][cin][kh][kw], puis biais
  function conv(x, c, h, w, L, P) {
    const { cin, cout, kh, kw, pad } = L;
    const ph = pad === 'same' ? (kh - 1) >> 1 : 0, pw = pad === 'same' ? (kw - 1) >> 1 : 0;
    const oh = pad === 'same' ? h : h - kh + 1, ow = pad === 'same' ? w : w - kw + 1;
    const out = new Float32Array(cout * oh * ow);
    const wo = L.offset, bo = L.offset + cout * cin * kh * kw;
    for (let co = 0; co < cout; co++) {
      const o = out.subarray(co * oh * ow, (co + 1) * oh * ow);
      o.fill(P[bo + co]);
      for (let ci = 0; ci < cin; ci++) {
        const xi = x.subarray(ci * h * w, (ci + 1) * h * w);
        for (let ky = 0; ky < kh; ky++) for (let kx = 0; kx < kw; kx++) {
          const k = P[wo + ((co * cin + ci) * kh + ky) * kw + kx];
          if (k === 0) continue;
          const dy = ky - ph, dx = kx - pw;
          const y0 = Math.max(0, -dy), y1 = Math.min(oh, h - dy);
          const x0 = Math.max(0, -dx), x1 = Math.min(ow, w - dx);
          for (let y = y0; y < y1; y++) {
            const ro = y * ow, ri = (y + dy) * w + dx;
            for (let xx = x0; xx < x1; xx++) o[ro + xx] += k * xi[ri + xx];
          }
        }
      }
      if (L.relu) for (let i = 0; i < o.length; i++) if (o[i] < 0) o[i] = 0;
    }
    return { x: out, c: cout, h: oh, w: ow };
  }

  function pool(x, c, h, w, L) {
    const oh = Math.floor(h / L.ph), ow = Math.floor(w / L.pw);
    const out = new Float32Array(c * oh * ow);
    for (let ch = 0; ch < c; ch++) for (let y = 0; y < oh; y++) for (let xx = 0; xx < ow; xx++) {
      let m = -Infinity;
      for (let a = 0; a < L.ph; a++) for (let b = 0; b < L.pw; b++) {
        const v = x[ch * h * w + (y * L.ph + a) * w + xx * L.pw + b];
        if (v > m) m = v;
      }
      out[ch * oh * ow + y * ow + xx] = m;
    }
    return { x: out, c, h: oh, w: ow };
  }

  // canvas (n'importe quelle taille) → tenseur (3, 48, 160) entre 0 et 1
  function entree(canvas) {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, 0, 0, W, H);
    const d = ctx.getImageData(0, 0, W, H).data;
    const x = new Float32Array(3 * H * W);
    for (let i = 0, p = 0; p < H * W; p++, i += 4) {
      x[p] = d[i] / 255; x[H * W + p] = d[i + 1] / 255; x[2 * H * W + p] = d[i + 2] / 255;
    }
    return x;
  }

  async function lire(canvas) {
    const m = await charger();
    let t = { x: entree(canvas), c: 3, h: H, w: W };
    for (const L of m.couches) t = L.type === 'conv' ? conv(t.x, t.c, t.h, t.w, L, m.poids) : pool(t.x, t.c, t.h, t.w, L);
    // t : (11, 1, T) → décodage CTC glouton
    const T = t.w, K = t.c;
    let txt = '', prev = 0, conf = 1, n = 0;
    for (let s = 0; s < T; s++) {
      let best = 0, max = -Infinity, sum = 0;
      for (let k = 0; k < K; k++) { const v = t.x[k * T + s]; if (v > max) { max = v; best = k; } }
      for (let k = 0; k < K; k++) sum += Math.exp(t.x[k * T + s] - max);
      const p = 1 / sum;
      if (best !== 0 && best !== prev) { txt += String(best - 1); conf *= p; n++; }
      prev = best;
    }
    return { txt, conf: n ? Math.pow(conf, 1 / n) : 0 };
  }

  window.Lecteur = { charger, lire };
})();
