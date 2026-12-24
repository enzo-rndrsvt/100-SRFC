// Commandes admin. Réservées aux membres qui peuvent gérer le serveur, ou aux rôles autorisés dans
// Paramètres du serveur → Intégrations.
const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { champsAide } = require('../../lib/categories');
const { COMPETITIONS } = require('../../lib/espn');
const db = require('../../lib/db');
const { sync, retirer } = require('../../pronos');
const { dateParis, saisonDe } = require('../../pronos/regles');

const RENNES = 'Stade Rennais'; // même nom que chez ESPN

const buts = (o, nom, description) =>
  o.setName(nom).setDescription(description).setRequired(true).setMinValue(0).setMaxValue(99);

module.exports = {
  categoriesSousCommandes: { help: 'general' }, // pour l'aide ; les autres sous-commandes sont dans "pronos"
  data: new SlashCommandBuilder()
    .setName('admin')
    .setDescription('Commandes admin du bot')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    // Ordre affiché dans Discord et dans /admin help : l'aide, les matchs, puis le classement.
    .addSubcommand((s) => s.setName('help').setDescription('Les commandes admin du bot, par catégorie'))
    .addSubcommand((s) =>
      s
        .setName('ajouter')
        .setDescription("Ajouter un match absent d'ESPN")
        .addStringOption((o) => o.setName('adversaire').setDescription('Ex : Brest').setRequired(true).setMaxLength(100))
        .addStringOption((o) =>
          o
            .setName('lieu')
            .setDescription('Où joue Rennes')
            .setRequired(true)
            .addChoices({ name: 'À domicile', value: 'domicile' }, { name: "À l'extérieur", value: 'exterieur' }),
        )
        .addStringOption((o) => o.setName('date').setDescription('JJ/MM/AAAA HH:MM, heure de Paris').setRequired(true))
        .addStringOption((o) =>
          o
            .setName('competition')
            .setDescription('La compétition du match')
            .setRequired(true)
            // Mêmes noms que chez ESPN, pour que les matchs ajoutés s'affichent comme les autres.
            .addChoices(
              ...Object.entries(COMPETITIONS).map(([value, name]) => ({ name, value })),
              { name: 'Autre', value: 'Autre' },
            ),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('terminer')
        .setDescription("Terminer tout de suite un match ajouté à la main, même avant son coup d'envoi")
        .addIntegerOption((o) => o.setName('match').setDescription('Le match').setRequired(true).setAutocomplete(true))
        .addIntegerOption((o) => buts(o, 'domicile', "Buts de l'équipe à domicile"))
        .addIntegerOption((o) => buts(o, 'exterieur', "Buts de l'équipe à l'extérieur")),
    )
    .addSubcommand((s) =>
      s
        .setName('resultat')
        .setDescription("Saisir ou corriger le score d'un match")
        .addIntegerOption((o) => o.setName('match').setDescription('Le match').setRequired(true).setAutocomplete(true))
        .addIntegerOption((o) => buts(o, 'domicile', "Buts de l'équipe à domicile"))
        .addIntegerOption((o) => buts(o, 'exterieur', "Buts de l'équipe à l'extérieur")),
    )
    .addSubcommand((s) =>
      s
        .setName('supprimer')
        .setDescription('Retirer un match annulé ou ajouté par erreur (ses pronos ne comptent plus)')
        .addIntegerOption((o) => o.setName('match').setDescription('Le match').setRequired(true).setAutocomplete(true)),
    )
    .addSubcommand((s) => s.setName('sync').setDescription('Relancer tout de suite la synchro avec ESPN'))
    .addSubcommand((s) =>
      s
        .setName('points')
        .setDescription('Donner un bonus ou une pénalité à un membre (saison en cours)')
        .addUserOption((o) => o.setName('membre').setDescription('Le membre').setRequired(true))
        .addIntegerOption((o) =>
          o
            .setName('points')
            .setDescription('Ex : 2 pour un bonus, -3 pour une pénalité')
            .setRequired(true)
            .setMinValue(-100)
            .setMaxValue(100),
        )
        .addStringOption((o) =>
          o.setName('raison').setDescription('Visible par le membre dans /mes-pronos').setRequired(true).setMaxLength(200),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('prono')
        .setDescription("Saisir ou corriger le prono d'un membre, même après le coup d'envoi")
        .addUserOption((o) => o.setName('membre').setDescription('Le membre').setRequired(true))
        .addIntegerOption((o) => o.setName('match').setDescription('Le match').setRequired(true).setAutocomplete(true))
        .addIntegerOption((o) => buts(o, 'domicile', "Buts de l'équipe à domicile"))
        .addIntegerOption((o) => buts(o, 'exterieur', "Buts de l'équipe à l'extérieur")),
    ),

  // Matchs filtrés par le texte tapé, les plus proches d'aujourd'hui d'abord.
  // resultat : matchs commencés. terminer : matchs ajoutés à la main pas encore terminés. supprimer et prono : tous.
  async autocomplete(interaction) {
    const filtre = { resultat: 'commences', terminer: 'manuels' }[interaction.options.getSubcommand()] ?? 'tous';
    const matchs = await db.chercherMatchs(interaction.options.getFocused(), new Date(), filtre);
    await interaction.respond(
      matchs.map((m) => {
        const jour = m.date.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
        const score = m.score_dom !== null ? ` (${m.score_dom}-${m.score_ext})` : '';
        return { name: `${jour} · ${m.domicile} - ${m.exterieur}${score}`.slice(0, 100), value: m.id };
      }),
    );
  },

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const sous = interaction.options.getSubcommand();
    const repondre = (content) => interaction.editReply({ content, allowedMentions: { parse: [] } });

    if (sous === 'help') {
      const embed = new EmbedBuilder().setTitle('🛠️ Aide admin').addFields(champsAide(interaction.client, true));
      return interaction.editReply({ embeds: [embed] });
    }

    // Classement : rien à publier ni à fermer, pas besoin de synchro.
    if (sous === 'points') {
      const membre = interaction.options.getUser('membre');
      const points = interaction.options.getInteger('points');
      if (membre.bot) return repondre('❌ Les bots ne sont pas au classement.');
      if (points === 0) return repondre('❌ Mets un nombre de points différent de 0.');
      const raison = interaction.options.getString('raison').trim();
      const saison = saisonDe(new Date());
      await db.ajouterAjustement(membre.id, saison, points, raison, interaction.user.id);
      const signe = points > 0 ? `+${points}` : points;
      return repondre(`✅ ${signe} pt(s) pour ${membre} (saison ${saison}) : ${raison}\nPour annuler, refais la commande avec ${-points}.`);
    }

    if (sous === 'prono') {
      const membre = interaction.options.getUser('membre');
      if (membre.bot) return repondre('❌ Les bots ne font pas de pronos.');
      const m = await db.getMatch(interaction.options.getInteger('match'));
      if (!m) return repondre('❌ Match introuvable : choisis-le dans la liste.');
      const dom = interaction.options.getInteger('domicile');
      const ext = interaction.options.getInteger('exterieur');
      await db.setProno(m.id, membre.id, dom, ext);
      const suite = m.score_dom !== null ? '\nLe match est terminé : le classement en tient compte, le récap n\'est pas renvoyé.' : '';
      return repondre(`✅ Prono de ${membre} : **${m.domicile} ${dom} - ${ext} ${m.exterieur}**${suite}`);
    }

    if (sous === 'resultat') {
      const m = await db.getMatch(interaction.options.getInteger('match'));
      if (!m) return interaction.editReply('❌ Match introuvable : choisis-le dans la liste.');
      if (m.date > new Date()) return interaction.editReply("❌ Ce match n'a pas encore commencé.");
      await db.setScore(m.id, interaction.options.getInteger('domicile'), interaction.options.getInteger('exterieur'));
    }

    if (sous === 'terminer') {
      const m = await db.getMatch(interaction.options.getInteger('match'));
      if (!m) return interaction.editReply('❌ Match introuvable : choisis-le dans la liste.');
      if (m.espn_id) {
        return interaction.editReply("❌ Ce match vient d'ESPN, il se termine tout seul. Pour corriger son score : /admin resultat.");
      }
      const dom = interaction.options.getInteger('domicile');
      const ext = interaction.options.getInteger('exterieur');
      await db.terminer(m.id, dom, ext, new Date());
    }

    if (sous === 'ajouter') {
      const date = dateParis(interaction.options.getString('date'));
      if (!date) return interaction.editReply('❌ Date invalide. Format attendu : 02/01/2027 21:00');
      const adversaire = interaction.options.getString('adversaire').trim();
      const aDomicile = interaction.options.getString('lieu') === 'domicile';
      await db.ajouterMatch({
        date,
        competition: interaction.options.getString('competition'),
        domicile: aDomicile ? RENNES : adversaire,
        exterieur: aDomicile ? adversaire : RENNES,
      });
    }

    if (sous === 'supprimer') {
      const m = await db.getMatch(interaction.options.getInteger('match'));
      if (!m) return interaction.editReply('❌ Match introuvable : choisis-le dans la liste.');
      await db.supprimer(m.id);
      await retirer(interaction.client, m);
    }

    // Publie, ferme et envoie les récaps selon la nouvelle situation (le match suivant est publié si besoin).
    await sync(interaction.client, sous === 'sync');
    await interaction.editReply('✅ Fait.');
  },
};
