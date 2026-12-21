const { Events, MessageFlags } = require('discord.js');
const { ouvrirFenetre, enregistrer } = require('../pronos');
const { signalerErreur } = require('../lib/erreurs');

module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction) {
    // Deuxième verrou : rien ne s'exécute hors d'un serveur (message privé, ancienne commande globale...).
    if (!interaction.inGuild()) return;
    try {
      if (interaction.isChatInputCommand()) {
        await interaction.client.commands.get(interaction.commandName)?.execute(interaction);
      } else if (interaction.isAutocomplete()) {
        await interaction.client.commands.get(interaction.commandName)?.autocomplete?.(interaction);
      } else if (interaction.isButton() && interaction.customId.startsWith('prono:')) {
        await ouvrirFenetre(interaction);
      } else if (interaction.isButton() && interaction.customId.startsWith('classement:')) {
        await interaction.client.commands.get('classement').bouton(interaction);
      } else if (interaction.isModalSubmit() && interaction.customId.startsWith('prono:')) {
        await enregistrer(interaction);
      }
    } catch (err) {
      const action = interaction.commandName ? `/${interaction.commandName}` : interaction.customId;
      await signalerErreur(interaction.client, `Erreur sur ${action} (par ${interaction.user.username})`, err);
      if (!interaction.isRepliable()) return;
      const msg = { content: 'Une erreur est survenue.', flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) await interaction.followUp(msg).catch(() => {});
      else await interaction.reply(msg).catch(() => {});
    }
  },
};
