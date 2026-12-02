/* Caméra + lecture du kilométrage (OCR Tesseract, dans le téléphone, sans serveur). */
(function () {
  let flux = null;
  let piste = null;
  let worker = null;
  let workerPret = null;

  async function demarrer(video) {
    arreter();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('camera-indisponible');
    }
    flux = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
    });
    video.srcObject = flux;
    piste = flux.getVideoTracks()[0];
    await video.play().catch(() => {});
    return { lampe: aLampe() };
  }

  function arreter() {
    if (flux) flux.getTracks().forEach(t => t.stop());
    flux = null;
    piste = null;
  }

  function aLampe() {
    try {
      const c = piste && piste.getCapabilities && piste.getCapabilities();
      return !!(c && c.torch);
    } catch (e) { return false; }
  }

  async function lampe(allumer) {
    if (!piste) return false;
    try { await piste.applyConstraints({ advanced: [{ torch: !!allumer }] }); return true; } catch (e) { return false; }
  }

  // Prépare Tesseract en avance (premier chargement : environ 10 Mo, ensuite gardé en cache)
  function preparer() {
    if (workerPret) return workerPret;
    if (!window.Tesseract) return Promise.reject(new Error('ocr-indisponible'));
    workerPret = (async () => {
      const base = new URL('vendor/tesseract/', document.baseURI).href;
      worker = await Tesseract.createWorker('eng', 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core/',
        langPath: base + 'lang/',
        gzip: true,
        cacheMethod: 'write'
      });
      await worker.setParameters({ tessedit_char_whitelist: '0123456789', tessedit_pageseg_mode: '7' });
      return worker;
    })();
    workerPret.catch(() => { workerPret = null; });
    return workerPret;
  }

  // Découpe la bande centrale (là où se trouve la ligne de visée) et la rend lisible
  function bandeCentrale(source, largeurSrc, hauteurSrc, cadre) {
    // cadre : rapport largeur/hauteur du viseur affiché, pour retrouver la zone visible (object-fit: cover)
    let sw = largeurSrc, sh = hauteurSrc, sx = 0, sy = 0;
    if (cadre) {
      if (largeurSrc / hauteurSrc > cadre) { sw = hauteurSrc * cadre; sx = (largeurSrc - sw) / 2; }
      else { sh = largeurSrc / cadre; sy = (hauteurSrc - sh) / 2; }
    }
    // bande : 84 % de la largeur, 36 % de la hauteur, centrée sur la ligne
    const bx = sx + sw * 0.08, bw = sw * 0.84, bh = sh * 0.36, by = sy + sh * 0.5 - bh / 2;
    const echelle = Math.min(1, 1400 / bw);
    const c = document.createElement('canvas');
    c.width = Math.round(bw * echelle);
    c.height = Math.round(bh * echelle);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, bx, by, bw, bh, 0, 0, c.width, c.height);
    // niveaux de gris + contraste ; inversion si chiffres clairs sur fond sombre (afficheurs)
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    let somme = 0;
    for (let i = 0; i < d.length; i += 4) { const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = g; somme += g; }
    const moyenne = somme / (d.length / 4);
    const inverser = moyenne < 110;
    for (let i = 0; i < d.length; i += 4) {
      let g = d[i];
      if (inverser) g = 255 - g;
      g = Math.max(0, Math.min(255, (g - 128) * 1.8 + 128));
      d[i] = d[i + 1] = d[i + 2] = g;
    }
    ctx.putImageData(img, 0, 0);
    return c;
  }

  // Choisit le nombre le plus plausible dans le texte lu
  function choisirNombre(texte, minimum) {
    const nombres = (texte.match(/\d{3,7}/g) || []).map(Number);
    if (!nombres.length) return null;
    let candidats = nombres;
    if (minimum) {
      const ok = nombres.filter(n => n >= minimum && n - minimum < 3000);
      if (ok.length) candidats = ok;
    }
    return candidats.sort((a, b) => String(b).length - String(a).length || b - a)[0];
  }

  async function lireDepuisVideo(video, cadre, minimum) {
    const c = bandeCentrale(video, video.videoWidth, video.videoHeight, cadre);
    return lireCanvas(c, minimum);
  }

  async function lireDepuisFichier(fichier, minimum) {
    const bitmap = await createImageBitmap(fichier);
    const c = bandeCentrale(bitmap, bitmap.width, bitmap.height, null);
    return lireCanvas(c, minimum);
  }

  async function lireCanvas(c, minimum) {
    const w = await preparer();
    const { data } = await w.recognize(c);
    return choisirNombre(data.text || '', minimum);
  }

  window.Ocr = { demarrer, arreter, lampe, preparer, lireDepuisVideo, lireDepuisFichier, choisirNombre };
})();
