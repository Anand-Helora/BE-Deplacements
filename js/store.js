/* Données de l'appli, gardées dans la mémoire du téléphone (localStorage). */
(function () {
  const CLE = 'be-deplacements.v1';

  const SITES = ['La Régie', 'Jolimont', 'Lobbes', 'Nivelles', 'Tubize', 'Constantinople', 'Kennedy', 'Warquignies'];
  // Lieux proposés au départ et à l'arrivée : le domicile en plus des sites
  const LIEUX = ['Domicile'].concat(SITES);
  const SITES_CW = ['Constantinople', 'Warquignies'];
  const MOTIFS = [
    { id: 'Réunion', icone: 'm-reunion' },
    { id: 'Relevé', icone: 'm-releve' },
    { id: 'Travail', icone: 'm-travail' }
  ];

  const vide = () => ({
    profil: { prenom: '', nom: '', service: '', site: '', adresse: '', telPro: '', telPerso: '' },
    trajets: [],          // {id, date:'AAAA-MM-JJ', depart, arrivee, intermediaire, kmDepart, kmArrivee, km, motif, journeeEntiere, arCW}
    enCours: null,        // {depart, arrivee, kmDepart, debut}
    dernierKm: null,
    dernierLieu: null,
    envois: {}            // 'AAAA-MM' -> {le:'AAAA-MM-JJ', sig} : feuille partagée ou enregistrée
  });

  let etat = vide();
  let stockageOk = true;

  function charger() {
    try {
      const brut = localStorage.getItem(CLE);
      if (brut) {
        const lu = JSON.parse(brut);
        etat = Object.assign(vide(), lu);
        etat.profil = Object.assign(vide().profil, lu.profil || {});
        if (!Array.isArray(etat.trajets)) etat.trajets = [];
      }
    } catch (e) {
      stockageOk = false;
    }
    // Demande au navigateur de ne pas effacer les données (Android, Chrome…)
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
  }

  function sauver() {
    try {
      localStorage.setItem(CLE, JSON.stringify(etat));
      return true;
    } catch (e) {
      stockageOk = false;
      return false;
    }
  }

  // Dates en heure locale, au format AAAA-MM-JJ
  function aujourdhui() {
    const d = new Date();
    return iso(d);
  }
  function iso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function cleMois(dateIso) { return dateIso.slice(0, 7); }

  function trajetsDuMois(cle) {
    return etat.trajets
      .filter(t => cleMois(t.date) === cle)
      .sort((a, b) => (a.date + (a.heure || '')).localeCompare(b.date + (b.heure || '')));
  }

  function ajouterTrajet(t) {
    t.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    etat.trajets.push(t);
    sauver();
    return t;
  }

  function supprimerTrajet(id) {
    etat.trajets = etat.trajets.filter(t => t.id !== id);
    sauver();
  }

  function estCW(lieu) { return SITES_CW.includes(lieu); }

  charger();

  window.Store = {
    SITES, LIEUX, SITES_CW, MOTIFS,
    get etat() { return etat; },
    get stockageOk() { return stockageOk; },
    sauver, aujourdhui, iso, cleMois, trajetsDuMois, ajouterTrajet, supprimerTrajet, estCW,
    toutEffacer() { const p = etat.profil; etat = vide(); etat.profil = p; sauver(); }
  };
})();
