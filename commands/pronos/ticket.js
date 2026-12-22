const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const db = require('../../lib/db');
const { saisonDe } = require('../../pronos/regles');
const { ticket } = require('../../pronos/ticket');

const mesPronos = (interaction) => db.pronosDuJoueur(interaction.user.id, saisonDe(new Date()));

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Le ticket de ton prono, tamponné après le match')
    .addIntegerOption((o) =>
      o.setName('match').setDescription('Par défaut : ton dernier match terminé').setAutocomplete(true),
    ),

  // Matchs de la saison que le membre a pronostiqués, filtrés par le texte tapé.
  async autocomplete(interaction) {
    const texte = interaction.options.getFocused().toLowerCase();
    const choix = (await mesPronos(interaction)).map((p) => {
      const jour = p.date.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
      return { name: `${jour} · ${p.domicile} - ${p.exterieur}`.slice(0, 100), value: p.id };
    });
    await interaction.respond(choix.filter((c) => c.name.toLowerCase().includes(texte)).slice(0, 25));
  },

  async execute(interaction) {
    const pronos = await mesPronos(interaction); // du plus récent au plus ancien
    const id = interaction.options.getInteger('match');
    const p = id === null ? (pronos.find((x) => x.score_dom !== null) ?? pronos[0]) : pronos.find((x) => x.id === id);
    if (!p) {
      const content = id === null ? "Tu n'as encore fait aucun prono cette saison." : "❌ Tu n'as pas de prono sur ce match.";
      return interaction.reply({ content, flags: MessageFlags.Ephemeral });
    }
    // Avant le coup d'envoi, le prono reste secret : le ticket n'est visible que par son auteur.
    await interaction.deferReply({ flags: p.date > new Date() ? MessageFlags.Ephemeral : undefined });
    await interaction.editReply({ files: [await ticket(p, interaction)] });
  },
};
