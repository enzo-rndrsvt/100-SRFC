// Règles du jeu : points, classement, saison. Aucun accès à Discord ni à la base, pour pouvoir les tester.

// Les admins saisissent les dates en heure de Paris, quel que soit le fuseau du serveur qui fait tourner le bot.
process.env.TZ = 'Europe/Paris';

// prono et score : { dom, ext }. Renvoie la ligne du barème gagnée, ou null si c'est raté.
function verdict(prono, score) {
  const ecartProno = prono.dom - prono.ext;
  const ecartScore = score.dom - score.ext;
  if (prono.dom === score.dom && prono.ext === score.ext) return 'scoreExact';
  if (ecartProno === ecartScore) return 'bonEcart';
  if (Math.sign(ecartProno) === Math.sign(ecartScore)) return 'bonResultat';
  return null;
}

// bareme : config.points.
const calculerPoints = (prono, score, bareme) => bareme[verdict(prono, score)] ?? 0;

// lignes : pronos des matchs terminés { user_id, buts_dom, buts_ext, score_dom, score_ext }.
// ajustements : bonus et pénalités des admins { user_id, points }, comptés dans les points.
// Tri : points, puis nombre de scores exacts.
function classement(lignes, bareme, ajustements = []) {
  const joueurs = new Map();
  const joueur = (id) =>
    joueurs.get(id) ?? joueurs.set(id, { userId: id, points: 0, exacts: 0, pronos: 0, ajustement: 0 }).get(id);
  for (const l of lignes) {
    const j = joueur(l.user_id);
    const prono = { dom: l.buts_dom, ext: l.buts_ext };
    const score = { dom: l.score_dom, ext: l.score_ext };
    j.points += calculerPoints(prono, score, bareme);
    if (prono.dom === score.dom && prono.ext === score.ext) j.exacts += 1;
    j.pronos += 1;
  }
  for (const a of ajustements) {
    const j = joueur(a.user_id);
    j.points += a.points;
    j.ajustement += a.points;
  }
  return [...joueurs.values()].sort((a, b) => b.points - a.points || b.exacts - a.exacts);
}

// Une saison va de juillet à juin : '2026-2027'.
function saisonDe(date) {
  const debut = date.getUTCMonth() >= 6 ? date.getUTCFullYear() : date.getUTCFullYear() - 1;
  return `${debut}-${debut + 1}`;
}

// 'JJ/MM/AAAA HH:MM' en heure de Paris -> Date, ou null si invalide.
function dateParis(texte) {
  const m = texte.trim().match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/);
  if (!m) return null;
  const [j, mo, a, h, mi] = m.slice(1).map(Number);
  const date = new Date(a, mo - 1, j, h, mi);
  // Refuse les dates qui n'existent pas (31/02, 25:00...) au lieu de les décaler.
  return date.getDate() === j && date.getMonth() === mo - 1 && date.getHours() === h ? date : null;
}

module.exports = { verdict, calculerPoints, classement, saisonDe, dateParis };
