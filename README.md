# Mes déplacements · Helora

Petite appli web pour téléphone qui note les kilomètres des déplacements entre sites Helora et remplit le formulaire Excel officiel « Déplacements professionnels » à la fin du mois.

Bureau d'études et des infrastructures.

## Ce que fait l'appli

1. **Page de garde** : « Bonjour, Prénom. » dès que les paramètres sont remplis.
2. **Mes trajets** : récapitulatif du mois, choix du départ et de la destination en faisant défiler les sites. Le compteur de départ est repris de la dernière arrivée.
3. **Photo du compteur** : la caméra lit le kilométrage (OCR Tesseract, dans le téléphone, sans envoi de photo). Fonctionne aussi téléphone à l'horizontale. Lampe si le téléphone en a une.
4. **Vérifier le kilométrage** : le nombre lu s'affiche, on le corrige au pavé numérique (jamais le clavier complet).
5. **Trajet en cours**, puis photo et vérification à l'arrivée.
6. **Bien arrivé** : distance calculée, motif en un geste (Réunion, Relevé, Travail). Pour Constantinople et Warquignies, les deux cases du formulaire apparaissent.
7. **Feuille du mois** : liste des trajets, suppression, mois précédents, ajout d'un trajet oublié en tapant seulement la distance.
8. **Exporter la feuille** : remplit `modele/deplacements.xlsx` (en-tête + lignes 19 à 42) et le propose au partage (Outlook, Teams, Fichiers…) ou le télécharge. Au-delà de 24 trajets, l'export est découpé en plusieurs fichiers.
9. **Paramètres** : nom, prénom, service, site principal, adresse, téléphones.

## Où sont les données ?

Uniquement dans la mémoire du navigateur du téléphone (`localStorage`). Rien n'est envoyé nulle part.

À savoir :
- vider les données du navigateur efface les trajets ;
- sur iPhone, Safari peut effacer les données d'un site non ouvert depuis 7 jours. **Ajoutez l'appli à l'écran d'accueil** (Partager › Sur l'écran d'accueil) : elle est alors gardée.

## Mettre l'appli en ligne

La caméra ne fonctionne qu'en **HTTPS**. Le plus simple : GitHub Pages.

1. Sur GitHub : *Settings › Pages*.
2. *Source* : « Deploy from a branch », branche `main`, dossier `/ (root)`.
3. L'adresse sera `https://anand-helora.github.io/BE-Deplacements/` (le dépôt doit être public, ou l'offre GitHub doit permettre Pages sur un dépôt privé).

Pour tester sur un ordinateur : `python3 -m http.server` dans ce dossier, puis ouvrir `http://localhost:8000`.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `index.html` | Les 11 écrans |
| `css/app.css` | Le style (charte Helora : vert #044550, turquoise #009E99) |
| `js/store.js` | Données et sauvegarde dans le téléphone |
| `js/ocr.js` | Caméra, lampe, lecture des chiffres |
| `js/export.js` | Remplissage du formulaire Excel |
| `js/app.js` | Navigation et écrans |
| `sw.js`, `manifest.webmanifest` | Installation sur l'écran d'accueil, fonctionnement hors réseau |
| `modele/deplacements.xlsx` | Le formulaire officiel vierge |
| `vendor/` | ExcelJS et Tesseract.js, copiés ici pour ne dépendre d'aucun site externe |
| `fonts/` | Police Nunito (remplace Gotham Rounded, payante) |

Pour changer la liste des sites ou des motifs : `js/store.js`, en haut du fichier.
Après une modification, changer `VERSION` dans `sw.js` pour que les téléphones prennent la nouvelle version.

## Licences

ExcelJS (MIT), Tesseract.js (Apache 2.0), Nunito (SIL Open Font License) : voir les fichiers de licence dans `vendor/` et `fonts/`.
