const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { champsAide } = require('../../lib/categories');

// Commandes utilisateur seulement, rangées par catégorie. Les commandes admin sont dans /admin help.
module.exports = {
  data: new SlashCommandBuilder().setName('help').setDescription('Les commandes du bot'),
  async execute(interaction) {
    const embed = new EmbedBuilder().setTitle('📖 Aide').addFields(champsAide(interaction.client, false));
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
