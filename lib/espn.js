// API publique d'ESPN (non officielle, sans clé) : matchs du SRFC, toutes compétitions confondues.
const SRFC = '169'; // id ESPN du Stade Rennais
// const URL_SRFC = `https://site.api.espn.com/apis/site/v2/sports/soccer/all/teams/${SRFC}/schedule`;
// const URL_SRFC = `https://espn-proxy.enzo-ryndersvitu.workers.dev/apis/site/v2/sports/soccer/all/teams/${SRFC}/schedule`
const URL_SRFC = 'https://espn-vercel-proxy.vercel.app/api/espn';

// Noms ESPN des compétitions -> noms affichés. Sert aussi de liste de choix pour /admin ajouter.
const COMPETITIONS = {
  'French Ligue 1': 'Ligue 1',
  'Coupe de France': 'Coupe de France',
  'UEFA Champions League': 'Ligue des champions',
  'UEFA Europa League': 'Ligue Europa',
  'UEFA Conference League': 'Ligue Conférence',
  'Club Friendly': 'Amical',
};

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7',
  'Origin': 'https://www.espn.com',
  'Referer': 'https://www.espn.com/',
  'x-proxy-key': process.env.ESPN_PROXY_SECRET,
};

async function get(query = '') {
  const res = await fetch(URL_SRFC + query, {
    headers: HEADERS,
  });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 200);
    throw new Error(`ESPN HTTP ${res.status} : ${body}`);
  }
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

let derniers = null;

// Appelle ESPN (2 requêtes). La synchro (pronos/index.js) décide quand c'est utile.
// logo : URL du logo du club. joues : du plus récent au plus ancien. aVenir : du plus proche au plus lointain.
async function actualiser() {
  const [passes, futurs] = await Promise.all([get(), get('?fixture=true')]);
  derniers = {
    maj: new Date(),
    logo: passes.team?.logo,
    joues: (passes.events ?? []).map(toMatch).filter((m) => m.scoreDom !== null).sort((a, b) => b.date - a.date),
    aVenir: (futurs.events ?? []).map(toMatch).sort((a, b) => a.date - b.date),
  };
  return derniers;
}

// Derniers matchs reçus, sans rappeler ESPN.
const getMatchs = async () => derniers ?? actualiser();

module.exports = { actualiser, getMatchs, COMPETITIONS };
