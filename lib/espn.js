// API publique d'ESPN (non officielle, sans clé) : matchs du SRFC, toutes compétitions confondues.
const SRFC = '169'; // id ESPN du Stade Rennais
const URL_SRFC = `https://site.web.api.espn.com/apis/site/v2/sports/soccer/all/teams/${SRFC}/schedule`;

// Noms ESPN des compétitions -> noms affichés. Sert aussi de liste de choix pour /admin ajouter.
const COMPETITIONS = {
  'French Ligue 1': 'Ligue 1',
  'Coupe de France': 'Coupe de France',
  'UEFA Champions League': 'Ligue des champions',
  'UEFA Europa League': 'Ligue Europa',
  'UEFA Conference League': 'Ligue Conférence',
  'Club Friendly': 'Amical',
};

async function get(query = '') {
  const res = await fetch(URL_SRFC + query);
  if (!res.ok) throw new Error(`ESPN HTTP ${res.status} : ${await res.text()}`);
  return res.json();
}

const toMatch = (e) => {
  const { competitors, status, venue } = e.competitions[0];
  const home = competitors.find((t) => t.homeAway === 'home');
  const away = competitors.find((t) => t.homeAway === 'away');
  const termine = status.type.completed;
  const adversaire = home.team.id === SRFC ? away : home;
  return {
    espnId: e.id,
    date: new Date(e.date),
    heureConfirmee: Boolean(e.timeValid),
    competition: e.league.name,
    domicile: home.team.displayName,
    exterieur: away.team.displayName,
    srfcDomicile: home.team.id === SRFC,
    logoAdversaire: adversaire.team.logos?.[0]?.href ?? null,
    stade: venue?.fullName ?? null,
    scoreDom: termine ? Number(home.score.displayValue) : null,
    scoreExt: termine ? Number(away.score.displayValue) : null,
  };
};

// logo : URL du logo du club. joues : du plus récent au plus ancien. aVenir : du plus proche au plus lointain.
async function getMatchs() {
  const [passes, futurs] = await Promise.all([get(), get('?fixture=true')]);
  return {
    logo: passes.team?.logo,
    joues: (passes.events ?? []).map(toMatch).filter((m) => m.scoreDom !== null).sort((a, b) => b.date - a.date),
    aVenir: (futurs.events ?? []).map(toMatch).sort((a, b) => a.date - b.date),
  };
}

module.exports = { getMatchs, COMPETITIONS };
