const { SlashCommandBuilder, EmbedBuilder, MessageFlags } = require('discord.js');
const config = require('../../config.json');
const db = require('../../lib/db');
const { calculerPoints, saisonDe } = require('../../pronos/regles');

const AFFICHES = 20;

module.exports = {
  data: new SlashCommandBuilder().setName('mes-pronos').setDescription('Tes pronos de la saison et les points gagnés'),
  async execute(interaction) {
    const saison = saisonDe(new Date());
    const pronos = await db.pronosDuJoueur(interaction.user.id, saison);
    let total = 0;
    let joues = 0;
    let exacts = 0;
    const lignes = pronos.map((p) => {
      const jour = `<t:${Math.floor(p.date / 1000)}:d>`;
      const prono = `${p.buts_dom}-${p.buts_ext}`;
      if (p.score_dom === null) return `${jour} ${p.domicile} - ${p.exterieur} · ton prono **${prono}** (en attente)`;
      const points = calculerPoints({ dom: p.buts_dom, ext: p.buts_ext }, { dom: p.score_dom, ext: p.score_ext }, config.points);
      total += points;
      joues += 1;
      if (p.buts_dom === p.score_dom && p.buts_ext === p.score_ext) exacts += 1;
      return `${jour} ${p.domicile} ${p.score_dom}-${p.score_ext} ${p.exterieur} · ton prono ${prono} : **+${points}**`;
    });
    const plus = lignes.length > AFFICHES ? `\n… et ${lignes.length - AFFICHES} plus ancien(s)` : '';

    // Bonus et pénalités des admins : comptés dans le total, comme dans /classement.
    const ajustements = await db.ajustementsDuJoueur(interaction.user.id, saison);
    const totalAjustements = ajustements.reduce((s, a) => s + a.points, 0);
    total += totalAjustements;
    const detail =
      `🎯 ${exacts} score(s) exact(s) · 📝 ${joues} prono(s) sur des matchs terminés` +
      (totalAjustements ? ` · ⚖️ ${totalAjustements > 0 ? '+' : ''}${totalAjustements} en bonus/pénalités` : '');
    const bonus = ajustements
      .slice(0, 10)
      .map((a) => `<t:${Math.floor(a.date / 1000)}:d> **${a.points > 0 ? '+' : ''}${a.points}** : ${a.raison}`)
      .join('\n');

    const embed = new EmbedBuilder()
      .setTitle(`📋 Tes pronos ${saison}`)
      .setDescription(
        lignes.length || ajustements.length
          ? `Total : **${total} pts**\n${detail}` +
              (bonus ? `\n\n**Bonus / pénalités**\n${bonus}` : '') +
              (lignes.length ? `\n\n**Pronos**\n${lignes.slice(0, AFFICHES).join('\n')}${plus}` : '')
          : "Tu n'as encore fait aucun prono cette saison.",
      );
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
  },
};
