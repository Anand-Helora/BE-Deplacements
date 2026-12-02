/* Remplit le formulaire Excel officiel « Déplacements professionnels » avec les trajets du mois. */
(function () {
  const MODELE = 'modele/deplacements.xlsx';
  const FEUILLE = 'Formulaire éditable';
  const PREMIERE_LIGNE = 19;
  const LIGNES = 24;                 // lignes 19 à 42 du formulaire
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

  async function classeur() {
    if (!window.ExcelJS) throw new Error('excel-indisponible');
    const rep = await fetch(MODELE, { cache: 'no-cache' });
    if (!rep.ok) throw new Error('modele-introuvable');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await rep.arrayBuffer());
    return wb;
  }

  function remplir(ws, profil, cleMois, trajets, partie, parties) {
    const [annee, mois] = cleMois.split('-').map(Number);
    const nomPrenom = [profil.nom, profil.prenom].filter(Boolean).join(' ');
    ws.getCell('D9').value = nomPrenom || null;
    ws.getCell('D10').value = profil.service || null;
    ws.getCell('D11').value = profil.site || null;
    ws.getCell('D12').value = profil.adresse || null;
    ws.getCell('J9').value = profil.telPro || null;
    ws.getCell('J10').value = profil.telPerso || null;
    ws.getCell('J11').value = String(mois).padStart(2, '0') + '-' + annee + (parties > 1 ? ' (' + partie + '/' + parties + ')' : '');

    for (let i = 0; i < LIGNES; i++) {
      const r = PREMIERE_LIGNE + i;
      const t = trajets[i];
      const cel = c => ws.getCell(c + r);
      if (!t) {
        ['A', 'B', 'C', 'D', 'E', 'F'].forEach(c => { cel(c).value = null; });
        cel('G').value = '☐'; cel('H').value = '☐';
        continue;
      }
      const [y, m, d] = t.date.split('-').map(Number);
      cel('A').value = new Date(Date.UTC(y, m - 1, d));
      cel('A').numFmt = 'dd/mm/yyyy';
      cel('B').value = t.depart;
      cel('C').value = t.intermediaire || null;
      cel('D').value = t.arrivee;
      cel('E').value = Number(t.km) || 0;
      cel('F').value = t.motif || null;
      cel('G').value = t.journeeEntiere ? '☒' : '☐';
      cel('H').value = t.arCW ? '☒' : '☐';
    }
  }

  function nomFichier(profil, cleMois, partie, parties) {
    const [annee, mois] = cleMois.split('-').map(Number);
    const qui = [profil.nom, profil.prenom].filter(Boolean).join('_').replace(/[^\p{L}\p{N}_-]+/gu, '') || 'deplacements';
    return 'Deplacements_' + qui + '_' + annee + '-' + String(mois).padStart(2, '0') + (parties > 1 ? '_partie' + partie : '') + '.xlsx';
  }

  const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  // Le téléphone sait-il partager des fichiers (menu Partager du système) ?
  function peutPartager() {
    try {
      const essai = new File([new Blob(['x'], { type: TYPE })], 'essai.xlsx', { type: TYPE });
      return !!(navigator.canShare && navigator.canShare({ files: [essai] }));
    } catch (e) { return false; }
  }

  function enregistrer(fichier) {
    const url = URL.createObjectURL(fichier);
    const a = document.createElement('a');
    a.href = url; a.download = fichier.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function fabriquer(profil, cleMois, trajets) {
    const parties = Math.max(1, Math.ceil(trajets.length / LIGNES));
    const fichiers = [];
    for (let p = 1; p <= parties; p++) {
      const wb = await classeur();
      const ws = wb.getWorksheet(FEUILLE);
      if (!ws) throw new Error('feuille-introuvable');
      remplir(ws, profil, cleMois, trajets.slice((p - 1) * LIGNES, p * LIGNES), p, parties);
      const buf = await wb.xlsx.writeBuffer();
      fichiers.push(new File([buf], nomFichier(profil, cleMois, p, parties), { type: TYPE }));
    }
    return fichiers;
  }

  // mode 'partager' : menu Partager du téléphone (Outlook, Teams, Fichiers…), sinon téléchargement
  // mode 'enregistrer' : téléchargement direct sur le téléphone
  async function exporterMois(profil, cleMois, trajets, mode = 'partager') {
    const fichiers = await fabriquer(profil, cleMois, trajets);
    if (mode === 'partager' && navigator.canShare && navigator.canShare({ files: fichiers })) {
      const total = trajets.reduce((a, t) => a + (Number(t.km) || 0), 0);
      const qui = [profil.prenom, profil.nom].filter(Boolean).join(' ');
      try {
        await navigator.share({
          files: fichiers,
          title: 'Déplacements ' + libelleMois(cleMois),
          text: 'Feuille de déplacements professionnels de ' + libelleMois(cleMois) +
                (qui ? ', ' + qui : '') + ' : ' + trajets.length + (trajets.length > 1 ? ' trajets, ' : ' trajet, ') + total + ' km.'
        });
        return { parties: fichiers.length, resultat: 'partage' };
      } catch (e) {
        if (e && e.name === 'AbortError') return { parties: fichiers.length, resultat: 'annule' };
        // partage refusé par le téléphone : on enregistre à la place
      }
    }
    fichiers.forEach(enregistrer);
    return { parties: fichiers.length, resultat: 'enregistre' };
  }

  function libelleMois(cleMois) {
    const [annee, mois] = cleMois.split('-').map(Number);
    return MOIS[mois - 1] + ' ' + annee;
  }

  window.Export = { exporterMois, libelleMois, peutPartager, LIGNES };
})();
