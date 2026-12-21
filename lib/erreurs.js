// Affiche une erreur dans le terminal et, si "salonErreurs" est renseigné dans config.json, dans ce salon.
const config = require('../config.json');

const UNE_HEURE = 3600_000;
// Même erreur envoyée au plus une fois par heure : sinon une panne d'ESPN posterait un message toutes les 5 minutes.
const dernierEnvoi = new Map();

async function signalerErreur(client, contexte, err) {
  console.error(`${contexte} :`, err);
  if (!config.salonErreurs) return;
  const cle = `${contexte} ${err?.message ?? err}`;
  if (Date.now() - (dernierEnvoi.get(cle) ?? 0) < UNE_HEURE) return;
  dernierEnvoi.set(cle, Date.now());
  try {
    const salon = await client.channels.fetch(config.salonErreurs);
    const detail = String(err?.stack ?? err).slice(0, 1800);
    await salon.send({ content: `⚠️ **${contexte}**\n\`\`\`\n${detail}\n\`\`\``, allowedMentions: { parse: [] } });
  } catch (e) {
    console.error("Impossible d'envoyer l'erreur dans le salon admin :", e.message);
  }
}

module.exports = { signalerErreur };
