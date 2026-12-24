// Déroulé d'un match : publication du prono, fenêtre de saisie, fermeture au coup d'envoi, récap des points.
const {
  ActionRowBuilder, ActivityType, ButtonBuilder, ButtonStyle, EmbedBuilder, LabelBuilder, MessageFlags, ModalBuilder,
  TextInputBuilder, TextInputStyle,
} = require('discord.js');
const config = require('../config.json');
const db = require('../lib/db');
const espn = require('../lib/espn');
const { calculerPoints } = require('./regles');
const { ticket } = require('./ticket');
const { signalerErreur } = require('../lib/erreurs');
const { unParUn } = require('../lib/file');

let logo = null; // logo du club, mis à jour à chaque synchro ESPN
let minuteur = null; // synchro programmée à la prochaine publication ou au prochain coup d'envoi
const DELAI_MAX = 2 ** 31 - 1; // au-delà (~24 jours), setTimeout se déclencherait tout de suite
// Sans "joursAvantPublication" dans config.json : pas de limite, le match est publié dès qu'il est le prochain.
const AVANCE_PUBLICATION = (config.joursAvantPublication ?? Infinity) * 86400_000;

// Rythme des appels à ESPN (voir espnUtile).
const MINUTE = 60_000;
const ENTRE_CALENDRIERS = 360 * MINUTE; // horaires modifiés, tirages de coupe
const APRES_PANNE = 30 * MINUTE;
const SCORE_ATTENDU = { des: 105 * MINUTE, jusque: 300 * MINUTE }; // après le coup d'envoi, prolongation comprise
let prochainCalendrier = 0;

const titre = (m) => `${m.domicile} - ${m.exterieur}`;
const ts = (date) => Math.floor(date / 1000);
const bouton = (m, ferme) =>
  new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`prono:${m.id}`)
      .setLabel(ferme ? 'Pronos fermés' : 'Faire mon prono')
      .setStyle(ferme ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setDisabled(ferme),
  );

async function salon(client) {
  if (!process.env.SALON_PRONOS_ID) throw new Error('Renseigne SALON_PRONOS_ID dans le .env');
  return client.channels.fetch(process.env.SALON_PRONOS_ID);
}

const embedProno = (m) => {
  const coupDEnvoi = m.heure_confirmee
    ? `<t:${ts(m.date)}:F> (<t:${ts(m.date)}:R>)`
    : `<t:${ts(m.date)}:D> (heure à confirmer)`;
  return new EmbedBuilder()
    .setTitle(`🔮 Prono : ${titre(m)}`)
    .setDescription(
      `${m.competition}\nCoup d'envoi ${coupDEnvoi}\n\n` +
        "Clique sur le bouton pour donner ton score. Tu peux le modifier jusqu'au coup d'envoi.",
    )
    .setThumbnail(logo);
};

async function publier(client, m) {
  const role = process.env.ROLE_PRONOS_ID;
  const message = await (await salon(client)).send({
    content: role ? `<@&${role}>` : undefined,
    embeds: [embedProno(m)],
    components: [bouton(m, false)],
    allowedMentions: { roles: role ? [role] : [] },
  });
  await db.setMessage(m.id, message.id);
}

// Match reporté après sa publication : nouvelle heure dans le message, et une annonce pour que tout le monde le voie.
async function mettreAJour(client, m) {
  const s = await salon(client);
  const message = await s.messages.fetch(m.message_id).catch(() => null);
  if (message) await message.edit({ embeds: [embedProno(m)] });
  const quand = m.heure_confirmee ? `<t:${ts(m.date)}:F>` : `le <t:${ts(m.date)}:D> (heure à confirmer)`;
  await s.send(`📅 **${titre(m)}** change d'horaire : coup d'envoi ${quand}. Les pronos restent ouverts jusque-là.`);
  await db.setDatePubliee(m.id);
}

