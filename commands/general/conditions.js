const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder().setName('conditions').setDescription("Les conditions d'utilisation du bot"),
  async execute(interaction) {
    const bouton = new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel("Lire les conditions d'utilisation")
      .setURL('https://100srfc.enzorv.dev/conditions');
    await interaction.reply({
      content: "En utilisant le bot, tu acceptes ses conditions d'utilisation.",
      components: [new ActionRowBuilder().addComponents(bouton)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
