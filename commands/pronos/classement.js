const config = require('../../config.json');
const { commandeClassement } = require('../../lib/classement');
const db = require('../../lib/db');
const { classement } = require('../../pronos/regles');

// Le détail (scores exacts, bonus...) est dans /mes-pronos.
module.exports = commandeClassement({
  nom: 'classement',
  description: 'Classement des pronos de la saison',
  titre: '🏆 Classement',
  scores: async (saison) => classement(await db.pronosTermines(saison), config.points, await db.ajustements(saison)),
});
