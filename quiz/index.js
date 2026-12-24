// Quiz du jour : publication à heure fixe, questions chronométrées dans des fenêtres, résultats le lendemain.
const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, MessageFlags, ModalBuilder,
  RadioGroupBuilder, RadioGroupOptionBuilder, TextDisplayBuilder,
} = require('discord.js');
const config = require('../config.json');
const db = require('../lib/db');
const { signalerErreur } = require('../lib/erreurs');
const { unParUn } = require('../lib/file');
const { saisonDe } = require('../pronos/regles');
const { melanger, tirer, prochaineQuestion, jourDuQuiz, prochainQuiz } = require('./regles');
const QUESTIONS = require('./questions.json');

const { heure, secondes } = config.quiz;
const LIMITE = secondes * 1000;
const MARGE = 2000; // temps de réseau, pour ne pas refuser une réponse envoyée à la dernière seconde
let minuteur = null;

const bouton = (jour, label, desactive = false) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`quiz:${jour}`)
      .setLabel(label)
      .setStyle(desactive ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setDisabled(desactive),
  );
const jourFr = (jour) => jour.split('-').reverse().join('/');
const enSecondes = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

async function publier(salon, q) {
  const embed = new EmbedBuilder()
    .setColor(0xe2001a)
    .setTitle(`🧠 Quiz du ${jourFr(q.jour)}`)
    .setDescription(
      `**${q.questions.length} questions** sur le Stade Rennais, **${secondes} secondes** chacune.\n\n` +
        "Le chrono démarre dès que la question s'ouvre, et continue si tu fermes la fenêtre. " +
        'Une seule réponse par question, 1 point par bonne réponse. À égalité, le plus rapide gagne.\n\n' +
        `Ton score s'affiche à la fin. Tu as jusqu'à demain ${heure}h pour jouer, et les bonnes réponses seront données à ce moment-là.`,
    );
  const role = process.env.ROLE_QUIZ_ID;
  const message = await salon.send({
    content: role ? `<@&${role}>` : undefined,
    embeds: [embed],
    components: [bouton(q.jour, 'Jouer')],
    allowedMentions: { roles: role ? [role] : [] },
  });
  await db.setMessageQuiz(q.jour, message.id);
}

// Quiz de la veille : bouton grisé, podium et bonnes réponses.
async function terminer(salon, q) {
  if (q.message_id) {
    const message = await salon.messages.fetch(q.message_id).catch(() => null); // message supprimé : on termine quand même
    if (message) await message.edit({ components: [bouton(q.jour, 'Quiz terminé', true)] });
    const joueurs = await db.resultatsQuiz(q.jour);
    const podium = joueurs
      .slice(0, 5)
      .map((j, i) => `${['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} <@${j.userId}> : **${j.points}/${q.questions.length}**`);
    const solutions = q.questions.map((x, i) => `${i + 1}. ${x.question}\n→ **${x.reponses[x.correcte]}**`);
    const embed = new EmbedBuilder()
      .setColor(0x1b1b1b)
      .setTitle(`🏁 Résultats du quiz du ${jourFr(q.jour)}`)
      .setDescription(
        `${podium.join('\n') || "Personne n'a joué cette fois."}\n\n**Bonnes réponses**\n${solutions.join('\n')}`.slice(0, 4096),
      )
      .setFooter({ text: `${joueurs.length} joueur(s) · Classement : /classement jeu:Quiz` });
    await salon.send({ embeds: [embed] });
  }
  await db.setQuizTermine(q.jour);
}

// Termine le quiz de la veille et publie celui du jour, s'il est l'heure et que ce n'est pas déjà fait. Relancée toutes
// les 5 minutes : un bot redémarré après l'heure rattrape le quiz du soir.
const syncQuiz = unParUn(async (client) => {
  if (!process.env.SALON_QUIZ_ID) return; // quiz désactivé
  const maintenant = new Date();
  clearTimeout(minuteur);
  minuteur = setTimeout(
    () => syncQuiz(client).catch((err) => signalerErreur(client, 'Quiz du jour échoué', err)),
    prochainQuiz(maintenant, heure) - maintenant,
  );
  const jour = jourDuQuiz(maintenant, heure);
  if (!jour) return;

  const aTerminer = await db.quizATerminer(jour);
  let q = await db.getQuiz(jour);
  if (q?.message_id && !aTerminer.length) return;
  const salon = await client.channels.fetch(process.env.SALON_QUIZ_ID);
  for (const ancien of aTerminer) await terminer(salon, ancien);
  if (!q) {
    const dernierJour = new Map((await db.tousLesQuiz()).flatMap((x) => x.questions.map((y) => [y.question, x.jour])));
    await db.creerQuiz(jour, saisonDe(maintenant), tirer(QUESTIONS, dernierJour, config.quiz.questions));
    q = await db.getQuiz(jour);
  }
  if (!q.message_id) await publier(salon, q);
});

