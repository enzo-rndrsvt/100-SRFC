// Base MySQL 8 (la syntaxe « AS n » des upserts n'existe pas sous MariaDB).
// Les tables sont créées au démarrage si elles n'existent pas.
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');
const { saisonDe } = require('../pronos/regles');

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  // Certificat de la base (chemin depuis la racine du projet) : chiffre la connexion. Sans lui, MySQL 8 peut refuser le mot de passe.
  ssl: process.env.DB_CA ? { ca: fs.readFileSync(path.resolve(__dirname, '..', process.env.DB_CA)) } : undefined,
  timezone: 'Z', // dates stockées en UTC
});

const lignes = async (sql, params) => (await pool.query(sql, params))[0];
const une = async (sql, params) => (await lignes(sql, params))[0];

async function ajouterColonne(nom, definition) {
  const colonnes = await lignes('SHOW COLUMNS FROM matchs LIKE ?', [nom]);
  if (!colonnes.length) await pool.query(`ALTER TABLE matchs ADD COLUMN ${nom} ${definition}`);
}

async function init() {
  await pool.query(`CREATE TABLE IF NOT EXISTS matchs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    espn_id VARCHAR(20) UNIQUE,                 -- NULL pour un match ajouté par un admin
    date DATETIME NOT NULL,                     -- UTC
    heure_confirmee BOOLEAN NOT NULL DEFAULT TRUE,
    competition VARCHAR(100) NOT NULL,
    domicile VARCHAR(100) NOT NULL,
    exterieur VARCHAR(100) NOT NULL,
    saison CHAR(9) NOT NULL,
    score_dom TINYINT UNSIGNED NULL,
    score_ext TINYINT UNSIGNED NULL,
    message_id VARCHAR(20) NULL,                -- message de prono posté dans le salon
    date_publiee DATETIME NULL,                 -- date affichée dans ce message
    ferme BOOLEAN NOT NULL DEFAULT FALSE,
    recap_envoye BOOLEAN NOT NULL DEFAULT FALSE,
    supprime BOOLEAN NOT NULL DEFAULT FALSE     -- gardé en base pour qu'ESPN ne le réimporte pas
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS pronos (
    match_id INT NOT NULL,
    user_id VARCHAR(20) NOT NULL,
    buts_dom TINYINT UNSIGNED NOT NULL,
    buts_ext TINYINT UNSIGNED NOT NULL,
    PRIMARY KEY (match_id, user_id),
    FOREIGN KEY (match_id) REFERENCES matchs(id) ON DELETE CASCADE
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS ajustements (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id VARCHAR(20) NOT NULL,
    saison CHAR(9) NOT NULL,
    points INT NOT NULL,                        -- négatif pour une pénalité
    raison VARCHAR(200) NOT NULL,
    date DATETIME NOT NULL,
    auteur_id VARCHAR(20) NOT NULL              -- admin qui l'a donné
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS quiz (
    jour CHAR(10) PRIMARY KEY,                  -- 'AAAA-MM-JJ', heure de Paris
    saison CHAR(9) NOT NULL,
    questions JSON NOT NULL,                    -- copie des questions du jour : modifier questions.json ne change rien aux anciens quiz
    message_id VARCHAR(20) NULL,
    termine BOOLEAN NOT NULL DEFAULT FALSE
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS quiz_reponses (
    jour CHAR(10) NOT NULL,
    user_id VARCHAR(20) NOT NULL,
    numero TINYINT UNSIGNED NOT NULL,           -- 0 pour la première question
    ordre CHAR(4) NOT NULL,                     -- ordre des réponses affiché à ce joueur, ex. '2031'
    ouverte_ms BIGINT NOT NULL,                 -- début du chrono
    choix TINYINT UNSIGNED NULL,                -- NULL : pas de réponse à temps
    correcte BOOLEAN NOT NULL DEFAULT FALSE,
    temps_ms INT UNSIGNED NULL,
    PRIMARY KEY (jour, user_id, numero),
    FOREIGN KEY (jour) REFERENCES quiz(jour) ON DELETE CASCADE
  )`);
  // Tables créées avant l'ajout de ces colonnes.
  await ajouterColonne('date_publiee', 'DATETIME NULL');
  await ajouterColonne('supprime', 'BOOLEAN NOT NULL DEFAULT FALSE');
}

// Match venant d'ESPN. Un score déjà en base (saisi par un admin) n'est jamais écrasé.
const upsertEspn = (m) =>
  pool.query(
    `INSERT INTO matchs (espn_id, date, heure_confirmee, competition, domicile, exterieur, saison, score_dom, score_ext)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) AS n
     ON DUPLICATE KEY UPDATE date = n.date, heure_confirmee = n.heure_confirmee, competition = n.competition,
       domicile = n.domicile, exterieur = n.exterieur, saison = n.saison,
       score_dom = COALESCE(matchs.score_dom, n.score_dom), score_ext = COALESCE(matchs.score_ext, n.score_ext)`,
    [m.espnId, m.date, m.heureConfirmee, m.competition, m.domicile, m.exterieur, saisonDe(m.date), m.scoreDom, m.scoreExt],
  );

