// Teste l'API ESPN : derniers résultats et prochains matchs du SRFC, toutes compétitions confondues.
// Lancer : npm run test:api
const { getMatchs } = require('../lib/espn');

const fr = { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' };

const ligne = (m) => {
  const quand = m.heureConfirmee
    ? m.date.toLocaleString('fr-FR', fr)
    : `${m.date.toLocaleDateString('fr-FR', { timeZone: fr.timeZone })} (heure à confirmer)`;
  return `${quand}  ${m.competition.padEnd(18)} ${m.domicile} - ${m.exterieur}${m.scoreDom !== null ? `  (${m.scoreDom}-${m.scoreExt})` : ''}`;
};

async function main() {
  const { joues, aVenir } = await getMatchs();
  console.log('Derniers résultats :');
  joues.slice(0, 3).forEach((m) => console.log('  ' + ligne(m)));
  console.log('\nProchains matchs :');
  aVenir.slice(0, 5).forEach((m) => console.log('  ' + ligne(m)));
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