// Depuis le message public : réponse visible par le joueur seul. Ensuite, ce message privé est mis à jour sur place.
const repondre = (interaction, contenu) =>
  interaction.message?.flags.has(MessageFlags.Ephemeral)
    ? interaction.update({ content: '', embeds: [], components: [], ...contenu })
    : interaction.reply({ ...contenu, flags: MessageFlags.Ephemeral });

const termine = (interaction) => repondre(interaction, { content: '⏱️ Ce quiz est terminé, les résultats sont dans le salon.' });

// Récap du joueur à la fin du quiz. La solution des questions ratées n'est donnée que le lendemain, dans le salon.
function bilan(q, reponses) {
  const lignes = reponses.map((r) => {
    const { question, reponses: choix } = q.questions[r.numero];
    const debut = `${r.numero + 1}. ${question}\n`;
    if (r.choix === null) return `${debut}⏱️ Pas de réponse à temps`;
    return `${debut}${r.correcte ? '✅' : '❌'} ${choix[r.choix]} (${enSecondes(r.temps_ms)})`;
  });
  const embed = new EmbedBuilder()
    .setColor(0xe2001a)
    .setTitle(`🏁 Ton score : ${reponses.filter((r) => r.correcte).length}/${q.questions.length}`)
    .setDescription(lignes.join('\n').slice(0, 4096))
    .setFooter({ text: `Les bonnes réponses arrivent demain à ${heure}h · Classement : /classement jeu:Quiz` });
  return { embeds: [embed] };
}

// Clic sur « Jouer » ou « Question suivante » : ouvre la question dans une fenêtre et démarre son chrono.
async function ouvrirQuestion(interaction) {
  const jour = interaction.customId.split(':')[1];
  const joueur = interaction.user.id;
  const q = await db.getQuiz(jour);
  if (!q || q.termine) return termine(interaction);
  const reponses = await db.reponsesQuiz(jour, joueur);
  const numero = prochaineQuestion(reponses, q.questions.length, Date.now(), LIMITE);
  if (numero === null) return repondre(interaction, bilan(q, reponses));
  // Ordre des réponses différent pour chaque joueur : « c'est la B » ne veut rien dire pour les autres.
  await db.ouvrirQuestion(jour, joueur, numero, melanger([0, 1, 2, 3]).join(''), Date.now());
  const { ordre, ouverte_ms } = (await db.reponsesQuiz(jour, joueur)).find((r) => r.numero === numero);
  const { question, reponses: choix } = q.questions[numero];
  const fin = Math.floor((ouverte_ms + LIMITE) / 1000);
  const radio = new RadioGroupBuilder()
    .setCustomId('reponse')
    .setRequired(true)
    .addOptions([...ordre].map((i, place) => new RadioGroupOptionBuilder().setLabel(choix[i]).setValue(String(place))));
  await interaction.showModal(
    new ModalBuilder()
      .setCustomId(`quiz:${jour}:${numero}`)
      .setTitle(`Question ${numero + 1}/${q.questions.length}`)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${question}\n⏱️ ${secondes} secondes, fin <t:${fin}:R>`))
      .addLabelComponents(new LabelBuilder().setLabel('Ta réponse').setRadioGroupComponent(radio)),
  );
}

// Validation de la fenêtre. Le chrono est vérifié ici : Discord ne sait pas fermer une fenêtre à distance.
async function repondreQuestion(interaction) {
  const maintenant = Date.now();
  const [, jour, n] = interaction.customId.split(':');
  const numero = Number(n);
  const joueur = interaction.user.id;
  const q = await db.getQuiz(jour);
  if (!q || q.termine) return termine(interaction);
  const reponses = await db.reponsesQuiz(jour, joueur);
  const { ordre, ouverte_ms } = reponses.find((r) => r.numero === numero);
  const temps = maintenant - ouverte_ms;
  const choix = Number(ordre[interaction.fields.getRadioGroup('reponse')]);
  const correcte = choix === q.questions[numero].correcte;

  // Rien n'indique si la réponse est juste : le résultat arrive avec le récap de fin.
  let etat = '📝 Réponse enregistrée';
  if (temps > LIMITE + MARGE) etat = '⏱️ Trop tard, réponse non comptée';
  else if (!(await db.repondreQuiz(jour, joueur, numero, choix, correcte, Math.min(temps, LIMITE)))) etat = '✋ Tu avais déjà répondu';

  const total = q.questions.length;
  if (reponses.length >= total) return repondre(interaction, bilan(q, await db.reponsesQuiz(jour, joueur)));
  await repondre(interaction, {
    content: `${etat} · **${numero + 1}/${total}**`,
    components: [bouton(jour, 'Question suivante')],
  });
}

module.exports = { syncQuiz, ouvrirQuestion, repondreQuestion };
