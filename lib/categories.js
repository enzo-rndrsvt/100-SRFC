// Catégories des aides (/help et /admin help). La catégorie d'une commande est son dossier dans commands/. Une commande
// peut en donner une autre à certaines sous-commandes avec `categoriesSousCommandes: { nom: '...' }`.
// Pour une nouvelle partie du bot : créer commands/<categorie>/ et ajouter son nom affiché ici (sinon : Général).
const { ApplicationCommandOptionType } = require('discord.js');

const CATEGORIES = {
  general: '📌 Général',
  pronos: '🔮 Pronos',
  quiz: '🧠 Quiz',
};

// Un champ d'embed par catégorie, construit à partir des commandes chargées : une nouvelle commande y apparaît toute seule.
// reservees : true pour les commandes à permission (comme /admin), false pour les commandes utilisateur.
function champsAide(client, reservees) {
  const parCategorie = new Map(Object.keys(CATEGORIES).map((c) => [c, []]));
  for (const cmd of client.commands.values()) {
    const json = cmd.data.toJSON();
    if ((json.default_member_permissions != null) !== reservees) continue;
    const ajouter = (categorie, ligne) => (parCategorie.get(categorie) ?? parCategorie.get('general')).push(ligne);
    const sous = (json.options ?? []).filter((o) => o.type === ApplicationCommandOptionType.Subcommand);
    for (const s of sous) {
      ajouter(cmd.categoriesSousCommandes?.[s.name] ?? cmd.categorie, `\`/${json.name} ${s.name}\` : ${s.description}`);
    }
    if (!sous.length) ajouter(cmd.categorie, `\`/${json.name}\` : ${json.description}`);
  }
  return [...parCategorie]
    .filter(([, lignes]) => lignes.length)
    .map(([c, lignes]) => ({ name: CATEGORIES[c], value: lignes.join('\n').slice(0, 1024) })); // 1024 : taille max d'un champ
}

module.exports = { champsAide };
