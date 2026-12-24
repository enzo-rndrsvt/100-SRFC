# 100% SRFC

Bot Discord autour du Stade Rennais FC. Il propose des pronos sur les matchs du club et un quiz quotidien, chacun avec son classement par saison.

## Fonctionnalités

**Pronos**
- Avant chaque match du SRFC (Ligue 1, coupes, Europe, amicaux), le bot poste un message dans le salon des pronos, jusqu'à 3 jours avant, en mentionnant un rôle.
- Les membres cliquent sur **Faire mon prono** et entrent leur score. Ils peuvent le modifier jusqu'au coup d'envoi, puis le bouton se grise.
- Chaque prono validé donne un ticket de match en image, visible seulement par son auteur. Après le match, `/ticket` l'affiche tamponné, pour tout le salon.
- Après le match, le bot poste le score, le prono de chacun et les points gagnés.
- Un match reporté met à jour son message. Un match annulé ne compte plus.

**Points** (réglables dans `config.json`)

| Prono | Points |
|---|---|
| Score exact | 3 |
| Bon écart de buts | 2 |
| Bon résultat (victoire, nul ou défaite) | 1 |

Le classement repart à zéro chaque saison, en juillet. À égalité de points, le plus de scores exacts passe devant.

**Quiz**
- Tous les jours à 19h, le bot poste un quiz de 10 questions sur le Stade Rennais, ouvert jusqu'au lendemain 19h.
- Chaque question s'ouvre dans une fenêtre, avec 20 secondes pour répondre. Le chrono est vérifié par le bot : fermer la fenêtre ne l'arrête pas, et une réponse en retard ne compte pas.
- Le joueur voit son score et son récap à la fin du quiz, pas entre les questions.
- L'ordre des réponses change pour chaque joueur, et les solutions ne sont données que le lendemain, avec le podium.
- 1 point par bonne réponse. À égalité, le plus rapide en moyenne passe devant.
- Les questions sont dans `quiz/questions.json`. Une question ne revient que quand toutes les autres ont été posées.

**Matchs** : `/matchs` affiche le prochain match, la forme, le bilan de la saison, les derniers résultats et le calendrier.

Les matchs et les scores viennent de l'API publique d'ESPN (non officielle, sans clé). Des commandes admin servent de secours si elle plante.

## Commandes

| Commande | Rôle |
|---|---|
| `/help` | Liste des commandes |
| `/matchs` | Derniers résultats et prochains matchs |
| `/classement` | Classement des pronos ou du quiz (option `jeu`, obligatoire), pour la saison ou une saison passée |
| `/mes-pronos` | Ses pronos, ses points et ses bonus/pénalités |
| `/ticket` | Le ticket d'un de ses pronos, tamponné après le match |
| `/conditions` | Conditions d'utilisation |
| `/confidentialite` | Politique de confidentialité |

Réservées aux membres qui ont la permission Gérer le serveur (réglable par rôle dans Paramètres du serveur > Intégrations) :

| Commande | Rôle |
|---|---|
| `/admin help` | Liste des commandes admin |
| `/admin ajouter` | Ajouter un match absent d'ESPN |
| `/admin terminer` | Terminer un match ajouté à la main |
| `/admin resultat` | Saisir ou corriger le score d'un match |
| `/admin supprimer` | Retirer un match annulé ou ajouté par erreur |
| `/admin sync` | Relancer la synchro avec ESPN |
| `/admin points` | Donner un bonus ou une pénalité à un membre |
| `/admin prono` | Saisir ou corriger le prono d'un membre |

## Prérequis

