const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const { getMatchs, COMPETITIONS } = require('../../lib/espn');
const { saisonDe } = require('../../pronos/regles');

// Les couleurs du club : une carte rouge pour le prochain match, une noire pour la forme et le calendrier.
const ROUGE = 0xe2001a;
const NOIR = 0x1b1b1b;

const competition = (m) => COMPETITIONS[m.competition] ?? m.competition;
// <t:...> : Discord affiche la date dans le fuseau et la langue de chaque membre.
const t = (m) => Math.floor(m.date / 1000);
const adversaire = (m) => (m.srfcDomicile ? m.exterieur : m.domicile);
const lieu = (m) => (m.srfcDomicile ? 'dom.' : 'ext.');
const ecart = (m) => (m.srfcDomicile ? m.scoreDom - m.scoreExt : m.scoreExt - m.scoreDom); // du point de vue de Rennes
const pastille = (m) => (ecart(m) > 0 ? '🟩' : ecart(m) < 0 ? '🟥' : '🟨');
const score = (m) => (m.srfcDomicile ? `${m.scoreDom}-${m.scoreExt}` : `${m.scoreExt}-${m.scoreDom}`); // Rennes d'abord

function carteProchain(m, logo) {
  return new EmbedBuilder()
    .setColor(ROUGE)
    .setAuthor({ name: `Prochain match · ${competition(m)}`, iconURL: logo })
    .setTitle(`${m.domicile} - ${m.exterieur}`)
    .setThumbnail(m.logoAdversaire)
    .setDescription([m.srfcDomicile ? 'À domicile' : "À l'extérieur", m.stade].filter(Boolean).join(' · '))
    .addFields(
      { name: 'Date', value: `<t:${t(m)}:D>`, inline: true },
      { name: 'Heure', value: m.heureConfirmee ? `<t:${t(m)}:t>` : 'À confirmer', inline: true },
      { name: "Coup d'envoi", value: `<t:${t(m)}:R>`, inline: true },
    );
}

function carteForme(joues, suivants, logo) {
  const saison = saisonDe(new Date());
  const officiels = joues.filter((m) => saisonDe(m.date) === saison && m.competition !== 'Club Friendly');
  const compte = (test) => officiels.filter((m) => test(ecart(m))).length;
  const derniers = joues.slice(0, 5);

  const embed = new EmbedBuilder()
    .setColor(NOIR)
    .setAuthor({ name: 'Stade Rennais FC', iconURL: logo })
    .setTitle('Forme et calendrier')
    .setThumbnail(logo ?? null)
    .setFooter({ text: 'Données ESPN' })
    .setTimestamp();
  if (derniers.length) {
    embed.addFields(
      { name: 'Forme', value: derniers.map(pastille).reverse().join(' '), inline: true }, // du plus ancien au plus récent
      {
        name: `Saison ${saison}`,
        value: `**${compte((e) => e > 0)}** V · **${compte((e) => e === 0)}** N · **${compte((e) => e < 0)}** D`,
        inline: true,
      },
      {
        name: 'Derniers résultats',
        value: derniers
          .map((m) => `${pastille(m)} \`${score(m)}\` **${adversaire(m)}** (${lieu(m)}) · ${competition(m)}`)
          .join('\n'),
      },
    );
  }
  if (suivants.length) {
    embed.addFields({
      name: 'À venir',
      value: suivants
        .map((m) => {
          const quand = m.heureConfirmee ? `<t:${t(m)}:d> <t:${t(m)}:t>` : `<t:${t(m)}:d>`;
          return `${quand} · **${adversaire(m)}** (${lieu(m)}) · ${competition(m)}`;
        })
        .join('\n'),
    });
  }
  return embed;
}

module.exports = {
  data: new SlashCommandBuilder().setName('matchs').setDescription('Derniers résultats et prochains matchs du SRFC'),
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral }); // l'appel à ESPN peut dépasser les 3 s que Discord laisse pour répondre
    const { logo, joues, aVenir } = await getMatchs();
    const [prochain, ...suivants] = aVenir;
    const cartes = [carteForme(joues, suivants.slice(0, 5), logo)];
    if (prochain) cartes.unshift(carteProchain(prochain, logo));
    await interaction.editReply({ embeds: cartes });
  },
};
