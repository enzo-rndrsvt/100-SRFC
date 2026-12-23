// Lancer : npm test
const test = require('node:test');
const assert = require('node:assert');
const { tirer, prochaineQuestion, jourDuQuiz, prochainQuiz } = require('../quiz/regles');

const q = (question) => ({ question });

test('tirage : sans doublon, jamais posées d\'abord, puis les plus anciennes', () => {
  const questions = [q('a'), q('b'), q('A '), q('c'), q('d')];
  const vues = new Map([['b', '2026-12-01'], ['c', '2026-12-02'], ['d', '2026-12-03']]);
  const noms = tirer(questions, vues, 3).map((x) => x.question.trim().toLowerCase());
  assert.deepStrictEqual(noms, ['a', 'b', 'c']);
  assert.strictEqual(tirer(questions, new Map(), 10).length, 4);
});

test('question suivante : chrono entamé, temps écoulé, fin', () => {
  const r = (numero, choix, ouverte_ms) => ({ numero, choix, ouverte_ms });
  assert.strictEqual(prochaineQuestion([], 2, 0, 20_000), 0);
  assert.strictEqual(prochaineQuestion([r(0, null, 1000)], 2, 5000, 20_000), 0); // fenêtre fermée : même question
  assert.strictEqual(prochaineQuestion([r(0, null, 1000)], 2, 21_000, 20_000), 1); // trop tard : perdue
  assert.strictEqual(prochaineQuestion([r(0, 3, 1000)], 2, 5000, 20_000), 1);
  assert.strictEqual(prochaineQuestion([r(0, 3, 1000), r(1, 0, 9000)], 2, 9500, 20_000), null);
});

test('horaire : 19h à Paris, été comme hiver', () => {
  assert.strictEqual(jourDuQuiz(new Date('2026-12-22T17:59:59Z'), 19), null);
  assert.strictEqual(jourDuQuiz(new Date('2026-12-22T18:00:00Z'), 19), '2026-12-22');
  assert.strictEqual(jourDuQuiz(new Date('2026-07-22T17:00:00Z'), 19), '2026-07-22');
  assert.strictEqual(prochainQuiz(new Date('2026-12-22T10:00:00Z'), 19).toISOString(), '2026-12-22T18:00:01.000Z');
  assert.strictEqual(prochainQuiz(new Date('2026-12-22T18:00:01Z'), 19).toISOString(), '2026-12-23T18:00:01.000Z');
  assert.strictEqual(prochainQuiz(new Date('2027-03-27T20:00:00Z'), 19).toISOString(), '2027-03-28T17:00:01.000Z'); // changement d'heure
});
