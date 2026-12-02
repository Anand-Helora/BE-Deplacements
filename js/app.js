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
    mode: 'depart',           // saisie du compteur : 'depart' | 'arrivee'
    saisie: '',               // chiffres tapés
    arrivee: null,            // { kmArrivee, km, motif, journeeEntiere, arCW }
    feuilleMois: S.cleMois(S.aujourdhui()),
    oublie: { km: '', motif: null },
    edition: null             // id du trajet modifié depuis la feuille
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
    const rm = rappelMois();
    $('#garde-mois').hidden = !rm;
    if (rm) $('#garde-mois-txt').textContent = rm.texte;
    const enc = S.etat.enCours;
    $('#garde-go').textContent = enc ? 'REPRENDRE LE TRAJET' : 'DÉMARRER';
    $('#garde-rappel').hidden = !enc;
    if (enc) {
      const dt = new Date(enc.date + 'T12:00:00');
      const quand = enc.date === S.aujourdhui() ? '' : ', parti ' + JOURS_LONG[dt.getDay()].toLowerCase() + ' ' + dt.getDate();
      $('#garde-rappel-txt').textContent = 'Trajet en cours vers ' + enc.arrivee + quand + '. Saisissez l’arrivée.';
    }
  };
  $('#garde-rappel').onclick = () => ouvrirSaisie('arrivee');

  /* Rappel d'envoi : les 4 derniers jours du mois, puis les 10 premiers jours du mois suivant
     tant que la feuille précédente n'a pas été envoyée (ou a changé depuis l'envoi). */
  function signature(cle) {
    const l = S.trajetsDuMois(cle);
    return l.length + ':' + l.reduce((a, t) => a + (Number(t.km) || 0), 0);
  }
  function feuilleEnvoyee(cle) {
    const e = (S.etat.envois || {})[cle];
    return !!e && e.sig === signature(cle);
  }
  function rappelMois() {
    const auj = new Date(S.aujourdhui() + 'T12:00:00');
    const cle = S.cleMois(S.aujourdhui());
    const dernier = new Date(auj.getFullYear(), auj.getMonth() + 1, 0).getDate();
    const reste = dernier - auj.getDate();
    const nomMois = c => Export.libelleMois(c).split(' ')[0];
    if (reste <= 3 && S.trajetsDuMois(cle).length && !feuilleEnvoyee(cle)) {
      const quand = reste === 0 ? 'Dernier jour du mois' : reste === 1 ? 'Le mois se termine demain' : 'Plus que ' + reste + ' jours avant la fin du mois';
      return { cle, texte: quand + ' : pensez à envoyer la feuille de ' + nomMois(cle) + '.' };
    }
    const prec = decalerMois(cle, -1);
    if (auj.getDate() <= 10 && S.trajetsDuMois(prec).length && !feuilleEnvoyee(prec)) {
      const deja = (S.etat.envois || {})[prec];
      return { cle: prec, texte: deja ? 'La feuille de ' + nomMois(prec) + ' a changé depuis son envoi. Renvoyez-la.'
                                       : 'La feuille de ' + nomMois(prec) + ' n’a pas encore été envoyée.' };
    }
    return null;
  }
  $('#garde-mois').onclick = () => { const r = rappelMois(); if (r) { ctx.feuilleMois = r.cle; aller('feuille'); } };
  $('#garde-go').onclick = () => aller(S.etat.enCours ? 'enroute' : 'trajets');

  /* ---------- 2. Mes trajets ---------- */
  function construireRoue(el, cle) {
    el.innerHTML = '<div class="sp"></div>' + S.LIEUX.map(s => '<div class="it" data-site="' + s + '">' + s + '</div>').join('') + '<div class="sp"></div>';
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
  function indexRoue(el) { return Math.max(0, Math.min(S.LIEUX.length - 1, Math.round(el.scrollTop / hauteurItem(el)))); }
  function marquerRoue(el) { const i = indexRoue(el); $$('.it', el).forEach((it, k) => it.classList.toggle('on', k === i)); }
  function lireRoue(el, cle) { ctx.choix[cle] = S.LIEUX[indexRoue(el)]; marquerRoue(el); }
  function placerRoue(el, site, doux) {
    const i = Math.max(0, S.LIEUX.indexOf(site));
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
    const dep = ctx.choix.depart || e.dernierLieu || e.profil.site || 'Jolimont';
    const arr = ctx.choix.arrivee && ctx.choix.arrivee !== dep ? ctx.choix.arrivee : S.SITES.find(s => s !== dep);
    ctx.choix.depart = dep; ctx.choix.arrivee = arr;
    requestAnimationFrame(() => { placerRoue($('#wheel-dep'), dep); placerRoue($('#wheel-arr'), arr); });

  };

  function verifierChoix() {
    lireRoue($('#wheel-dep'), 'depart');
    lireRoue($('#wheel-arr'), 'arrivee');
    if (ctx.choix.depart === ctx.choix.arrivee) { toast('Le départ et la destination sont identiques.'); return false; }
    return true;
  }

  $('#tr-go').onclick = () => { if (verifierChoix()) ouvrirSaisie('depart'); };

  function demarrerTrajet(kmDepart) {
    const d = new Date();
    S.etat.enCours = {
      depart: ctx.choix.depart, arrivee: ctx.choix.arrivee, kmDepart: Number(kmDepart),
      debut: d.toISOString(), date: S.iso(d)
    };
    S.sauver();
    aller('enroute');
  }

  /* ---------- 3/4. Taper le kilométrage (départ ou arrivée) ---------- */
  function ouvrirSaisie(mode) {
    ctx.mode = mode; ctx.saisie = '';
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
    majSaisie();
  });

  function majSaisie() {
    $('#saisie-val').textContent = ctx.saisie ? fmtKm(ctx.saisie) : '';
    const note = $('#saisie-note');
    note.className = 'valnote';
    const enc = S.etat.enCours;
    if (ctx.mode === 'arrivee' && enc) {
      const dist = Number(ctx.saisie) - enc.kmDepart;
      if (ctx.saisie && dist > 0) note.innerHTML = svg('i-check') + 'Distance : ' + fmtKm(dist) + ' km';
      else note.textContent = 'Au départ : ' + fmtKm(enc.kmDepart) + ' km';
    } else {
      note.textContent = 'Tapez le kilométrage affiché au compteur';
    }
    $('#saisie-ok').disabled = !ctx.saisie;
  }

  rendus.saisie = () => {
    const enc = S.etat.enCours;
    const dep = ctx.mode !== 'arrivee';
    $('#saisie-lbl').textContent = dep ? 'DÉPART DE ' + (ctx.choix.depart || '').toUpperCase() : 'ARRIVÉE À ' + ((enc && enc.arrivee) || '').toUpperCase();
    $('#saisie-ok').textContent = dep ? 'VALIDER LE DÉPART' : "VALIDER L'ARRIVÉE";
    majSaisie();
  };
  $('#saisie-back').onclick = () => aller(ctx.mode === 'arrivee' ? 'enroute' : 'trajets');

  $('#saisie-ok').onclick = async () => {
    const val = Number(ctx.saisie);
    if (!val) return;
    if (ctx.mode !== 'arrivee') {
      // Départ : on compare au dernier relevé seulement après la saisie (pas d'ancrage)
      const dk = S.etat.dernierKm;
      if (dk != null && val < dk) {
        const autre = await confirmer('Compteur plus bas que le dernier relevé',
          'Votre dernier relevé était de ' + fmtKm(dk) + ' km. Avez-vous changé de voiture ?', 'Oui, autre voiture', 'Corriger');
        if (!autre) return;
      }
      demarrerTrajet(val);
      if (dk != null && val > dk) toast(fmtKm(val - dk) + ' km parcourus depuis votre dernier trajet (non comptés).');
      return;
    }
    const enc = S.etat.enCours;
    const km = val - enc.kmDepart;
    if (km <= 0) {
      const note = $('#saisie-note');
      note.className = 'valnote warn';
      note.textContent = 'Le compteur doit dépasser ' + fmtKm(enc.kmDepart) + ' km';
      return;
    }
    if (km > 300 && !(await confirmer('Trajet de ' + fmtKm(km) + ' km ?', 'C’est beaucoup pour un trajet entre sites. Vérifiez les chiffres du compteur.', 'C’est correct', 'Corriger'))) return;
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
  };
  $('#er-arrive').onclick = () => ouvrirSaisie('arrivee');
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
      row.className = 'row edit';
      row.setAttribute('role', 'button'); row.tabIndex = 0;
      row.setAttribute('aria-label', 'Modifier le trajet ' + t.depart + ' vers ' + t.arrivee);
      row.onclick = ev => { if (!ev.target.closest('.x')) { ctx.edition = t.id; aller('oublie'); } };
      row.onkeydown = ev => { if (ev.key === 'Enter') row.onclick(ev); };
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
        (feuilleEnvoyee(cle) ? ' Envoyée le ' + new Date(S.etat.envois[cle].le + 'T12:00:00').toLocaleDateString('fr-BE', { day: 'numeric', month: 'long' }) + '.' : '') +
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
      if (r.resultat === 'partage' || r.resultat === 'enregistre') {
        S.etat.envois = S.etat.envois || {};
        S.etat.envois[ctx.feuilleMois] = { le: S.aujourdhui(), sig: signature(ctx.feuilleMois) };
        S.sauver();
      }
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
    el.innerHTML = S.LIEUX.map(s => '<option>' + s + '</option>').join('');
    el.value = valeur;
  }
  construireMotifs($('[data-motifs=oublie]'), true, m => { ctx.oublie.motif = m; marquerMotif($('[data-motifs=oublie]'), m); });
  construirePad($('[data-pad=oublie]'), k => { ctx.oublie.km = appliquerTouche(ctx.oublie.km, k, 4); $('#ob-val').textContent = ctx.oublie.km; });

  $('[data-go=oublie]').addEventListener('click', () => { ctx.edition = null; }, true);

  rendus.oublie = () => {
    const e = S.etat;
    const t = ctx.edition && e.trajets.find(x => x.id === ctx.edition);
    if (!t) ctx.edition = null;
    ctx.oublie = t ? { km: String(t.km || ''), motif: t.motif } : { km: '', motif: null };
    const d = $('#ob-date');
    d.max = S.aujourdhui(); d.value = t ? t.date : S.aujourdhui();
    const dep = t ? t.depart : (e.profil.site || e.dernierLieu || 'Jolimont');
    remplirSelect($('#ob-dep'), dep);
    remplirSelect($('#ob-arr'), t ? t.arrivee : S.SITES.find(s => s !== dep));
    $('#ob-val').textContent = ctx.oublie.km;
    marquerMotif($('[data-motifs=oublie]'), ctx.oublie.motif);
    $('#ob-titre').textContent = t ? 'Modifier le trajet' : 'Trajet oublié';
    $('#ob-ok').textContent = t ? 'ENREGISTRER' : 'AJOUTER À LA FEUILLE';
  };

  $('#ob-ok').onclick = () => {
    const o = ctx.oublie;
    const dep = $('#ob-dep').value, arr = $('#ob-arr').value, date = $('#ob-date').value;
    if (!date) { toast('Choisissez la date.'); return; }
    if (dep === arr) { toast('Le départ et la destination sont identiques.'); return; }
    if (!o.motif) { toast('Choisissez le motif.'); return; }
    if (!Number(o.km)) { toast('Tapez la distance parcourue.'); return; }
    const t = ctx.edition && S.etat.trajets.find(x => x.id === ctx.edition);
    if (t) {
      const cw = S.estCW(dep) || S.estCW(arr);
      Object.assign(t, { date, depart: dep, arrivee: arr, km: Number(o.km), motif: o.motif,
        journeeEntiere: cw && t.journeeEntiere, arCW: cw && t.arCW });
      S.etat.trajets.sort((a, b) => (a.date + (a.heure || '')).localeCompare(b.date + (b.heure || '')));
      S.sauver();
    } else {
      S.ajouterTrajet({ date, heure: '', depart: dep, arrivee: arr, intermediaire: '', kmDepart: null, kmArrivee: null,
        km: Number(o.km), motif: o.motif, journeeEntiere: false, arCW: false });
    }
    ctx.edition = null;
    ctx.feuilleMois = S.cleMois(date);
    aller('feuille', true);
    toast(t ? 'Trajet modifié.' : 'Trajet ajouté : ' + o.km + ' km.');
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

  $('#p-voiture').onclick = async () => {
    if (await confirmer('Vous avez changé de voiture ?', 'Le dernier relevé du compteur sera oublié. Vos trajets restent sur la feuille.', 'Oui', 'Annuler')) {
      S.etat.dernierKm = null; S.sauver(); toast('C’est noté. Tapez le compteur de la nouvelle voiture au prochain départ.');
    }
  };

  /* ---------- Démarrage ---------- */
  // Hauteur réellement visible : sur certains Android, 100 % inclut la zone
  // cachée sous la barre de navigation et les boutons du bas disparaissent.
  const appEl = document.getElementById('app');
  function ajusterHauteur() {
    const a = document.activeElement;
    if (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return; // clavier ouvert : on ne bouge pas
    const h = Math.round((window.visualViewport && window.visualViewport.height) || window.innerHeight);
    if (h > 300) appEl.style.height = h + 'px';
  }
  ajusterHauteur();
  window.addEventListener('resize', ajusterHauteur);
  window.addEventListener('orientationchange', () => setTimeout(ajusterHauteur, 300));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', ajusterHauteur);
  document.addEventListener('focusout', () => setTimeout(ajusterHauteur, 300));
  window.addEventListener('pageshow', ajusterHauteur);

  if (!S.stockageOk) setTimeout(() => toast('Attention : la mémoire du navigateur est bloquée, rien ne sera gardé.'), 600);
  const depart = (location.hash || '').slice(1);
  aller(['feuille', 'parametres', 'oublie', 'trajets', 'enroute'].includes(depart) ? depart : 'garde', true);

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