// Match supprimé par un admin : le message de prono indique qu'il est annulé.
async function retirer(client, m) {
  if (!m.message_id || m.ferme) return;
  const message = await (await salon(client)).messages.fetch(m.message_id).catch(() => null);
  const embed = new EmbedBuilder().setTitle(`❌ Match annulé : ${titre(m)}`).setDescription('Ce match ne compte plus pour les pronos.');
  if (message) await message.edit({ embeds: [embed], components: [] });
}

async function fermer(client, m) {
  const s = await salon(client);
  const message = await s.messages.fetch(m.message_id).catch(() => null); // message supprimé : on ferme quand même
  if (message) await message.edit({ components: [bouton(m, true)] });
  await db.setFerme(m.id);
}

async function recap(client, m) {
  const score = { dom: m.score_dom, ext: m.score_ext };
  const lignes = (await db.pronosDuMatch(m.id))
    .map((p) => ({ p, points: calculerPoints({ dom: p.buts_dom, ext: p.buts_ext }, score, config.points) }))
    .sort((a, b) => b.points - a.points)
    .map(({ p, points }) => `<@${p.user_id}> (${p.buts_dom}-${p.buts_ext}) : **+${points}**`);
  const embed = new EmbedBuilder()
    .setTitle(`🏁 ${m.domicile} ${m.score_dom} - ${m.score_ext} ${m.exterieur}`)
    .setDescription(`${lignes.join('\n').slice(0, 4000) || "Personne n'avait pronostiqué."}\n\nClassement : /classement jeu:Pronos`)
    .setThumbnail(logo);
  await (await salon(client)).send({ embeds: [embed] });
  await db.setRecapEnvoye(m.id);
}

// On n'ouvre que le prochain match, quand son heure est confirmée et au plus "joursAvantPublication" jours avant.
const aPublier = (m, maintenant) => m && m.heure_confirmee && !m.message_id && m.date - maintenant <= AVANCE_PUBLICATION;

// La synchro passe toutes les 5 minutes, mais n'appelle ESPN que s'il peut y avoir du nouveau.
async function espnUtile(maintenant) {
  if (maintenant >= prochainCalendrier) return true;
  // Juste avant de publier ou de fermer un match : il a pu être reporté.
  const prochain = await db.prochainMatch(maintenant);
  const concernes = [...(aPublier(prochain, maintenant) ? [prochain] : []), ...(await db.aFermer(maintenant))];
  if (concernes.some((m) => m.espn_id)) return true;
  const { des, jusque } = SCORE_ATTENDU;
  return (await db.sansScore(new Date(maintenant - jusque), new Date(maintenant - des))).length > 0;
}

// forcer : appelle ESPN quoi qu'il arrive (/admin sync).
async function faireSync(client, forcer = false) {
  if (forcer || (await espnUtile(new Date()))) {
    try {
      const recus = await espn.actualiser();
      logo = recus.logo ?? logo;
      for (const m of [...recus.joues, ...recus.aVenir]) await db.upsertEspn(m);
      prochainCalendrier = Date.now() + ENTRE_CALENDRIERS;
    } catch (err) {
      // ESPN en panne : on continue avec ce qui est en base (matchs et scores ajoutés par /admin).
      prochainCalendrier = Date.now() + APRES_PANNE;
      await signalerErreur(client, 'ESPN injoignable', err);
    }
  }
  const maintenant = new Date();
  for (const m of await db.aMettreAJour()) await mettreAJour(client, m);
  const prochain = await db.prochainMatch(maintenant);
  if (aPublier(prochain, maintenant)) await publier(client, prochain);
  for (const m of await db.aFermer(maintenant)) await fermer(client, m);
  for (const m of await db.aRecapituler()) await recap(client, m);

  // Synchro pile au moment de publier le prochain match, sinon à son coup d'envoi pour fermer les pronos à l'heure
  // exacte (+1 s de marge), y compris pour un match ajouté avec /admin ajouter. La boucle de 5 minutes reste en secours.
  clearTimeout(minuteur);
  const suivant = await db.prochainMatch(new Date());
  if (suivant) {
    const publication = suivant.date - AVANCE_PUBLICATION;
    const etape = !suivant.message_id && publication > Date.now() ? publication : suivant.date.getTime();
    const delai = Math.min(etape - Date.now() + 1000, DELAI_MAX);
    minuteur = setTimeout(() => sync(client).catch((err) => signalerErreur(client, 'Synchro échouée', err)), delai);
  }
  statut(client, suivant);
}

