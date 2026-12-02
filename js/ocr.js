/* Caméra + lecture du kilométrage (OCR Tesseract, dans le téléphone, sans serveur).
   Deux modèles : « eng » (compteurs à aiguilles et chiffres imprimés)
   et « ssd » (afficheurs digitaux à segments). Plusieurs passes, on garde le nombre le plus plausible. */
(function () {
  let flux = null;
  let piste = null;
  let workers = null;          // Promise<{eng, ssd}>
  let derniereImage = null;    // aperçu de la zone lue, pour l'écran de vérification
  let journal = [];            // détail de la dernière lecture (diagnostic)

  async function demarrer(video) {
    arreter();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('camera-indisponible');
    flux = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
    });
    video.srcObject = flux;
    piste = flux.getVideoTracks()[0];
    // mise au point continue si le téléphone le permet
    try {
      const c = piste.getCapabilities && piste.getCapabilities();
      if (c && c.focusMode && c.focusMode.includes('continuous')) await piste.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
      // léger zoom (×2) : les chiffres du compteur sont plus grands, donc mieux lus
      if (c && c.zoom && c.zoom.max >= 1.5) await piste.applyConstraints({ advanced: [{ zoom: Math.min(2, c.zoom.max) }] });
    } catch (e) {}
    await video.play().catch(() => {});
    return { lampe: aLampe() };
  }

  function arreter() {
    if (flux) flux.getTracks().forEach(t => t.stop());
    flux = null; piste = null;
  }

  function aLampe() {
    try { const c = piste && piste.getCapabilities && piste.getCapabilities(); return !!(c && c.torch); } catch (e) { return false; }
  }
  async function lampe(allumer) {
    if (!piste) return false;
    try { await piste.applyConstraints({ advanced: [{ torch: !!allumer }] }); return true; } catch (e) { return false; }
  }

  /* ---------- Moteurs ---------- */
  function preparer() {
    if (window.Lecteur) Lecteur.charger().catch(() => {});
    if (workers) return workers;
    if (!window.Tesseract) return Promise.reject(new Error('ocr-indisponible'));
    const base = new URL('vendor/tesseract/', document.baseURI).href;
    const opts = { workerPath: base + 'worker.min.js', corePath: base + 'core/', langPath: base + 'lang/', gzip: true, cacheMethod: 'write' };
    const creer = async lang => {
      const w = await Tesseract.createWorker(lang, 1, opts);
      await w.setParameters({ tessedit_char_whitelist: '0123456789', classify_bln_numeric_mode: '1' });
      return w;
    };
    workers = Promise.all([creer('eng'), creer('ssd').catch(() => null)]).then(([eng, ssd]) => ({ eng, ssd }));
    workers.catch(() => { workers = null; });
    return workers;
  }

  /* ---------- Préparation de l'image ---------- */
  // Zone visible du viseur (object-fit: cover), puis bande autour de la ligne de visée
  function decouper(source, largeurSrc, hauteurSrc, cadre, hauteurBande) {
    let sw = largeurSrc, sh = hauteurSrc, sx = 0, sy = 0;
    if (cadre) {
      if (largeurSrc / hauteurSrc > cadre) { sw = hauteurSrc * cadre; sx = (largeurSrc - sw) / 2; }
      else { sh = largeurSrc / cadre; sy = (hauteurSrc - sh) / 2; }
    }
    const bw = sw * 0.9, bh = sh * hauteurBande;
    const bx = sx + (sw - bw) / 2, by = sy + sh / 2 - bh / 2;
    // hauteur de travail : au moins 220 px, sans réduire une image déjà petite (chiffres lointains)
    const H = Math.round(Math.min(480, Math.max(220, bh)));
    const echelle = H / bh;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bw * echelle));
    c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, bx, by, bw, bh, 0, 0, c.width, c.height);
    return c;
  }

  function gris(canvas) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data, g = new Uint8ClampedArray(d.length / 4);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) g[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return { g, w: canvas.width, h: canvas.height };
  }

  // Seuil d'Otsu : sépare automatiquement chiffres et fond
  function otsu(g) {
    const hist = new Array(256).fill(0);
    for (const v of g) hist[v | 0]++;
    let somme = 0; for (let i = 0; i < 256; i++) somme += i * hist[i];
    let sB = 0, wB = 0, max = 0, seuil = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t]; if (!wB) continue;
      const wF = g.length - wB; if (!wF) break;
      sB += t * hist[t];
      const mB = sB / wB, mF = (somme - sB) / wF, v = wB * wF * (mB - mF) ** 2;
      if (v > max) { max = v; seuil = t; }
    }
    return seuil;
  }

  // Image noir sur blanc, avec une marge blanche (Tesseract lit mieux ainsi)
  function variante(src, { inverser, binaire, epaissir }) {
    const { g, w, h } = src;
    const seuil = otsu(g);
    const m = 24;
    const c = document.createElement('canvas');
    c.width = w + 2 * m; c.height = h + 2 * m;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    const img = ctx.createImageData(w, h);
    let v = new Uint8ClampedArray(w * h);
    for (let i = 0; i < g.length; i++) {
      let x = g[i];
      if (binaire) x = x > seuil ? 255 : 0;
      else x = Math.max(0, Math.min(255, (x - seuil) * 2.2 + 128));
      v[i] = inverser ? 255 - x : x;
    }
    // épaissir les traits fins (segments d'afficheur) : minimum sur 3×3
    if (epaissir) {
      const e = new Uint8ClampedArray(v.length);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let mn = 255;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
          const yy = y + dy, xx = x + dx;
          if (yy >= 0 && yy < h && xx >= 0 && xx < w) mn = Math.min(mn, v[yy * w + xx]);
        }
        e[y * w + x] = mn;
      }
      v = e;
    }
    for (let i = 0, j = 0; i < v.length; i++, j += 4) { img.data[j] = img.data[j + 1] = img.data[j + 2] = v[i]; img.data[j + 3] = 255; }
    ctx.putImageData(img, m, m);
    return c;
  }

  // Les chiffres sont-ils clairs sur fond sombre ? (afficheurs rétroéclairés)
  function chiffresClairs(src) {
    const { g } = src, seuil = otsu(g);
    let clairs = 0; for (const v of g) if (v > seuil) clairs++;
    return clairs < g.length / 2;   // les chiffres occupent la plus petite part
  }

  /* ---------- Choix du nombre ---------- */
  function candidats(data, moteur, passe) {
    const out = [];
    const mots = (data && data.words) || [];
    if (mots.length) {
      // regrouper les mots voisins d'une même ligne (« 48 161 »)
      const lignes = (data.lines || []).length ? data.lines : [{ words: mots }];
      for (const l of lignes) {
        const txt = (l.words || []).map(w => w.text).join(' ');
        const conf = (l.words || []).reduce((a, w) => a + (w.confidence || 0), 0) / Math.max(1, (l.words || []).length);
        for (const m of txt.matchAll(/\d[\d ]{2,9}\d/g)) {
          const s = m[0].replace(/ /g, '');
          if (s.length >= 3 && s.length <= 9) out.push({ n: Number(s), s, conf, moteur, passe });
        }
        for (const w of l.words || []) {
          const s = (w.text || '').replace(/\D/g, '');
          if (s.length >= 3 && s.length <= 9) out.push({ n: Number(s), s, conf: w.confidence || 0, moteur, passe });
        }
      }
    }
    for (const m of ((data && data.text) || '').matchAll(/\d{3,9}/g)) out.push({ n: Number(m[0]), s: m[0], conf: (data.confidence || 0) * 0.8, moteur, passe });
    // « km » ou un symbole collé au nombre est souvent lu comme un chiffre de trop :
    // on propose aussi les morceaux de 5 et 6 chiffres, un peu moins bien notés
    const extra = [];
    for (const c of out) {
      if (c.s.length <= 6) continue;
      for (const L of [6, 5, 4, 3]) for (let k = 0; k + L <= c.s.length; k++) {
        const sub = c.s.slice(k, k + L);
        extra.push({ n: Number(sub), s: sub, conf: c.conf - (k === 0 ? 6 : 12) - (6 - L) * 6, moteur, passe });
      }
    }
    return out.filter(c => c.s.length <= 7).concat(extra);
  }

  function note(c, minimum) {
    let score = c.conf;
    const sig = String(c.n).length;          // chiffres significatifs (sans les zéros de tête)
    if (c.s.length >= 5 && c.s.length <= 6) score += 25;
    else if (c.s.length === 4) score += 8;
    else if (c.s.length === 7) score -= 15;
    else score -= 5;
    if (minimum) {
      const ecart = c.n - minimum;
      if (ecart >= 0 && ecart <= 1500) score += 70 - ecart / 40;   // juste au-dessus du dernier compteur : très plausible
      else if (ecart < 0 && ecart > -3) score += 10;               // relu à l'identique
      else if (ecart < 0) score -= 60;
      else score -= 50;   // trop loin du dernier compteur : sûrement une erreur de lecture
      if (String(minimum).length !== sig && Math.abs(ecart) > 1500) score -= 20;
    }
    return score;
  }

  function choisir(liste, minimum) {
    if (!liste.length) return null;
    // les nombres lus plusieurs fois gagnent des points
    const vus = {};
    liste.forEach(c => { vus[c.n] = (vus[c.n] || 0) + 1; });
    liste.forEach(c => { c.score = note(c, minimum) + (vus[c.n] - 1) * 12; });
    liste.sort((a, b) => b.score - a.score);
    return liste[0];
  }

  // compatibilité avec l'ancien appel
  function choisirNombre(texte, minimum) {
    const c = choisir(candidats({ text: texte, confidence: 50 }, 'eng', 0), minimum);
    return c ? c.n : null;
  }

  /* ---------- Isoler la ligne de chiffres ---------- */
  // Binarise (1 = encre), trouve la ligne la plus dense près de la ligne de visée, la recadre,
  // et referme les petits trous entre segments d'afficheur.
  function ligne(src, { inverser, fermer }) {
    const { g, w, h } = src;
    // seuil local (moyenne sur une fenêtre) : marche sur fond clair, fond sombre, reflets
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let ligneS = 0; for (let x = 0; x < w; x++) { ligneS += g[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + ligneS; } }
    const R = Math.max(8, Math.round(h * 0.12)), C = 14;
    let enc = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R + 1);
        const moy = (I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0]) / ((y1 - y0) * (x1 - x0));
        const v = g[y * w + x];
        enc[y * w + x] = inverser ? (v > moy + C ? 1 : 0) : (v < moy - C ? 1 : 0);
      }
    }
    // souder les segments d'un même chiffre (dilatation)
    const dilater = (src0, r) => {
      const t = new Uint8Array(src0.length), o = new Uint8Array(src0.length);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let d = -r; d <= r && !v; d++) { const yy = y + d; if (yy >= 0 && yy < h) v = src0[yy * w + x]; } t[y * w + x] = v; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let d = -r; d <= r && !v; d++) { const xx = x + d; if (xx >= 0 && xx < w) v = t[y * w + xx]; } o[y * w + x] = v; }
      return o;
    };
    const soude = dilater(enc, Math.max(2, Math.round(h * 0.014)));
    // composantes connexes : chaque chiffre devient une tache
    const lab = new Int32Array(w * h), comps = [];
    const pile = new Int32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (!soude[i] || lab[i]) continue;
      const id = comps.length + 1; let sp = 0; pile[sp++] = i; lab[i] = id;
      let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0;
      while (sp) {
        const k = pile[--sp], x = k % w, y = (k / w) | 0; n++;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        if (x > 0 && soude[k - 1] && !lab[k - 1]) { lab[k - 1] = id; pile[sp++] = k - 1; }
        if (x < w - 1 && soude[k + 1] && !lab[k + 1]) { lab[k + 1] = id; pile[sp++] = k + 1; }
        if (y > 0 && soude[k - w] && !lab[k - w]) { lab[k - w] = id; pile[sp++] = k - w; }
        if (y < h - 1 && soude[k + w] && !lab[k + w]) { lab[k + w] = id; pile[sp++] = k + w; }
      }
      comps.push({ x0, x1, y0, y1, n, cw: x1 - x0 + 1, ch: y1 - y0 + 1 });
    }
    // garder ce qui ressemble à un chiffre : ni trop petit, ni trop large, ne touchant pas les bords
    const chiffres = comps.filter(c => c.ch >= h * 0.14 && c.ch <= h * 0.8 && c.cw <= c.ch * 2.5 && c.cw >= 2 &&
      c.x0 > 1 && c.x1 < w - 2 && c.y0 > 1 && c.y1 < h - 2 && c.n > c.cw * c.ch * 0.08);
    if (!chiffres.length) return null;
    // le plus proche de la ligne de visée, puis ses voisins de même taille sur la même ligne
    const ref = chiffres.slice().sort((p1, p2) => Math.abs((p1.y0 + p1.y1) / 2 - h / 2) - Math.abs((p2.y0 + p2.y1) / 2 - h / 2) || p2.ch - p1.ch)[0];
    const rang = chiffres.filter(c => c.ch >= ref.ch * 0.6 && c.ch <= ref.ch * 1.4 &&
      Math.min(c.y1, ref.y1) - Math.max(c.y0, ref.y0) > Math.min(c.ch, ref.ch) * 0.5);
    let haut = Math.min(...rang.map(c => c.y0)), bas = Math.max(...rang.map(c => c.y1));
    const marge = Math.round(ref.ch * 0.12);
    // ajouter les morceaux (segments isolés, chiffres partiels) rangés sur la même ligne, de proche en proche
    const garde = new Uint8Array(comps.length + 1);
    rang.forEach(c => { garde[comps.indexOf(c) + 1] = 1; });
    let gauche = Math.min(...rang.map(c => c.x0)), droite = Math.max(...rang.map(c => c.x1));
    let ajoute = true;
    while (ajoute) {
      ajoute = false;
      comps.forEach((c, i) => {
        if (garde[i + 1] || c.n < 6) return;
        if (c.y0 < haut - marge || c.y1 > bas + marge || c.ch > ref.ch * 1.4) return;
        if (c.x1 < gauche - ref.ch * 0.8 || c.x0 > droite + ref.ch * 0.8) return;
        garde[i + 1] = 1; gauche = Math.min(gauche, c.x0); droite = Math.max(droite, c.x1); ajoute = true;
      });
    }
    gauche = Math.max(0, gauche - marge); droite = Math.min(w - 1, droite + marge);
    haut = Math.max(0, haut - marge); bas = Math.min(h - 1, bas + marge);
    const lw = droite - gauche + 1, lh = bas - haut + 1;
    if (lh < 12 || lw < 12) return null;
    const base = fermer ? dilater(enc, Math.max(1, Math.round(ref.ch * fermer))) : enc;
    const out = new Uint8Array(lw * lh);
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) {
      const k = (y + haut) * w + x + gauche;
      out[y * lw + x] = base[k] && garde[lab[k]] ? 1 : 0;
    }
    const sept = decoder7(out, lw, lh);
    // vers un canvas noir sur blanc, hauteur de chiffres ~90 px, marge blanche
    const k = 90 / lh, m = 30;
    const tw = Math.max(1, Math.round(lw * k)), th = 90;
    const c1 = document.createElement('canvas'); c1.width = lw; c1.height = lh;
    const x1 = c1.getContext('2d'), im = x1.createImageData(lw, lh);
    for (let i = 0, j = 0; i < out.length; i++, j += 4) { const v = out[i] ? 0 : 255; im.data[j] = im.data[j + 1] = im.data[j + 2] = v; im.data[j + 3] = 255; }
    x1.putImageData(im, 0, 0);
    const c2 = document.createElement('canvas'); c2.width = tw + 2 * m; c2.height = th + 2 * m;
    const x2 = c2.getContext('2d'); x2.fillStyle = '#fff'; x2.fillRect(0, 0, c2.width, c2.height);
    x2.imageSmoothingEnabled = true; x2.drawImage(c1, m, m, tw, th);
    c2.sept = sept;
    return c2;
  }

  /* ---------- Décodeur maison pour afficheurs à 7 segments ---------- */
  const SEG7 = { 'abcdef': '0', 'bc': '1', 'abdeg': '2', 'abcdg': '3', 'bcfg': '4', 'acdfg': '5', 'acdefg': '6', 'abc': '7', 'abcf': '7', 'abcdefg': '8', 'abcdfg': '9', 'abcfg': '9' };
  function decoder7(enc, w, h) {
    // souder chaque chiffre en une tache, sans fusionner les voisins
    const r = Math.max(1, Math.round(h * 0.05));
    const t = new Uint8Array(enc.length), z = new Uint8Array(enc.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let d = -r; d <= r && !v; d++) { const yy = y + d; if (yy >= 0 && yy < h) v = enc[yy * w + x]; } t[y * w + x] = v; }
    const rx = 0;   // pas d’élargissement horizontal : les chiffres voisins restent séparés
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let d = -rx; d <= rx && !v; d++) { const xx = x + d; if (xx >= 0 && xx < w) v = t[y * w + xx]; } z[y * w + x] = v; }
    // colonnes de chiffres : projection verticale
    const col = new Uint16Array(w);
    for (let x = 0; x < w; x++) { let n = 0; for (let y = 0; y < h; y++) n += z[y * w + x]; col[x] = n; }
    const boites = [];
    for (let x = 0; x < w;) {
      if (!col[x]) { x++; continue; }
      let x1 = x; while (x1 < w && col[x1]) x1++;
      let y0 = h, y1 = 0;
      for (let y = 0; y < h; y++) for (let xx = x; xx < x1; xx++) if (enc[y * w + xx]) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (y1 > y0) boites.push({ x0: x, x1: x1 - 1, y0, y1 });
      x = x1;
    }
    if (!boites.length) return null;
    const H = Math.max(...boites.map(b => b.y1 - b.y0 + 1));
    const chiffres = boites.filter(b => b.y1 - b.y0 + 1 >= H * 0.7);
    if (chiffres.length < 3) return null;
    const lW = Math.max(...chiffres.map(b => b.x1 - b.x0 + 1));
    const remplissage = (b, fx0, fx1, fy0, fy1) => {
      const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
      const X0 = Math.round(b.x0 + fx0 * bw), X1 = Math.round(b.x0 + fx1 * bw), Y0 = Math.round(b.y0 + fy0 * bh), Y1 = Math.round(b.y0 + fy1 * bh);
      let n = 0, tot = 0;
      for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) { tot++; n += enc[y * w + x]; }
      return tot ? n / tot : 0;
    };
    let txt = '', douteux = 0;
    for (const b of chiffres) {
      const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
      if (bw < bh * 0.38 && bw < lW * 0.6) { txt += '1'; continue; }
      const z7 = {
        a: remplissage(b, 0.3, 0.7, 0, 0.16), d: remplissage(b, 0.3, 0.7, 0.84, 1), g: remplissage(b, 0.3, 0.7, 0.42, 0.58),
        f: remplissage(b, 0, 0.28, 0.14, 0.4), b: remplissage(b, 0.72, 1, 0.14, 0.4),
        e: remplissage(b, 0, 0.28, 0.6, 0.86), c: remplissage(b, 0.72, 1, 0.6, 0.86)
      };
      const cle = Object.keys(z7).filter(k => z7[k] > 0.22).sort().join('');
      if (SEG7[cle]) txt += SEG7[cle]; else { txt += '?'; douteux++; }
    }
    return { txt, douteux };
  }

  /* ---------- Lecture ---------- */
  // images : liste de { source, largeur, hauteur } (plusieurs vues du même compteur = vote)
  async function lire(images, cadre, minimum) {
    const tous = [];
    journal = [];
    const bandes = images.map(({ source, largeur, hauteur }) => decouper(source, largeur, hauteur, cadre, 0.42));
    derniereImage = bandes[0].toDataURL('image/jpeg', 0.8);

    // 1. Lecteur entraîné (rapide, le plus fiable)
    if (window.Lecteur) {
      for (let f = 0; f < bandes.length; f++) {
        try {
          const r = await Lecteur.lire(bandes[f]);
          journal.push({ image: f, moteur: 'cnn', texte: r.txt, conf: Math.round(r.conf * 100) });
          if (r.txt.length >= 3 && r.txt.length <= 8) tous.push({ n: Number(r.txt), s: r.txt.replace(/^0+(?=\d{3})/, ''), conf: 40 + 60 * r.conf, moteur: 'cnn', passe: f });
        } catch (e) { break; }
      }
      const cnn = tous.filter(c => c.moteur === 'cnn');
      if (cnn.length) {
        const m = choisir(cnn.slice(), minimum);
        const accord = cnn.filter(c => c.n === m.n).length;
        const sur = m.conf >= 92 || (accord >= 2 && m.conf >= 75);
        const plausible = !minimum || (m.n >= minimum - 2 && m.n - minimum <= 1500);
        if (sur && plausible) return m.n;
      }
    }

    // 2. Sinon, Tesseract en renfort
    const ws = await preparer();
    for (let f = 0; f < bandes.length; f++) {
      const brut = bandes[f];
      const src = gris(brut);
      const clairs = chiffresClairs(src);
      // Du plus probable au moins probable ; fermer = épaississement des traits, 0 = aucun
      const essais = [
        { inverser: clairs, fermer: 0.02 },
        { inverser: clairs, fermer: 0 },
        { inverser: clairs, fermer: 0.045 },
        { inverser: !clairs, fermer: 0.02 },
        { inverser: !clairs, fermer: 0 }
      ];
      for (let i = 0; i < essais.length; i++) {
        const img = ligne(src, essais[i]);
        if (!img) continue;
        if (img.sept && !img.sept.douteux && img.sept.txt.length >= 4 && img.sept.txt.length <= 7) {
          tous.push({ n: Number(img.sept.txt), s: img.sept.txt, conf: 55, moteur: '7seg', passe: i });
          journal.push({ image: f, passe: i, moteur: '7seg', texte: img.sept.txt, conf: 55 });
        }
        const passes = [];
        for (const [nom, w] of [['ssd', ws.ssd], ['eng', ws.eng]]) {
          if (!w) continue;
          passes.push(w.setParameters({ tessedit_pageseg_mode: '7' }).then(() => w.recognize(img, {}, { blocks: true })).then(r => [nom, r]));
        }
        for (const [moteur, r] of await Promise.all(passes.map(p => p.catch(() => [null, null])))) {
          if (!r) continue;
          tous.push(...candidats(aplatir(r.data), moteur, i));
          journal.push({ image: f, passe: i, moteur, texte: (r.data.text || '').trim(), conf: r.data.confidence, img: img.toDataURL('image/png') });
        }
        const meilleur = choisir(tous.slice(), minimum);
        if (meilleur && meilleur.score > 95 && meilleur.s.length >= 5) return meilleur.n;
      }
    }
    const m = choisir(tous, minimum);
    // moins de 4 chiffres : lecture trop incertaine, on laisse taper
    if (!m) return null;
    const confirme = tous.filter(c => c.n === m.n).length >= 2;
    const proche = minimum && m.n >= minimum && m.n - minimum <= 1500;
    if (String(m.n).length >= 4 || proche || (confirme && m.conf >= 60)) return m.n;
    return null;
  }

  // Tesseract.js 5 : mots et lignes rangés dans blocks → paragraphs → lines → words
  function aplatir(data) {
    if (!data) return data;
    if (data.words && data.words.length) return data;
    const lines = [], words = [];
    (data.blocks || []).forEach(b => (b.paragraphs || []).forEach(p => (p.lines || []).forEach(l => { lines.push(l); (l.words || []).forEach(w => words.push(w)); })));
    return Object.assign({}, data, { lines, words });
  }

  // Trois images prises à 250 ms d'intervalle : si l'une est floue, les autres compensent
  async function lireDepuisVideo(video, cadre, minimum) {
    const images = [];
    for (let k = 0; k < 3; k++) {
      if (k) await new Promise(r => setTimeout(r, 250));
      const c = document.createElement('canvas');
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      images.push({ source: c, largeur: c.width, hauteur: c.height });
    }
    return lire(images, cadre, minimum);
  }

  async function lireDepuisFichier(fichier, minimum) {
    const bitmap = await createImageBitmap(fichier);
    // photo prise sans viseur : on suppose le compteur au centre, cadré comme dans le viseur
    return lire([{ source: bitmap, largeur: bitmap.width, hauteur: bitmap.height }], 31 / 20, minimum);
  }

  window.Ocr = {
    demarrer, arreter, lampe, preparer, lireDepuisVideo, lireDepuisFichier, choisirNombre,
    get derniereImage() { return derniereImage; },
    get journal() { return journal; }
  };
})();
