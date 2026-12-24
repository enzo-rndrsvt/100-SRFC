require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const { Client, Collection, GatewayIntentBits } = require('discord.js');
const db = require('./lib/db');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

// COMMANDS LOADER : commands/<categorie>/<commande>.js, le dossier donne la catégorie dans les aides.
client.commands = new Collection();
const dossierCommandes = path.join(__dirname, 'commands');
for (const categorie of fs.readdirSync(dossierCommandes)) {
  for (const file of fs.readdirSync(path.join(dossierCommandes, categorie)).filter((f) => f.endsWith('.js'))) {
    const command = require(`./commands/${categorie}/${file}`);
    command.categorie = categorie;
    client.commands.set(command.data.name, command);
  }
}


// EVENTS LOADER
for (const file of fs.readdirSync(path.join(__dirname, 'events')).filter((f) => f.endsWith('.js'))) {
  const event = require(`./events/${file}`);
  client[event.once ? 'once' : 'on'](event.name, (...args) => event.execute(...args));
}

// La base d'abord : si elle est injoignable, le bot s'arrête sans entamer les 1000 connexions par jour que Discord autorise.
db.init().then(() => client.login(process.env.TOKEN));