const ajouterMatch = (m) =>
  pool.query('INSERT INTO matchs (date, competition, domicile, exterieur, saison) VALUES (?, ?, ?, ?, ?)', [
    m.date, m.competition, m.domicile, m.exterieur, saisonDe(m.date),
  ]);

// Quiz : 1 point par bonne réponse. À égalité, le plus rapide en moyenne sur ses bonnes réponses passe devant.
// filtre : colonne de quiz, 'jour' ou 'saison'.
const scoresQuiz = async (filtre, valeur) =>
  (
    await lignes(
      `SELECT r.user_id, SUM(r.correcte) AS points, AVG(IF(r.correcte, r.temps_ms, NULL)) AS temps
       FROM quiz_reponses r JOIN quiz q ON q.jour = r.jour
       WHERE q.${filtre} = ? GROUP BY r.user_id ORDER BY points DESC, temps IS NULL, temps`,
      [valeur],
    )
  ).map((l) => ({ userId: l.user_id, points: Number(l.points), temps: Number(l.temps) }));

module.exports = {
  init,
  upsertEspn,
  ajouterMatch,
  getMatch: (id) => une('SELECT * FROM matchs WHERE id = ? AND NOT supprime', [id]),
  prochainMatch: (maintenant) =>
    une('SELECT * FROM matchs WHERE date > ? AND NOT supprime ORDER BY date LIMIT 1', [maintenant]),
  // Recherche pour l'autocomplétion des commandes admin : les matchs les plus proches d'aujourd'hui d'abord.
  // filtre : 'tous', 'commences' (coup d'envoi passé) ou 'manuels' (ajoutés par un admin et sans score).
  chercherMatchs: (texte, maintenant, filtre) =>
    lignes(
      `SELECT * FROM matchs
       WHERE NOT supprime AND CONCAT(domicile, ' ', exterieur, ' ', competition) LIKE ?
         AND (? <> 'commences' OR date <= ?)
         AND (? <> 'manuels' OR (espn_id IS NULL AND score_dom IS NULL))
       ORDER BY ABS(TIMESTAMPDIFF(SECOND, date, ?)) LIMIT 25`,
      [`%${texte}%`, filtre, maintenant, filtre, maintenant],
    ),
  aFermer: (maintenant) =>
    lignes('SELECT * FROM matchs WHERE message_id IS NOT NULL AND NOT ferme AND NOT supprime AND date <= ?', [maintenant]),
  aRecapituler: () =>
    lignes(
      'SELECT * FROM matchs WHERE message_id IS NOT NULL AND ferme AND score_dom IS NOT NULL AND NOT recap_envoye AND NOT supprime',
    ),
  // Matchs d'ESPN commencés entre ces deux dates, dont le score n'est pas encore arrivé.
  sansScore: (depuis, jusque) =>
    lignes('SELECT id FROM matchs WHERE espn_id IS NOT NULL AND score_dom IS NULL AND NOT supprime AND date BETWEEN ? AND ?', [depuis, jusque]),
  // Matchs publiés, encore ouverts, dont l'heure a changé depuis la publication (report).
  aMettreAJour: () =>
    lignes('SELECT * FROM matchs WHERE message_id IS NOT NULL AND NOT ferme AND NOT supprime AND date <> date_publiee'),
  setMessage: (id, messageId) => pool.query('UPDATE matchs SET message_id = ?, date_publiee = date WHERE id = ?', [messageId, id]),
  setDatePubliee: (id) => pool.query('UPDATE matchs SET date_publiee = date WHERE id = ?', [id]),
  setFerme: (id) => pool.query('UPDATE matchs SET ferme = TRUE WHERE id = ?', [id]),
  setRecapEnvoye: (id) => pool.query('UPDATE matchs SET recap_envoye = TRUE WHERE id = ?', [id]),
  supprimer: (id) => pool.query('UPDATE matchs SET supprime = TRUE WHERE id = ?', [id]),
  // Match ajouté à la main terminé tout de suite : coup d'envoi ramené à maintenant s'il était plus tard (les pronos se
  // ferment), sans annonce de changement d'horaire (date_publiee suit), puis score comme setScore.
  // MySQL applique les SET de gauche à droite : date_publiee reçoit la nouvelle date.
  terminer: (id, dom, ext, maintenant) =>
    pool.query(
      `UPDATE matchs SET date = LEAST(date, ?), date_publiee = date, score_dom = ?, score_ext = ?, recap_envoye = FALSE
       WHERE id = ? AND espn_id IS NULL`,
      [maintenant, dom, ext, id],
    ),
  // Score saisi par un admin : remplace l'ancien et relance le récap.
  setScore: (id, dom, ext) =>
    pool.query('UPDATE matchs SET score_dom = ?, score_ext = ?, recap_envoye = FALSE WHERE id = ?', [dom, ext, id]),
  getProno: (matchId, userId) => une('SELECT * FROM pronos WHERE match_id = ? AND user_id = ?', [matchId, userId]),
  setProno: (matchId, userId, dom, ext) =>
    pool.query(
      `INSERT INTO pronos (match_id, user_id, buts_dom, buts_ext) VALUES (?, ?, ?, ?) AS n
       ON DUPLICATE KEY UPDATE buts_dom = n.buts_dom, buts_ext = n.buts_ext`,
      [matchId, userId, dom, ext],
    ),
  pronosDuMatch: (matchId) => lignes('SELECT * FROM pronos WHERE match_id = ?', [matchId]),
  pronosTermines: (saison) =>
    lignes(
      `SELECT p.user_id, p.buts_dom, p.buts_ext, m.score_dom, m.score_ext
       FROM pronos p JOIN matchs m ON m.id = p.match_id
       WHERE m.saison = ? AND m.score_dom IS NOT NULL AND NOT m.supprime`,
      [saison],
    ),
  ajouterAjustement: (userId, saison, points, raison, auteurId) =>
    pool.query('INSERT INTO ajustements (user_id, saison, points, raison, date, auteur_id) VALUES (?, ?, ?, ?, ?, ?)', [
      userId, saison, points, raison, new Date(), auteurId,
    ]),
  ajustements: (saison) => lignes('SELECT * FROM ajustements WHERE saison = ?', [saison]),
  ajustementsDuJoueur: (userId, saison) =>
    lignes('SELECT * FROM ajustements WHERE user_id = ? AND saison = ? ORDER BY date DESC', [userId, saison]),
  // Saisons qui ont au moins un match, de la plus récente à la plus ancienne.
  saisons: async () => (await lignes('SELECT DISTINCT saison FROM matchs ORDER BY saison DESC')).map((l) => l.saison),
  // Pronos d'un membre sur la saison, du plus récent au plus ancien (terminés ou non).
  pronosDuJoueur: (userId, saison) =>
    lignes(
      `SELECT m.*, p.buts_dom, p.buts_ext
       FROM pronos p JOIN matchs m ON m.id = p.match_id
       WHERE p.user_id = ? AND m.saison = ? AND NOT m.supprime
       ORDER BY m.date DESC`,
      [userId, saison],
    ),
  creerQuiz: (jour, saison, questions) =>
    pool.query('INSERT IGNORE INTO quiz (jour, saison, questions) VALUES (?, ?, ?)', [jour, saison, JSON.stringify(questions)]),
  getQuiz: (jour) => une('SELECT * FROM quiz WHERE jour = ?', [jour]),
  tousLesQuiz: () => lignes('SELECT jour, questions FROM quiz ORDER BY jour'),
  quizATerminer: (jour) => lignes('SELECT * FROM quiz WHERE NOT termine AND jour < ? ORDER BY jour', [jour]),
  setMessageQuiz: (jour, messageId) => pool.query('UPDATE quiz SET message_id = ? WHERE jour = ?', [messageId, jour]),
  setQuizTermine: (jour) => pool.query('UPDATE quiz SET termine = TRUE WHERE jour = ?', [jour]),
  reponsesQuiz: (jour, userId) =>
    lignes('SELECT * FROM quiz_reponses WHERE jour = ? AND user_id = ? ORDER BY numero', [jour, userId]),
  // Démarre le chrono. Sans effet si la question est déjà ouverte (double clic) : le premier chrono reste.
  ouvrirQuestion: (jour, userId, numero, ordre, maintenant) =>
    pool.query('INSERT IGNORE INTO quiz_reponses (jour, user_id, numero, ordre, ouverte_ms) VALUES (?, ?, ?, ?, ?)', [
      jour, userId, numero, ordre, maintenant,
    ]),
  // Une seule réponse par question : renvoie false si le joueur a déjà répondu.
  repondreQuiz: async (jour, userId, numero, choix, correcte, temps) => {
    const [res] = await pool.query(
      `UPDATE quiz_reponses SET choix = ?, correcte = ?, temps_ms = ?
       WHERE jour = ? AND user_id = ? AND numero = ? AND choix IS NULL`,
      [choix, correcte, temps, jour, userId, numero],
    );
    return res.affectedRows === 1;
  },
  resultatsQuiz: (jour) => scoresQuiz('jour', jour),
  classementQuiz: (saison) => scoresQuiz('saison', saison),
};
