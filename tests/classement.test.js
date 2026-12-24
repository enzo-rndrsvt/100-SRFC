const test = require('node:test');
const assert = require('node:assert');
const { MessageFlagsBitField } = require('discord.js');
const db = require('../lib/db');
const classement = require('../commands/general/classement');

// Aucun accès à la base : 12 joueurs au quiz, 11 aux pronos (3 points chacun, score exact).
db.classementQuiz = async () => Array.from({ length: 12 }, (_, i) => ({ userId: `quiz${i}`, points: 12 - i }));
db.pronosTermines = async () =>
  Array.from({ length: 11 }, (_, i) => ({ user_id: `prono${i}`, buts_dom: 1, buts_ext: 0, score_dom: 1, score_ext: 0 }));
db.ajustements = async () => [];

const lire = (reponse) => ({
  titre: reponse.embeds[0].data.title,
  texte: reponse.embeds[0].data.description,
  suivant: reponse.components[0].components[1].data.custom_id,
});
const commande = async (options) => {
  let res;
  await classement.execute({ options: { getString: (n) => options[n] ?? null }, user: { id: 'moi' }, reply: (r) => (res = r) });
  return lire(res);
};
const clic = async (customId) => {
  let res;
  const message = { flags: new MessageFlagsBitField() };
  await classement.bouton({ customId, message, user: { id: 'moi' }, reply: (r) => (res = r) });
  return lire(res);
};

test('/classement : jeu obligatoire, pronos ou quiz', async () => {
  const [jeu] = classement.data.toJSON().options; // Discord refuse une option obligatoire placée après une facultative
  assert.deepEqual([jeu.name, jeu.required], ['jeu', true]);
  const pronos = await commande({ saison: '2026-2027', jeu: 'pronos' });
  assert.equal(pronos.titre, '🏆 Classement des pronos 2026-2027');
  assert.match(pronos.texte, /<@prono0>/);
  const quiz = await commande({ saison: '2026-2027', jeu: 'quiz' });
  assert.equal(quiz.titre, '🧠 Classement du quiz 2026-2027');
  assert.match(quiz.texte, /🥇 <@quiz0> : \*\*12 pts\*\*/);
});

test('/classement : les pages restent dans le même jeu', async () => {
  const { suivant } = await commande({ saison: '2026-2027', jeu: 'quiz' });
  const page2 = await clic(suivant);
  assert.equal(page2.titre, '🧠 Classement du quiz 2026-2027');
  assert.match(page2.texte, /^11\. <@quiz10>/);
  // Bouton d'un ancien message, sans jeu dans l'id : les pronos.
  assert.match((await clic('classement:2026-2027:1')).titre, /pronos/);
});
