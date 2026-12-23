const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder().setName('confidentialite').setDescription('La politique de confidentialité du bot'),
  async execute(interaction) {
    const bouton = new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel('Lire la politique de confidentialité')
      .setURL('https://100srfc.enzorv.dev/confidentialite');
    await interaction.reply({
      content: 'Les données que le bot garde sur toi (tes pronos, tes réponses au quiz et tes points) et ce qu\'il en fait.',
      components: [new ActionRowBuilder().addComponents(bouton)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
