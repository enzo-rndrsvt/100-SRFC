const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const config = require('../../config.json');
const db = require('../../lib/db');
const { classement, saisonDe } = require('../../pronos/regles');

// Un classement par jeu, tous dans /classement. Pour un nouveau jeu, ajouter une entrée ici.
// scores(saison) : liste { userId, points } déjà triée, du premier au dernier.
const JEUX = {
  // Le détail des points (scores exacts, bonus...) est dans /mes-pronos.
  pronos: {
    nom: 'Pronos',
    titre: '🏆 Classement des pronos',
    scores: async (saison) => classement(await db.pronosTermines(saison), config.points, await db.ajustements(saison)),
  },
  quiz: { nom: 'Quiz', titre: '🧠 Classement du quiz', scores: (saison) => db.classementQuiz(saison) },
};
const PAR_DEFAUT = 'pronos';

const PAR_PAGE = 10;
const SAISON = /^\d{4}-\d{4}$/;

const rang = (i) => ['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`;
const place = (i) => (i === 0 ? '1ᵉʳ' : `${i + 1}ᵉ`);

// Une page du classement, recalculée à chaque fois. userId : membre dont on affiche la place en bas.
async function page(jeu, saison, numero, userId) {
  const { titre, scores } = JEUX[jeu];
  const joueurs = await scores(saison);
  const pages = Math.max(1, Math.ceil(joueurs.length / PAR_PAGE));
  const n = Math.min(Math.max(numero, 0), pages - 1); // le classement a pu rétrécir entre deux clics
  const debut = n * PAR_PAGE;
  const lignes = joueurs.slice(debut, debut + PAR_PAGE).map((j, i) => `${rang(debut + i)} <@${j.userId}> : **${j.points} pts**`);

  // Place du membre, si elle n'est pas déjà sur la page affichée.
  const i = joueurs.findIndex((j) => j.userId === userId);
  const surLaPage = i >= debut && i < debut + PAR_PAGE;
  const sa = joueurs.length && !surLaPage ? `\n\n📍 <@${userId}> : ${i === -1 ? 'pas encore classé' : `${place(i)}, ${joueurs[i].points} pts`}` : '';

  const embed = new EmbedBuilder()
    .setTitle(`${titre} ${saison}`)
    .setDescription((lignes.join('\n') || "Aucun point pour l'instant.") + sa);
  if (pages > 1) embed.setFooter({ text: `Page ${n + 1}/${pages}` });

  const bouton = (cible, label) =>
    new ButtonBuilder()
      .setCustomId(`classement:${saison}:${cible}:${jeu}`)
      .setLabel(label)
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(cible < 0 || cible >= pages);
  const components = pages > 1 ? [new ActionRowBuilder().addComponents(bouton(n - 1, '◀'), bouton(n + 1, '▶'))] : [];
  return { embeds: [embed], components, allowedMentions: { parse: [] } };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('classement')
    .setDescription('Classement de la saison : pronos ou quiz')
    .addStringOption((o) =>
      o
        .setName('jeu')
        .setDescription(`Quel classement (par défaut : ${JEUX[PAR_DEFAUT].nom})`)
        .addChoices(Object.entries(JEUX).map(([value, { nom }]) => ({ name: nom, value }))),
    )
    .addStringOption((o) =>
      o.setName('saison').setDescription('Ex : 2025-2026 (par défaut : la saison en cours)').setAutocomplete(true),
    ),

  // Saisons qui ont des matchs en base, filtrées par le texte tapé.
  async autocomplete(interaction) {
    const texte = interaction.options.getFocused();
    const saisons = (await db.saisons()).filter((s) => s.includes(texte)).slice(0, 25);
    await interaction.respond(saisons.map((s) => ({ name: s, value: s })));
  },

  async execute(interaction) {
    const jeu = interaction.options.getString('jeu') ?? PAR_DEFAUT;
    const saison = interaction.options.getString('saison') ?? saisonDe(new Date());
    if (!SAISON.test(saison)) {
      return interaction.reply({ content: '❌ Saison invalide. Format attendu : 2025-2026', flags: MessageFlags.Ephemeral });
    }
    await interaction.reply(await page(jeu, saison, 0, interaction.user.id));
  },

  // Boutons ◀ ▶. Sur le message public, chacun ouvre sa propre copie visible par lui seul (le message public ne bouge
  // pas pour les autres) ; dans cette copie, les clics changent de page sur place.
  async bouton(interaction) {
    // Sans jeu dans l'id : bouton d'un message posté quand /classement n'affichait que les pronos.
    const [, saison, numero, jeu = PAR_DEFAUT] = interaction.customId.split(':');
    if (!JEUX[jeu] || !SAISON.test(saison) || !/^-?\d+$/.test(numero)) return;
    const contenu = await page(jeu, saison, Number(numero), interaction.user.id);
    if (interaction.message.flags.has(MessageFlags.Ephemeral)) return interaction.update(contenu);
    return interaction.reply({ ...contenu, flags: MessageFlags.Ephemeral });
  },
};
