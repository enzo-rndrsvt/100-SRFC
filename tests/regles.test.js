// Lancer : npm test
const test = require('node:test');
const assert = require('node:assert');
const { verdict, calculerPoints, classement, saisonDe, dateParis } = require('../pronos/regles');

const bareme = { scoreExact: 3, bonEcart: 2, bonResultat: 1 };
const pts = (pd, pe, sd, se) => calculerPoints({ dom: pd, ext: pe }, { dom: sd, ext: se }, bareme);

test('points', () => {
  assert.strictEqual(pts(2, 1, 2, 1), 3); // score exact
  assert.strictEqual(pts(2, 0, 3, 1), 2); // bon écart
  assert.strictEqual(pts(1, 1, 2, 2), 2); // nul avec le même écart (0)
  assert.strictEqual(pts(1, 0, 3, 1), 1); // bon vainqueur seulement
  assert.strictEqual(pts(0, 0, 1, 1), 2); // nul trouvé
  assert.strictEqual(pts(2, 1, 1, 2), 0); // raté
  assert.strictEqual(pts(1, 1, 1, 0), 0); // nul pronostiqué, victoire au final
});

test('verdict : ligne du barème, même si deux lignes valent autant de points', () => {
  const v = (pd, pe, sd, se) => verdict({ dom: pd, ext: pe }, { dom: sd, ext: se });
  assert.deepStrictEqual([v(2, 1, 2, 1), v(2, 0, 3, 1), v(1, 0, 3, 1), v(2, 1, 1, 2)], ['scoreExact', 'bonEcart', 'bonResultat', null]);
});

test('classement : points puis scores exacts', () => {
  const l = (user_id, buts_dom, buts_ext, score_dom, score_ext) => ({ user_id, buts_dom, buts_ext, score_dom, score_ext });
  const res = classement(
    [
      l('a', 2, 1, 2, 1), // a : 3 (exact)
      l('b', 1, 0, 2, 1), // b : 2
      l('b', 0, 0, 3, 0), // b : 0 -> total 2
      l('c', 3, 0, 1, 0), // c : 1
      l('c', 1, 0, 2, 1), // c : 2 -> total 3, 0 exact
    ],
    bareme,
  );
  assert.deepStrictEqual(res.map((j) => [j.userId, j.points, j.exacts, j.pronos]), [
    ['a', 3, 1, 1],
    ['c', 3, 0, 2],
    ['b', 2, 0, 2],
  ]);
});

test('classement : bonus et pénalités comptés', () => {
  const res = classement(
    [{ user_id: 'a', buts_dom: 2, buts_ext: 1, score_dom: 2, score_ext: 1 }], // a : 3
    bareme,
    [
      { user_id: 'a', points: -2 }, // a : 1
      { user_id: 'z', points: 2 }, // z n'a aucun prono : 2
      { user_id: 'z', points: 1 }, // z : 3
    ],
  );
  assert.deepStrictEqual(res.map((j) => [j.userId, j.points, j.ajustement, j.pronos]), [
    ['z', 3, 3, 0],
    ['a', 1, -2, 1],
  ]);
});

test('saison de juillet à juin', () => {
  assert.strictEqual(saisonDe(new Date('2026-08-01T12:00Z')), '2026-2027');
  assert.strictEqual(saisonDe(new Date('2027-05-30T12:00Z')), '2026-2027');
  assert.strictEqual(saisonDe(new Date('2027-07-01T12:00Z')), '2027-2028');
});

test('date en heure de Paris', () => {
  assert.strictEqual(dateParis('02/01/2027 21:00').toISOString(), '2027-01-02T20:00:00.000Z'); // hiver : UTC+1
  assert.strictEqual(dateParis('15/08/2026 21:00').toISOString(), '2026-08-15T19:00:00.000Z'); // été : UTC+2
  assert.strictEqual(dateParis('31/02/2027 21:00'), null);
  assert.strictEqual(dateParis('demain 21h'), null);
});
