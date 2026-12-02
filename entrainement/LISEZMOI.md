# Entraîner le lecteur de compteurs

Le lecteur (`vendor/lecteur/lecteur.json` + `lecteur.bin`) est un petit réseau de neurones
convolutif (≈ 600 000 poids, 2,4 Mo) décodé en CTC. Il lit la bande d'image autour de la
ligne de visée et renvoie les chiffres affichés. Il tourne en JavaScript pur dans le
téléphone (`js/lecteur.js`), sans serveur ni bibliothèque.

## Données

Un dossier au format de la série « odometres_ocr_serie2 » :
- `vignettes/*.jpg` : un compteur par image ;
- `labels.csv` (séparateur `;`) : `vignette`, `affichage` (texte affiché), et le quadrilatère
  des chiffres `x1;y1 … x4;y4`.

Les dixièmes (tambour rouge, « .5 ») et les séparateurs sont retirés de la cible.
La planche 24 sert de validation, elle n'est jamais vue à l'entraînement.

## Lancer

```bash
pip install "jax[cpu]" keras opencv-python numpy
KERAS_BACKEND=jax python3 train.py <dossier_donnees> sortie 40
python3 export.py sortie/lecteur.keras ../vendor/lecteur
```

Puis changer `VERSION` dans `sw.js` pour que les téléphones prennent le nouveau lecteur.

Pour l'améliorer : ajouter des photos réelles étiquetées au même format (une ligne par photo
dans `labels.csv`, avec le quadrilatère des chiffres), et relancer.
