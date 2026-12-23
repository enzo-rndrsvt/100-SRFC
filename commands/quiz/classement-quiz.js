const { commandeClassement } = require('../../lib/classement');
const db = require('../../lib/db');

module.exports = commandeClassement({
  nom: 'classement-quiz',
  description: 'Classement du quiz de la saison',
  titre: '🧠 Classement du quiz',
  scores: db.classementQuiz,
});
