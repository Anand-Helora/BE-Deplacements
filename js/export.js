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

  async function telecharger(blob, nom) {
    const fichier = new File([blob], nom, { type: blob.type });
    // Sur téléphone : feuille de partage (Outlook, Teams, Fichiers…) si possible
    if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
      try { await navigator.share({ files: [fichier], title: nom }); return 'partage'; }
      catch (e) { if (e && e.name === 'AbortError') return 'annule'; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nom;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return 'telecharge';
  }

  async function exporterMois(profil, cleMois, trajets) {
    const parties = Math.max(1, Math.ceil(trajets.length / LIGNES));
    const resultats = [];
    for (let p = 1; p <= parties; p++) {
      const wb = await classeur();
      const ws = wb.getWorksheet(FEUILLE);
      if (!ws) throw new Error('feuille-introuvable');
      remplir(ws, profil, cleMois, trajets.slice((p - 1) * LIGNES, p * LIGNES), p, parties);
      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      resultats.push(await telecharger(blob, nomFichier(profil, cleMois, p, parties)));
    }
    return { parties, resultats };
  }

  function libelleMois(cleMois) {
    const [annee, mois] = cleMois.split('-').map(Number);
    return MOIS[mois - 1] + ' ' + annee;
  }

  window.Export = { exporterMois, libelleMois, LIGNES };
})();
