/* Mes déplacements · Helora — navigation et écrans */
(function () {
  const S = window.Store;
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));
  const fmtKm = n => (n == null || n === '' ? '—' : Number(n).toLocaleString('fr-BE').replace(/ | /g, ' '));
  const JOURS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  const JOURS_LONG = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

  // Contexte de l'écran en cours (non sauvegardé)
  const ctx = {
    choix: { depart: null, arrivee: null },
    scanMode: 'depart',       // 'depart' | 'arrivee'
    saisie: '',               // chiffres tapés
    saisieLue: false,         // valeur venue de la photo
    arrivee: null,            // { kmArrivee, km, motif, journeeEntiere, arCW }
    feuilleMois: S.cleMois(S.aujourdhui()),
    oublie: { km: '', motif: null }
  };

  /* ---------- Petits outils ---------- */
  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 2800);
  }

  function confirmer(titre, texte, oui = 'Oui', non = 'Non') {
    return new Promise(resolve => {
      const m = $('#modal');
      $('#modal-title').textContent = titre;
      $('#modal-text').textContent = texte;
      $('#modal-yes').textContent = oui;
      $('#modal-no').textContent = non;
      m.hidden = false;
      const fin = v => { m.hidden = true; $('#modal-yes').onclick = $('#modal-no').onclick = null; resolve(v); };
      $('#modal-yes').onclick = () => fin(true);
      $('#modal-no').onclick = () => fin(false);
      $('#modal-yes').focus();
    });
  }

  function svg(id) { return '<svg><use href="#' + id + '"/></svg>'; }

  /* ---------- Navigation (le bouton retour du téléphone fonctionne) ---------- */
  const rendus = {};
  let ecranActuel = null;

  function aller(nom, remplacer) {
    if (remplacer) history.replaceState(null, '', '#' + nom);
    else if (location.hash !== '#' + nom) history.pushState(null, '', '#' + nom);
    afficher(nom);
  }

  function afficher(nom) {
    if (!rendus[nom]) nom = 'garde';
    // garde-fous : écrans qui ont besoin d'un trajet
    if ((nom === 'enroute') && !S.etat.enCours) nom = 'trajets';
    if ((nom === 'arrivee') && (!S.etat.enCours || !ctx.arrivee)) nom = S.etat.enCours ? 'enroute' : 'trajets';
    if (ecranActuel === 'scan' && nom !== 'scan') arreterScan();
    $$('.screen').forEach(s => s.classList.toggle('on', s.dataset.screen === nom));
    ecranActuel = nom;
    rendus[nom]();
  }

  window.addEventListener('popstate', () => afficher((location.hash || '#garde').slice(1)));
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-go]');
    if (b) { e.preventDefault(); aller(b.dataset.go); }
  });

  /* ---------- 1. Page de garde ---------- */
  rendus.garde = () => {
    const p = S.etat.profil.prenom.trim();
    $('#garde-titre').textContent = p ? 'Bonjour, ' + p + '.' : 'Mes déplacements';
    $('.garde .eyebrow').textContent = p ? 'MES DÉPLACEMENTS' : 'HELORA';
    $('#garde-go').textContent = S.etat.enCours ? 'REPRENDRE LE TRAJET' : 'DÉMARRER';
  };
  $('#garde-go').onclick = () => aller(S.etat.enCours ? 'enroute' : 'trajets');

  /* ---------- 2. Mes trajets ---------- */
  function construireRoue(el, cle) {
    el.innerHTML = '<div class="sp"></div>' + S.SITES.map(s => '<div class="it" data-site="' + s + '">' + s + '</div>').join('') + '<div class="sp"></div>';
    let t;
    el.addEventListener('scroll', () => {
      clearTimeout(t);
      t = setTimeout(() => lireRoue(el, cle), 90);
      marquerRoue(el);
    }, { passive: true });
    el.addEventListener('click', e => {
      const it = e.target.closest('.it');
      if (it) placerRoue(el, it.dataset.site, true);
    });
  }
  function hauteurItem(el) { const it = el.querySelector('.it'); return it ? it.offsetHeight : 48; }
  function indexRoue(el) { return Math.max(0, Math.min(S.SITES.length - 1, Math.round(el.scrollTop / hauteurItem(el)))); }
  function marquerRoue(el) { const i = indexRoue(el); $$('.it', el).forEach((it, k) => it.classList.toggle('on', k === i)); }
  function lireRoue(el, cle) { ctx.choix[cle] = S.SITES[indexRoue(el)]; marquerRoue(el); }
  function placerRoue(el, site, doux) {
    const i = Math.max(0, S.SITES.indexOf(site));
    el.scrollTo({ top: i * hauteurItem(el), behavior: doux ? 'smooth' : 'auto' });
    marquerRoue(el);
  }
  construireRoue($('#wheel-dep'), 'depart');
  construireRoue($('#wheel-arr'), 'arrivee');

  function recapMois() {
    const cle = S.cleMois(S.aujourdhui());
    const liste = S.trajetsDuMois(cle);
    const total = liste.reduce((a, t) => a + (Number(t.km) || 0), 0);
    const parJour = {};
    liste.forEach(t => { parJour[t.date] = (parJour[t.date] || 0) + (Number(t.km) || 0); });
    const jours = Object.keys(parJour).sort().slice(-2).map(d => {
      const dt = new Date(d + 'T12:00:00');
      return JOURS_LONG[dt.getDay()] + ' ' + dt.getDate() + ' : ' + fmtKm(parJour[d]) + ' km';
    });
    return { cle, liste, total, jours };
  }

  rendus.trajets = () => {
    const r = recapMois();
    $('#tr-mois').textContent = Export.libelleMois(r.cle).toUpperCase();
    $('#tr-km').textContent = fmtKm(r.total);
    $('#tr-nb').textContent = r.liste.length ? r.liste.length + (r.liste.length > 1 ? ' trajets' : ' trajet') : 'Aucun trajet';
    $('#tr-jours').innerHTML = '';
    r.jours.forEach((j, i) => { if (i) $('#tr-jours').appendChild(document.createElement('br')); $('#tr-jours').appendChild(document.createTextNode(j)); });
    if (!r.jours.length) $('#tr-jours').textContent = 'Votre premier trajet apparaîtra ici.';

    const e = S.etat;
    const dep = ctx.choix.depart || e.dernierLieu || e.profil.site || S.SITES[1];
    const arr = ctx.choix.arrivee && ctx.choix.arrivee !== dep ? ctx.choix.arrivee : S.SITES.find(s => s !== dep);
    ctx.choix.depart = dep; ctx.choix.arrivee = arr;
    requestAnimationFrame(() => { placerRoue($('#wheel-dep'), dep); placerRoue($('#wheel-arr'), arr); });

    const connu = e.dernierKm != null;
    $('#tr-compteur').textContent = connu ? fmtKm(e.dernierKm) + ' km' : 'Photo au départ';
    $('#tr-photo').setAttribute('aria-label', connu ? 'Le compteur a changé, reprendre une photo' : 'Prendre une photo du compteur');
    try { Ocr.preparer(); } catch (err) {}
  };

  function verifierChoix() {
    lireRoue($('#wheel-dep'), 'depart');
    lireRoue($('#wheel-arr'), 'arrivee');
    if (ctx.choix.depart === ctx.choix.arrivee) { toast('Le départ et la destination sont identiques.'); return false; }
    return true;
  }

  $('#tr-go').onclick = () => {
    if (!verifierChoix()) return;
    if (S.etat.dernierKm != null) {
      demarrerTrajet(S.etat.dernierKm);
    } else {
      ouvrirScan('depart');
    }
  };
  $('#tr-photo').onclick = () => { if (verifierChoix()) ouvrirScan('depart'); };

  function demarrerTrajet(kmDepart) {
    const d = new Date();
    S.etat.enCours = {
      depart: ctx.choix.depart, arrivee: ctx.choix.arrivee, kmDepart: Number(kmDepart),
      debut: d.toISOString(), date: S.iso(d)
    };
    S.etat.dernierKm = Number(kmDepart);
    S.sauver();
    aller('enroute');
  }

  /* ---------- 3/6. Photo du compteur ---------- */
  let lampeOn = false;
  function ouvrirScan(mode) { ctx.scanMode = mode; aller('scan'); }

  rendus.scan = async () => {
    const enc = S.etat.enCours;
    $('#scan-lbl').textContent = ctx.scanMode === 'depart'
      ? 'DÉPART DE ' + (ctx.choix.depart || '').toUpperCase()
      : 'ARRIVÉE À ' + ((enc && enc.arrivee) || '').toUpperCase();
    const msg = $('#vf-msg');
    msg.hidden = false; msg.textContent = 'Activation de la caméra…';
    $('#scan-shoot').disabled = false;
    $('#scan-lamp').hidden = true; lampeOn = false; $('#scan-lamp').classList.remove('on');
    try { Ocr.preparer(); } catch (e) {}
    try {
      const r = await Ocr.demarrer($('#video'));
      if (ecranActuel !== 'scan') { Ocr.arreter(); return; }
      msg.hidden = true;
      $('#scan-lamp').hidden = !r.lampe;
    } catch (e) {
      msg.textContent = 'Caméra indisponible. Touchez le bouton rond pour prendre une photo, ou « Taper ».';
    }
  };
  function arreterScan() { Ocr.arreter(); $('[data-screen=scan]').classList.remove('busy'); }

  $('#scan-back').onclick = () => aller(ctx.scanMode === 'depart' ? 'trajets' : 'enroute');
  $('#scan-taper').onclick = () => ouvrirSaisie('', false);
  $('#scan-lamp').onclick = async () => {
    lampeOn = !lampeOn;
    if (await Ocr.lampe(lampeOn)) $('#scan-lamp').classList.toggle('on', lampeOn);
  };

  function minimumAttendu() {
    const e = S.etat;
    if (ctx.scanMode === 'arrivee' && e.enCours) return e.enCours.kmDepart;
    return e.dernierKm || null;
  }

  async function apresLecture(promesse) {
    const ecran = $('[data-screen=scan]');
    ecran.classList.add('busy');
    $('#scan-shoot').disabled = true;
    const msg = $('#vf-msg');
    try {
      const n = await promesse;
      ctx.photo = Ocr.derniereImage;
      ouvrirSaisie(n != null ? String(n) : '', n != null, true);
    } catch (e) {
      toast(e && e.message === 'ocr-indisponible' ? 'Lecture indisponible pour le moment. Tapez le kilométrage.' : 'Lecture impossible. Tapez le kilométrage.');
      ouvrirSaisie('', false);
    } finally {
      ecran.classList.remove('busy');
      $('#scan-shoot').disabled = false;
      msg.hidden = true;
    }
  }

  $('#scan-shoot').onclick = () => {
    const v = $('#video');
    if (v.srcObject && v.videoWidth) {
      const vf = $('.viewfinder');
      $('#vf-msg').hidden = false; $('#vf-msg').textContent = 'Lecture des chiffres…';
      apresLecture(Ocr.lireDepuisVideo(v, vf.clientWidth / vf.clientHeight, minimumAttendu()));
    } else {
      $('#scan-file').click();
    }
  };
  $('#scan-file').onchange = e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) apresLecture(Ocr.lireDepuisFichier(f, minimumAttendu()));
  };

  /* ---------- 4/7. Vérifier ou taper le kilométrage ---------- */
  function ouvrirSaisie(valeur, lue, avecPhoto) {
    ctx.saisie = valeur; ctx.saisieLue = lue;
    if (!avecPhoto) ctx.photo = null;
    aller('saisie');
  }

  function construirePad(el, onTouche) {
    const touches = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '<'];
    el.innerHTML = touches.map(k => k === 'C'
      ? '<button class="ghost" data-k="C">Effacer</button>'
      : k === '<' ? '<button class="ghost" data-k="<" aria-label="Effacer un chiffre"><svg><use href="#i-del"/></svg></button>'
      : '<button data-k="' + k + '">' + k + '</button>').join('');
    el.addEventListener('click', e => { const b = e.target.closest('button'); if (b) onTouche(b.dataset.k); });
  }
  function appliquerTouche(valeur, k, max) {
    if (k === 'C') return '';
    if (k === '<') return valeur.slice(0, -1);
    if (valeur.length >= max) return valeur;
    if (valeur === '0') return k;
    return valeur + k;
  }

  construirePad($('[data-pad=saisie]'), k => {
    ctx.saisie = appliquerTouche(ctx.saisie, k, 7);
    ctx.saisieLue = false;
    majSaisie();
  });

  function majSaisie() {
    $('#saisie-val').textContent = ctx.saisie ? fmtKm(ctx.saisie) : '';
    const note = $('#saisie-note');
    note.className = 'valnote';
    const ph = $('#saisie-photo');
    ph.hidden = !ctx.photo; if (ctx.photo) ph.src = ctx.photo;
    if (ctx.saisieLue) note.innerHTML = svg('i-check') + 'Lu sur la photo, vérifiez les chiffres';
    else if (ctx.photo && !ctx.saisie) { note.className = 'valnote warn'; note.textContent = 'Chiffres non lus : tapez-les en vous aidant de la photo'; }
    else if (ctx.scanMode === 'arrivee' && S.etat.enCours) note.textContent = 'Au départ : ' + fmtKm(S.etat.enCours.kmDepart) + ' km';
    else note.textContent = 'Tapez les chiffres du compteur';
    $('#saisie-ok').disabled = !ctx.saisie;
  }

  rendus.saisie = () => {
    const enc = S.etat.enCours;
    const dep = ctx.scanMode === 'depart';
    $('#saisie-lbl').textContent = dep ? 'DÉPART DE ' + (ctx.choix.depart || '').toUpperCase() : 'ARRIVÉE À ' + ((enc && enc.arrivee) || '').toUpperCase();
    $('#saisie-ok').textContent = dep ? 'VALIDER LE DÉPART' : "VALIDER L'ARRIVÉE";
    majSaisie();
  };
  $('#saisie-back').onclick = () => aller('scan');

  $('#saisie-ok').onclick = async () => {
    const val = Number(ctx.saisie);
    if (!val) return;
    if (ctx.scanMode === 'depart') { demarrerTrajet(val); return; }
    const enc = S.etat.enCours;
    const km = val - enc.kmDepart;
    if (km <= 0) {
      const note = $('#saisie-note');
      note.className = 'valnote warn';
      note.textContent = 'Le compteur doit dépasser ' + fmtKm(enc.kmDepart) + ' km';
      return;
    }
    if (km > 400 && !(await confirmer('Trajet de ' + fmtKm(km) + ' km ?', 'C’est beaucoup pour un trajet entre sites. Vérifiez les chiffres du compteur.', 'C’est correct', 'Corriger'))) return;
    const motifHabituel = (S.etat.trajets.slice().reverse().find(t => t.arrivee === enc.arrivee && t.motif) || {}).motif || null;
    ctx.arrivee = { kmArrivee: val, km, motif: motifHabituel, journeeEntiere: false, arCW: false };
    aller('arrivee');
  };

  /* ---------- 5. Trajet en cours ---------- */
  rendus.enroute = () => {
    const e = S.etat.enCours;
    $('#er-lbl').textContent = 'EN ROUTE VERS ' + e.arrivee.toUpperCase();
    $('#er-dep').textContent = e.depart;
    $('#er-km').textContent = 'Départ, compteur ' + fmtKm(e.kmDepart);
    $('#er-arr').textContent = e.arrivee;
    try { Ocr.preparer(); } catch (err) {}
  };
  $('#er-scan').onclick = () => ouvrirScan('arrivee');
  $('#er-taper').onclick = () => { ctx.scanMode = 'arrivee'; ouvrirSaisie('', false); };
  $('#er-cancel').onclick = async () => {
    if (!(await confirmer('Annuler ce trajet ?', 'Le trajet en cours sera supprimé. Rien ne sera ajouté à la feuille.', 'Oui, annuler', 'Non'))) return;
    S.etat.enCours = null; S.sauver(); ctx.arrivee = null;
    aller('trajets', true);
    toast('Trajet annulé.');
  };

  /* ---------- 8. Bien arrivé ---------- */
  function construireMotifs(el, petit, onChoix) {
    el.innerHTML = S.MOTIFS.map(m => '<button type="button" aria-pressed="false" data-m="' + m.id + '">' + svg(m.icone) + m.id + '</button>').join('');
    el.addEventListener('click', e => { const b = e.target.closest('button'); if (b) onChoix(b.dataset.m); });
  }
  function marquerMotif(el, motif) { $$('button', el).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === motif))); }

  construireMotifs($('[data-motifs=arrivee]'), false, m => { ctx.arrivee.motif = m; marquerMotif($('[data-motifs=arrivee]'), m); });

  rendus.arrivee = () => {
    const e = S.etat.enCours, a = ctx.arrivee;
    $('#ar-lbl').textContent = 'ARRIVÉE À ' + e.arrivee.toUpperCase();
    $('#ar-kms').textContent = fmtKm(e.kmDepart) + ' → ' + fmtKm(a.kmArrivee);
    $('#ar-km').textContent = fmtKm(a.km);
    marquerMotif($('[data-motifs=arrivee]'), a.motif);
    const cw = S.estCW(e.depart) || S.estCW(e.arrivee);
    $('#ar-cw').hidden = !cw;
    $('#ar-journee').checked = a.journeeEntiere; $('#ar-arcw').checked = a.arCW;
  };
  $('#ar-journee').onchange = e => { ctx.arrivee.journeeEntiere = e.target.checked; };
  $('#ar-arcw').onchange = e => { ctx.arrivee.arCW = e.target.checked; };

  $('#ar-save').onclick = () => {
    const e = S.etat.enCours, a = ctx.arrivee;
    if (!a.motif) { toast('Choisissez le motif du déplacement.'); return; }
    const cw = S.estCW(e.depart) || S.estCW(e.arrivee);
    S.ajouterTrajet({
      date: e.date || S.aujourdhui(), heure: (e.debut || '').slice(11, 16),
      depart: e.depart, arrivee: e.arrivee, intermediaire: '',
      kmDepart: e.kmDepart, kmArrivee: a.kmArrivee, km: a.km, motif: a.motif,
      journeeEntiere: cw && a.journeeEntiere, arCW: cw && a.arCW
    });
    S.etat.dernierKm = a.kmArrivee;
    S.etat.dernierLieu = e.arrivee;
    S.etat.enCours = null;
    S.sauver();
    ctx.arrivee = null;
    ctx.choix = { depart: e.arrivee, arrivee: e.depart };   // le retour est déjà prêt
    ctx.feuilleMois = S.cleMois(e.date || S.aujourdhui());
    aller('feuille', true);
    toast('Trajet enregistré : ' + fmtKm(a.km) + ' km.');
  };

  /* ---------- 9. Feuille du mois ---------- */
  function decalerMois(cle, n) {
    const [y, m] = cle.split('-').map(Number);
    const d = new Date(y, m - 1 + n, 1);
    return S.cleMois(S.iso(d));
  }
  $('#fe-prev').onclick = () => { ctx.feuilleMois = decalerMois(ctx.feuilleMois, -1); rendus.feuille(); };
  $('#fe-next').onclick = () => { ctx.feuilleMois = decalerMois(ctx.feuilleMois, 1); rendus.feuille(); };

  rendus.feuille = () => {
    const cle = ctx.feuilleMois;
    const liste = S.trajetsDuMois(cle);
    const total = liste.reduce((a, t) => a + (Number(t.km) || 0), 0);
    $('#fe-mois').textContent = Export.libelleMois(cle).toUpperCase();
    $('#fe-km').textContent = fmtKm(total);
    const nomMois = c => Export.libelleMois(c).split(' ')[0];
    $('#fe-prev-lbl').textContent = nomMois(decalerMois(cle, -1));
    $('#fe-next-lbl').textContent = nomMois(decalerMois(cle, 1));
    $('#fe-prev').setAttribute('aria-label', 'Mois précédent : ' + Export.libelleMois(decalerMois(cle, -1)));
    $('#fe-next').setAttribute('aria-label', 'Mois suivant : ' + Export.libelleMois(decalerMois(cle, 1)));
    $('#fe-next').style.visibility = cle >= S.cleMois(S.aujourdhui()) ? 'hidden' : 'visible';
    const box = $('#fe-liste');
    box.innerHTML = '';
    if (!liste.length) {
      box.innerHTML = '<p class="vide">Aucun trajet ce mois-ci.<br>Démarrez un trajet ou ajoutez un trajet oublié.</p>';
    }
    liste.forEach((t, i) => {
      const dt = new Date(t.date + 'T12:00:00');
      const row = document.createElement('div');
      row.className = 'row';
      if (i === liste.length - 1) row.style.borderBottom = '0';
      const d = document.createElement('span'); d.className = 'd'; d.textContent = JOURS[dt.getDay()] + ' ' + dt.getDate();
      const tt = document.createElement('span'); tt.className = 't'; tt.textContent = t.depart + ' → ' + t.arrivee;
      const sm = document.createElement('small');
      sm.textContent = [t.motif, t.journeeEntiere ? 'journée entière' : '', t.arCW ? 'A/R CW' : ''].filter(Boolean).join(', ');
      tt.appendChild(sm);
      const k = document.createElement('span'); k.className = 'k'; k.textContent = fmtKm(t.km) + ' km';
      const x = document.createElement('button'); x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', 'Supprimer ce trajet');
      x.onclick = async () => {
        if (await confirmer('Supprimer ce trajet ?', t.depart + ' → ' + t.arrivee + ', ' + fmtKm(t.km) + ' km.', 'Supprimer', 'Garder')) {
          S.supprimerTrajet(t.id); rendus.feuille(); toast('Trajet supprimé.');
        }
      };
      row.append(d, tt, k, x);
      box.appendChild(row);
    });
    if (liste.length) {
      const p = document.createElement('span'); p.className = 'pied';
      p.textContent = liste.length + (liste.length > 1 ? ' trajets' : ' trajet') + ' ce mois-ci.' +
        (liste.length > Export.LIGNES ? ' La feuille officielle a ' + Export.LIGNES + ' lignes : l’export sera fait en ' + Math.ceil(liste.length / Export.LIGNES) + ' fichiers.' : '');
      box.appendChild(p);
    }
    $('#fe-export').disabled = !liste.length;
    $('#fe-save').disabled = !liste.length;
  };

  const PARTAGE = Export.peutPartager();
  const LIB_EXPORT = PARTAGE ? 'PARTAGER LA FEUILLE' : 'TÉLÉCHARGER LA FEUILLE';
  $('#fe-export span').textContent = LIB_EXPORT;
  $('#fe-export use').setAttribute('href', PARTAGE ? '#i-share' : '#i-down');
  $('#fe-save').hidden = !PARTAGE;   // sans menu Partager, le bouton principal télécharge déjà

  async function exporter(mode) {
    const p = S.etat.profil;
    if (!p.nom.trim() && !p.prenom.trim()) {
      if (await confirmer('Compléter vos paramètres ?', 'Votre nom n’est pas encore renseigné. Il doit figurer sur la feuille.', 'Compléter', 'Continuer quand même')) { aller('parametres'); return; }
    }
    const btn = $('#fe-export'), lib = $('#fe-export span');
    btn.disabled = true; $('#fe-save').disabled = true; lib.textContent = 'PRÉPARATION…';
    try {
      const r = await Export.exporterMois(p, ctx.feuilleMois, S.trajetsDuMois(ctx.feuilleMois), mode);
      const plusieurs = r.parties > 1 ? r.parties + ' fichiers' : 'Feuille';
      if (r.resultat === 'partage') toast(plusieurs + (r.parties > 1 ? ' partagés.' : ' partagée.'));
      else if (r.resultat === 'enregistre') toast(plusieurs + (r.parties > 1 ? ' enregistrés.' : ' enregistrée.'));
    } catch (e) {
      toast('La feuille n’a pas pu être préparée. Réessayez.');
    } finally {
      btn.disabled = false; $('#fe-save').disabled = false; lib.textContent = LIB_EXPORT;
      rendus.feuille();
    }
  }
  $('#fe-export').onclick = () => exporter('partager');
  $('#fe-save').onclick = () => exporter('enregistrer');

  /* ---------- 10. Trajet oublié ---------- */
  function remplirSelect(el, valeur) {
    el.innerHTML = S.SITES.map(s => '<option>' + s + '</option>').join('');
    el.value = valeur;
  }
  construireMotifs($('[data-motifs=oublie]'), true, m => { ctx.oublie.motif = m; marquerMotif($('[data-motifs=oublie]'), m); });
  construirePad($('[data-pad=oublie]'), k => { ctx.oublie.km = appliquerTouche(ctx.oublie.km, k, 4); $('#ob-val').textContent = ctx.oublie.km; });

  rendus.oublie = () => {
    const e = S.etat;
    ctx.oublie = { km: '', motif: null };
    const d = $('#ob-date');
    d.value = S.aujourdhui(); d.max = S.aujourdhui();
    const dep = e.profil.site || e.dernierLieu || S.SITES[1];
    remplirSelect($('#ob-dep'), dep);
    remplirSelect($('#ob-arr'), S.SITES.find(s => s !== dep));
    $('#ob-val').textContent = '';
    marquerMotif($('[data-motifs=oublie]'), null);
  };

  $('#ob-ok').onclick = () => {
    const o = ctx.oublie;
    const dep = $('#ob-dep').value, arr = $('#ob-arr').value, date = $('#ob-date').value;
    if (!date) { toast('Choisissez la date.'); return; }
    if (dep === arr) { toast('Le départ et la destination sont identiques.'); return; }
    if (!o.motif) { toast('Choisissez le motif.'); return; }
    if (!Number(o.km)) { toast('Tapez la distance parcourue.'); return; }
    S.ajouterTrajet({ date, heure: '', depart: dep, arrivee: arr, intermediaire: '', kmDepart: null, kmArrivee: null,
      km: Number(o.km), motif: o.motif, journeeEntiere: false, arCW: false });
    ctx.feuilleMois = S.cleMois(date);
    aller('feuille', true);
    toast('Trajet ajouté : ' + o.km + ' km.');
  };

  /* ---------- 11. Paramètres ---------- */
  const CHAMPS = { prenom: 'p-prenom', nom: 'p-nom', service: 'p-service', site: 'p-site', adresse: 'p-adresse', telPro: 'p-telpro', telPerso: 'p-telperso' };
  $('#p-site').innerHTML = '<option value="">Choisir…</option>' + S.SITES.map(s => '<option>' + s + '</option>').join('');

  rendus.parametres = () => {
    Object.entries(CHAMPS).forEach(([k, id]) => { $('#' + id).value = S.etat.profil[k] || ''; });
  };
  function enregistrerParametres() {
    Object.entries(CHAMPS).forEach(([k, id]) => { S.etat.profil[k] = $('#' + id).value.trim(); });
    if (!S.sauver()) { toast('Enregistrement impossible : la mémoire du navigateur est bloquée.'); return; }
    aller('garde', true);
    toast('Paramètres enregistrés.');
  }
  $('#p-save').onclick = enregistrerParametres;
  $('#form-param').onsubmit = e => { e.preventDefault(); enregistrerParametres(); };
  $('#p-reset').onclick = async () => {
    if (await confirmer('Effacer tous vos trajets ?', 'Tous les trajets enregistrés sur ce téléphone seront supprimés. Vos paramètres sont conservés.', 'Tout effacer', 'Annuler')) {
      S.toutEffacer(); toast('Trajets effacés.');
    }
  };

  /* ---------- Démarrage ---------- */
  if (!S.stockageOk) setTimeout(() => toast('Attention : la mémoire du navigateur est bloquée, rien ne sera gardé.'), 600);
  const depart = (location.hash || '').slice(1);
  aller(['feuille', 'parametres', 'oublie', 'trajets', 'enroute'].includes(depart) ? depart : 'garde', true);

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
