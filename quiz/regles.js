// Règles du quiz : tirage, chrono, horaire. Aucun accès à Discord ni à la base, pour pouvoir les tester.
require('../pronos/regles'); // met le bot à l'heure de Paris

function melanger(liste) {
  const l = [...liste];
  for (let i = l.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [l[i], l[j]] = [l[j], l[i]];
  }
  return l;
}

// Questions du jour, au hasard : d'abord celles jamais posées, puis les plus anciennes.
// dernierJour : Map question -> 'AAAA-MM-JJ' de la dernière fois.
function tirer(questions, dernierJour, nombre) {
  const uniques = [...new Map(questions.map((q) => [q.question.trim().toLowerCase(), q])).values()];
  const jour = (q) => dernierJour.get(q.question) ?? '';
  return melanger(uniques)
    .sort((a, b) => jour(a).localeCompare(jour(b)))
    .slice(0, nombre);
}

// Numéro (à partir de 0) de la question à ouvrir, ou null si le joueur a fini.
// reponses : ses lignes pour ce quiz, dans l'ordre. Fenêtre fermée sans répondre : la même question revient avec le
// chrono déjà entamé, et elle est perdue une fois le temps écoulé.
function prochaineQuestion(reponses, total, maintenant, limite) {
  const derniere = reponses.at(-1);
  if (derniere && derniere.choix === null && maintenant - derniere.ouverte_ms < limite) return derniere.numero;
  return reponses.length < total ? reponses.length : null;
}

// 'AAAA-MM-JJ' si l'heure du quiz est passée aujourd'hui, sinon null.
const jourDuQuiz = (date, heure) => (date.getHours() >= heure ? date.toLocaleDateString('sv-SE') : null);

// Prochain passage à l'heure du quiz (+1 s de marge).
function prochainQuiz(date, heure) {
  const d = new Date(date);
  d.setHours(heure, 0, 1, 0);
  if (d <= date) d.setDate(d.getDate() + 1);
  return d;
}

module.exports = { melanger, tirer, prochaineQuestion, jourDuQuiz, prochainQuiz };
