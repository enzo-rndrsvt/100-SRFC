const { test, mock } = require('node:test');
const assert = require('node:assert');
const db = require('../lib/db');
const espn = require('../lib/espn');

// Ni base, ni ESPN, ni Discord : un match à 21h un jour de janvier, le bot démarre à midi et tourne 24 h.
const MIDI = Date.parse('2027-01-10T12:00:00+01:00');
const h = (n) => new Date(MIDI + n * 3600_000);
mock.timers.enable({ apis: ['Date', 'setTimeout'], now: MIDI });
process.env.SALON_PRONOS_ID = 'salon';
delete process.env.SALON_ERREURS_ID;
mock.method(console, 'error', () => {});

let matchs, appels, envois, panne;
Object.assign(db, {
  upsertEspn: async (m) => Object.assign(matchs.find((x) => x.espn_id === m.espnId), { date: m.date, score_dom: m.scoreDom, score_ext: 0 }),
  prochainMatch: async (t) => matchs.filter((m) => m.date > t).sort((a, b) => a.date - b.date)[0],
  aFermer: async (t) => matchs.filter((m) => m.message_id && !m.ferme && m.date <= t),
  aMettreAJour: async () => matchs.filter((m) => m.message_id && !m.ferme && +m.date !== +m.date_publiee),
  aRecapituler: async () => matchs.filter((m) => m.ferme && m.score_dom !== null && !m.recap),
  sansScore: async (de, a) => matchs.filter((m) => m.score_dom === null && m.date >= de && m.date <= a),
  pronosDuMatch: async () => [],
  setMessage: async (id, message_id) => Object.assign(matchs[id - 1], { message_id, date_publiee: matchs[id - 1].date }),
  setDatePubliee: async (id) => (matchs[id - 1].date_publiee = matchs[id - 1].date),
  setFerme: async (id) => (matchs[id - 1].ferme = true),
  setRecapEnvoye: async (id) => (matchs[id - 1].recap = true),
});
const { sync } = require('../pronos');

const client = {
  channels: { fetch: async () => ({ send: async (m) => (envois.push(m), { id: 'msg' }), messages: { fetch: async () => null } }) },
};
const heure = () => new Date().toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });

// source() : ce que répond ESPN à cet instant.
async function journee(source, heures = 24) {
  mock.timers.setTime(MIDI);
  matchs = [{ id: 1, espn_id: 'a', domicile: 'Rennes', exterieur: 'Lens', competition: 'Ligue 1', date: h(9), heure_confirmee: 1, score_dom: null, message_id: null }];
  [appels, envois, panne] = [[], [], false];
  espn.actualiser = async () => {
    appels.push(heure());
    if (panne) throw new Error('ESPN en panne');
    return { joues: [], aVenir: [{ espnId: 'a', date: h(9), scoreDom: null, ...source() }] };
  };
  await sync(client, true);
  for (let i = 0; i < heures * 12; i++) {
    mock.timers.tick(5 * 60_000);
    await sync(client);
  }
}

test('ESPN : appelé toutes les 6 h, au coup d\'envoi, puis toutes les 5 min en attendant le score', async () => {
  await journee(() => ({ scoreDom: new Date() >= h(9 + 1 + 55 / 60) ? 2 : null }), 23.5);
  assert.deepEqual(appels, ['12:00', '18:00', '21:00', '22:45', '22:50', '22:55', '04:55', '10:55']);
  assert.ok(matchs[0].recap);
});

test('ESPN : match reporté le jour même, vu au coup d\'envoi, les pronos restent ouverts', async () => {
  await journee(() => ({ date: new Date() >= h(8) ? h(72) : h(9) }), 10);
  assert.ok(!matchs[0].ferme);
  assert.match(envois.at(-1).content ?? envois.at(-1), /change d'horaire/);
});

test('ESPN en panne : nouvel essai toutes les 30 min, /admin sync appelle quand même', async () => {
  await journee(() => ({}), 0);
  panne = true;
  await sync(client, true);
  for (let i = 0; i < 12; i++) {
    mock.timers.tick(5 * 60_000);
    await sync(client);
  }
  assert.deepEqual(appels, ['12:00', '12:00', '12:30', '13:00']);
});
