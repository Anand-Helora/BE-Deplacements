/* Garde l'appli en cache pour qu'elle s'ouvre même sans réseau. */
const VERSION = 'be-deplacements-v5';
const FICHIERS = [
  './', 'index.html', 'css/app.css', 'js/store.js', 'js/ocr.js', 'js/lecteur.js', 'vendor/lecteur/lecteur.json', 'vendor/lecteur/lecteur.bin', 'js/export.js', 'js/app.js',
  'modele/deplacements.xlsx', 'vendor/exceljs.min.js', 'vendor/tesseract/tesseract.min.js', 'vendor/tesseract/worker.min.js',
  'fonts/nunito-latin-300-normal.woff2', 'fonts/nunito-latin-400-normal.woff2', 'fonts/nunito-latin-600-normal.woff2', 'fonts/nunito-latin-700-normal.woff2', 'fonts/nunito-latin-800-normal.woff2', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(cles => Promise.all(cles.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Réseau d'abord (pour recevoir les mises à jour), cache si pas de réseau.
// Le moteur de lecture (Tesseract, ~10 Mo) est gardé après un premier usage.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then(rep => {
        if (rep && (rep.ok || rep.type === 'opaque')) {
          const copie = rep.clone();
          caches.open(VERSION).then(c => c.put(e.request, copie));
        }
        return rep;
      })
      .catch(() => caches.match(e.request).then(r => r || caches.match('index.html')))
  );
});