- Node.js 24
- MySQL 8 (pas MariaDB : le bot utilise une syntaxe propre à MySQL 8)
- Une application Discord avec un bot, créée sur le [Developer Portal](https://discord.com/developers/applications)

## Installation

```bash
git clone git@github.com:enzo-rndrsvt/100-SRFC.git
cd 100-SRFC
npm ci
cp .env.example .env   # puis le remplir
npm start
```

Au démarrage, le bot enregistre ses commandes sur le serveur et crée ses tables dans la base.

### Inviter le bot

Developer Portal > OAuth2 > Générateur d'URL :
- Scopes : `bot` et `applications.commands`
- Permissions : Voir les salons, Envoyer des messages, Intégrer des liens, Voir les anciens messages

Pour que la mention fonctionne, le rôle des pronos doit être mentionnable : Paramètres du serveur > Rôles > Autoriser tout le monde à @mentionner ce rôle.

## Configuration

**`.env`** (secrets et ids du serveur, jamais dans le dépôt)

| Variable | Contenu |
|---|---|
| `TOKEN` | Token du bot |
| `GUILD_ID` | Id du serveur où les commandes sont enregistrées |
| `SALON_PRONOS_ID` | Id du salon des pronos et des récaps (obligatoire) |
| `ROLE_PRONOS_ID` | Id du rôle mentionné à chaque prono (vide : pas de mention) |
| `SALON_ERREURS_ID` | Id du salon où le bot envoie ses erreurs (vide : console seulement) |
| `SALON_QUIZ_ID` | Id du salon du quiz (vide : pas de quiz) |
| `ROLE_QUIZ_ID` | Id du rôle mentionné à chaque quiz (vide : pas de mention) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Connexion MySQL |
| `DB_CA` | Certificat public du serveur MySQL, pour chiffrer la connexion : copie de `/var/lib/mysql/ca.pem` (ici `mysql-ca.pem`). Vide : pas de chiffrement, MySQL 8 peut alors refuser la connexion (`PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`) |

**`config.json`**

| Clé | Contenu |
|---|---|
| `points` | Barème : `scoreExact`, `bonEcart`, `bonResultat` |
| `joursAvantPublication` | Nombre de jours avant le match où le prono est posté. Sans cette clé : dès que l'heure est connue |
| `quiz` | `heure` du quiz (heure de Paris), nombre de `questions` par jour, `secondes` par question |

Les points sont recalculés à chaque affichage : changer le barème change tout le classement de la saison. Après une modification, redémarrer le bot.

## Hébergement (systemd)

Une seule instance doit tourner à la fois sur une même base, sinon les pronos peuvent être postés en double.

`/etc/systemd/system/100-srfc.service` (adapter `User` et `WorkingDirectory`) :

```ini
[Unit]
Description=Bot Discord 100% SRFC
After=network-online.target mysql.service
Wants=network-online.target

[Service]
User=USER
WorkingDirectory=/home/USER/100-SRFC
ExecStart=/usr/bin/node index.js
Restart=always
RestartSec=120

[Install]
WantedBy=multi-user.target
```

`RestartSec=120` : Discord autorise 1000 connexions par jour. Un bot qui plante au démarrage et redémarre toutes les 10 secondes les épuise en quelques heures, puis reste bloqué jusqu'à 24 h.

```bash
systemctl daemon-reload
systemctl enable --now 100-srfc       # démarrer, et au démarrage du serveur
journalctl -u 100-srfc -f             # logs en direct
```

Mettre à jour :

```bash
git pull && npm ci --omit=dev && systemctl restart 100-srfc
```

## Structure

```
index.js            point d'entrée : charge les commandes et les événements
config.json         réglages
commands/
  general/          help, classement, matchs, conditions, confidentialite
  pronos/           admin, mes-pronos, ticket
events/             ready (démarrage, synchro), interactionCreate (commandes, boutons, fenêtres)
pronos/
  index.js          déroulé d'un match : publication, fermeture, récap, synchro, statut du bot
  regles.js         points, classement, saison, dates
  ticket.js         dessin du ticket de match
quiz/
  index.js          quiz du jour : publication, questions chronométrées, résultats
  regles.js         tirage des questions, chrono, horaire
  questions.json    liste des questions ("correcte" : place de la bonne réponse, 0 pour la première)
assets/             police du ticket et sa licence
lib/
  db.js             requêtes MySQL, création et migration des tables
  espn.js           appel à l'API ESPN
  erreurs.js        envoi des erreurs dans un salon, au plus une fois par heure
  categories.js     catégories des aides
  file.js           file d'attente, pour ne jamais lancer deux synchros en parallèle
tests/              tests
scripts/test-api.js affiche ce que renvoie ESPN
```

**Synchro** : toutes les 5 minutes, plus un minuteur calé sur le prochain événement (publication ou coup d'envoi). Elle travaille sur la base et n'appelle ESPN que si c'est utile :

- au démarrage, puis toutes les 6 heures (horaires modifiés, nouveaux matchs)
- juste avant de publier ou de fermer un match, au cas où il est reporté
- toutes les 5 minutes en attendant un score, de 1h45 à 5h après le coup d'envoi
- avec `/admin sync`

Si ESPN est en panne, le bot réessaie au bout de 30 minutes. `/matchs` réutilise les dernières données reçues. Les synchros ne tournent jamais en parallèle. Un score saisi par un admin n'est jamais écrasé par ESPN.

**Base** : `matchs`, `pronos`, `ajustements` (bonus et pénalités), `quiz` (un par jour) et `quiz_reponses`. Les matchs supprimés restent en base avec `supprime = 1`. Les dates sont en heure de Paris, quel que soit le fuseau du serveur.

### Ajouter une commande

Créer `commands/<categorie>/<nom>.js` qui exporte `data` (un `SlashCommandBuilder`) et `execute(interaction)`. Le dossier donne la catégorie dans `/help`. Pour une nouvelle catégorie, ajouter son nom affiché dans `lib/categories.js`. Une commande avec `setDefaultMemberPermissions` apparaît dans `/admin help` au lieu de `/help`.

Pour le classement d'un nouveau jeu, pas de nouvelle commande : ajouter une entrée dans `JEUX`, en haut de `commands/general/classement.js`.

## Tests

```bash
npm test            # points, classement, saison, dates, quiz, rythme des appels à ESPN
npm run test:api    # affiche les matchs renvoyés par ESPN
```

## Licence

[MIT](LICENSE). Les données d'ESPN et les logos des clubs restent la propriété de leurs auteurs.
