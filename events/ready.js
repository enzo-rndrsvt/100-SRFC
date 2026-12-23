const { Events, InteractionContextType } = require('discord.js');
const db = require('../lib/db');
const { sync } = require('../pronos');
const { syncQuiz } = require('../quiz');
const { signalerErreur } = require('../lib/erreurs');

const MINUTES_ENTRE_SYNCHROS = 5;

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    // En message privé, Discord ne vérifie pas les permissions (/admin serait ouvert à tous). Avec GUILD_ID, les commandes
    // n'existent que sur ce serveur ; sans, elles sont globales et on les limite aux serveurs.
    const commandes = client.commands.map((cmd) => cmd.data.toJSON());
    const surServeurSeulement = commandes.map((c) => ({ ...c, contexts: [InteractionContextType.Guild] }));
    await client.application.commands.set(process.env.GUILD_ID ? commandes : surServeurSeulement, process.env.GUILD_ID);
    await db.init();
    console.log(`Connecté en tant que ${client.user.tag}`);
    const lancer = () => {
      sync(client).catch((err) => signalerErreur(client, 'Synchro échouée', err));
      syncQuiz(client).catch((err) => signalerErreur(client, 'Quiz du jour échoué', err));
    };
    lancer();
    setInterval(lancer, MINUTES_ENTRE_SYNCHROS * 60_000);
  },
};