// Statut du bot : le prochain match. Remis à chaque synchro, donc aussi après une reconnexion à Discord.
function statut(client, m) {
  const paris = { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit' };
  const quand = !m
    ? ''
    : m.heure_confirmee
      ? m.date.toLocaleString('fr-FR', { ...paris, hour: '2-digit', minute: '2-digit' })
      : m.date.toLocaleDateString('fr-FR', paris);
  const texte = m ? `⚽ ${titre(m)} · ${quand}` : '🌭 Mange une galette saucisse !';
  client.user?.setPresence({ activities: [{ type: ActivityType.Custom, name: 'statut', state: texte.slice(0, 128) }] });
}

// Une synchro à la fois : sinon la boucle et /admin pourraient publier deux fois le même match.
const sync = unParUn(faireSync);

const matchOuvert = async (interaction) => {
  const m = await db.getMatch(Number(interaction.customId.split(':')[1]));
  return m && m.date > new Date() ? m : null;
};

const ferme = (interaction) =>
  interaction.reply({ content: "⏱️ Trop tard, les pronos sont fermés pour ce match.", flags: MessageFlags.Ephemeral });

// Clic sur « Faire mon prono » : fenêtre avec 2 cases, pré-remplie avec le prono existant.
async function ouvrirFenetre(interaction) {
  const m = await matchOuvert(interaction);
  if (!m) return ferme(interaction);
  const actuel = await db.getProno(m.id, interaction.user.id);
  const champ = (id, equipe, valeur) => {
    const input = new TextInputBuilder().setCustomId(id).setStyle(TextInputStyle.Short).setMinLength(1).setMaxLength(2);
    if (valeur !== undefined) input.setValue(String(valeur));
    return new LabelBuilder().setLabel(`Buts ${equipe}`.slice(0, 45)).setTextInputComponent(input);
  };
  const fenetre = new ModalBuilder()
    .setCustomId(interaction.customId)
    .setTitle(titre(m).slice(0, 45))
    .addLabelComponents(champ('dom', m.domicile, actuel?.buts_dom), champ('ext', m.exterieur, actuel?.buts_ext));
  await interaction.showModal(fenetre);
}

// Validation de la fenêtre.
async function enregistrer(interaction) {
  const dom = interaction.fields.getTextInputValue('dom').trim();
  const ext = interaction.fields.getTextInputValue('ext').trim();
  if (!/^\d{1,2}$/.test(dom) || !/^\d{1,2}$/.test(ext)) {
    return interaction.reply({ content: '❌ Mets un nombre de buts (0 à 99) dans chaque case.', flags: MessageFlags.Ephemeral });
  }
  const m = await matchOuvert(interaction);
  if (!m) return ferme(interaction);
  await db.setProno(m.id, interaction.user.id, Number(dom), Number(ext));
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const files = [];
  try {
    files.push(await ticket({ ...m, buts_dom: Number(dom), buts_ext: Number(ext) }, interaction));
  } catch (err) {
    // Le prono est déjà enregistré : sans ticket, on confirme quand même.
    await signalerErreur(interaction.client, 'Ticket non dessiné', err);
  }
  await interaction.editReply({
    content: `✅ Prono enregistré : **${m.domicile} ${Number(dom)} - ${Number(ext)} ${m.exterieur}**. Modifiable jusqu'au coup d'envoi (<t:${ts(m.date)}:R>).`,
    files,
  });
}

module.exports = { sync, retirer, ouvrirFenetre, enregistrer };
