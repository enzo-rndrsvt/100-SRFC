// Ticket de match : un billet dessiné pour chaque prono, tamponné quand le match est terminé.
const path = require('node:path');
const { AttachmentBuilder } = require('discord.js');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const config = require('../config.json');
const db = require('../lib/db');
const { COMPETITIONS } = require('../lib/espn');
const { verdict, calculerPoints, classement } = require('./regles');

// Police fournie avec le projet : un serveur n'a souvent aucune police installée, et le texte serait invisible.
GlobalFonts.registerFromPath(path.join(__dirname, '../assets/CascadiaMono.ttf'), 'Ticket');

const LARGEUR = 1200;
const HAUTEUR = 440;
const TALON = 210; // bords droits du talon, du bandeau noir et du corps
const BANDEAU = 296;
const CORPS = 1090;
const ROUGE = '#e2001a';
const NOIR = '#141414';
const PAPIER = '#fbfaf6';
const RENNES = 'Stade Rennais'; // même nom que chez ESPN

const TAMPONS = {
  scoreExact: ['SCORE EXACT', '#0b7a3b'],
  bonEcart: ['BON ÉCART', '#1c4fa1'],
  bonResultat: ['BON RÉSULTAT', '#b86a00'],
  null: ['PERDU', '#b3121f'],
};

let blason = null;
async function chargerBlason() {
  if (blason) return blason;
  try {
    const res = await fetch('https://a.espncdn.com/i/teamlogos/soccer/500/169.png', { signal: AbortSignal.timeout(2000) });
    if (res.ok) blason = await loadImage(Buffer.from(await res.arrayBuffer()));
  } catch {
    // Logo injoignable : une hermine est dessinée à la place, et on réessaie au prochain ticket.
  }
  return blason;
}

// Suite de nombres entre 0 et 1, toujours la même pour un ticket donné (code-barres, usure du tampon).
function hasard(graine) {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// max : largeur disponible, le texte est réduit s'il dépasse.
function ecrire(ctx, texte, x, y, taille, { gras = false, couleur = NOIR, aligne = 'center', max = Infinity } = {}) {
  const police = (t) => `${gras ? 700 : 400} ${t}px Ticket`;
  ctx.font = police(taille);
  const largeur = ctx.measureText(texte).width;
  if (largeur > max) ctx.font = police((taille * max) / largeur);
  ctx.fillStyle = couleur;
  ctx.textAlign = aligne;
  ctx.textBaseline = 'middle';
  ctx.fillText(texte, x, y);
}

// Hermine bretonne, centrée sur (x, y), h de haut.
function hermine(ctx, x, y, h, couleur) {
  const u = h / 10;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = couleur;
  for (const [dx, dy] of [[0, -4], [-1.7, -2.4], [1.7, -2.4]]) {
    ctx.beginPath();
    ctx.moveTo(dx * u, (dy - 1.1) * u);
    ctx.lineTo((dx + 0.9) * u, dy * u);
    ctx.lineTo(dx * u, (dy + 1.1) * u);
    ctx.lineTo((dx - 0.9) * u, dy * u);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(0, -2.2 * u);
  ctx.quadraticCurveTo(0.5 * u, 2 * u, 3 * u, 4 * u);
  ctx.quadraticCurveTo(1.6 * u, 4 * u, 1 * u, 3.4 * u);
  ctx.lineTo(0, 5 * u);
  ctx.lineTo(-1 * u, 3.4 * u);
  ctx.quadraticCurveTo(-1.6 * u, 4 * u, -3 * u, 4 * u);
  ctx.quadraticCurveTo(-0.5 * u, 2 * u, 0, -2.2 * u);
  ctx.fill();
  ctx.restore();
}

function dessinerBlason(ctx, image, x, y, h, couleurSecours) {
  if (image) ctx.drawImage(image, x - h / 2, y - h / 2, h, h);
  else hermine(ctx, x, y, h * 0.8, couleurSecours);
}

// Dessine couché le long du billet : x va du bas vers le haut, y de gauche à droite.
function couche(ctx, dessin) {
  ctx.save();
  ctx.translate(0, HAUTEUR);
  ctx.rotate(-Math.PI / 2);
  dessin();
  ctx.restore();
}

// Posé de travers sur la case de droite du tableau, laissée vide pour lui.
function tampon(ctx, titre, points, couleur, alea) {
  const w = 326;
  const h = 116;
  const calque = createCanvas(w, h);
  const c = calque.getContext('2d');
  c.strokeStyle = couleur;
  c.lineWidth = 6;
  c.beginPath();
  c.roundRect(6, 6, w - 12, h - 12, 14);
  c.stroke();
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(14, 14, w - 28, h - 28, 8);
  c.stroke();
  ecrire(c, titre, w / 2, 46, 42, { gras: true, couleur, max: w - 48 });
  ecrire(c, points, w / 2, 83, 27, { gras: true, couleur });
  // Encre usée : petits trous dans le tampon.
  c.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 260; i++) {
    c.beginPath();
    c.arc(alea() * w, alea() * h, 0.4 + alea() * 1.3, 0, Math.PI * 2);
    c.fill();
  }
  ctx.save();
  ctx.translate(914, 322);
  ctx.rotate(-0.12);
  ctx.globalAlpha = 0.9;
  ctx.drawImage(calque, -w / 2, -h / 2);
  ctx.restore();
}

// b : textes du billet. tamponne : [titre, points, couleur] ou null tant que le match n'est pas terminé.
function dessiner(b, image) {
  const canvas = createCanvas(LARGEUR, HAUTEUR);
  const ctx = canvas.getContext('2d');
  const alea = hasard(b.graine);
  ctx.beginPath();
  ctx.roundRect(0, 0, LARGEUR, HAUTEUR, 16);
  ctx.clip();
  ctx.fillStyle = PAPIER;
  ctx.fillRect(0, 0, LARGEUR, HAUTEUR);

  // Talon : faux code-barres, affiche et date.
  couche(ctx, () => {
    dessinerBlason(ctx, image, 62, 78, 84, NOIR);
    ctx.fillStyle = NOIR;
    for (let x = 126; x < 412; ) {
      const barre = 2 + Math.floor(alea() * 3) * 2;
      ctx.fillRect(x, 28, Math.min(barre, 412 - x), 82);
      x += barre + 2 + Math.floor(alea() * 3) * 2;
    }
    ecrire(ctx, b.domicile, HAUTEUR / 2, 136, 21, { gras: true, max: 390 });
    ecrire(ctx, b.exterieur, HAUTEUR / 2, 160, 21, { gras: true, max: 390 });
    ecrire(ctx, b.date, HAUTEUR / 2, 185, 13, { max: 390 });
  });

  // Bandeau noir de la saison.
  ctx.fillStyle = NOIR;
  ctx.fillRect(TALON, 0, BANDEAU - TALON, HAUTEUR);
  ctx.fillStyle = ROUGE;
  ctx.fillRect(TALON, 0, BANDEAU - TALON, 86);
  const milieuBandeau = (TALON + BANDEAU) / 2;
  hermine(ctx, milieuBandeau, 43, 56, PAPIER);
  couche(ctx, () => ecrire(ctx, `SAISON ${b.saison}`, (HAUTEUR - 86) / 2, milieuBandeau, 40, { gras: true, couleur: PAPIER, max: 320 }));

  // Corps : hermines en filigrane, puis les infos du match.
  for (let l = 0; l < 5; l++) {
    for (let x = BANDEAU + 50 + (l % 2) * 55; x < CORPS - 20; x += 110) hermine(ctx, x, 48 + l * 88, 44, '#f0ede4');
  }
  const cx = (BANDEAU + CORPS) / 2;
  ecrire(ctx, b.competition, cx, 34, 20, { max: 720 });
  ecrire(ctx, b.stade, cx, 60, 20, { max: 720 });
  ecrire(ctx, b.date, cx, 92, 22, { gras: true, max: 720 });
  ecrire(ctx, b.domicile, cx, 145, 48, { gras: true, max: 720 });
  ecrire(ctx, b.exterieur, cx, 198, 48, { gras: true, max: 720 });

  // Tableau des places : tribune, puis une case par info.
  const [tx, ty, tw, th] = [BANDEAU + 62, 238, CORPS - BANDEAU - 124, 130];
  ctx.strokeStyle = NOIR;
  ctx.lineWidth = 2;
  ctx.strokeRect(tx, ty, tw, th);
  ctx.strokeRect(tx, ty, tw, 34);
  ecrire(ctx, b.tribune, tx + tw / 2, ty + 18, 19, { gras: true });
  b.cases.forEach(([nom, valeur], i) => {
    const lc = tw / b.cases.length;
    if (i) ctx.strokeRect(tx, ty + 34, lc * i, th - 34);
    ecrire(ctx, nom, tx + lc * (i + 0.5), ty + 53, 17);
    ecrire(ctx, valeur, tx + lc * (i + 0.5), ty + 95, 46, { gras: true, max: lc - 24 });
  });

  ecrire(ctx, `PORTEUR : ${b.porteur}`, tx, 398, 20, { gras: true, aligne: 'left', max: 420 });
  ecrire(ctx, `N° ${b.numero}`, tx + tw, 398, 18, { aligne: 'right' });

  // Bande noire de droite.
  ctx.fillStyle = NOIR;
  ctx.fillRect(CORPS, 0, LARGEUR - CORPS, HAUTEUR);
  const milieuBande = (CORPS + LARGEUR) / 2;
  dessinerBlason(ctx, image, milieuBande, 62, 82, PAPIER);
  couche(ctx, () => ecrire(ctx, 'TICKET DE PRONO', 170, milieuBande, 32, { gras: true, couleur: PAPIER, max: 290 }));

  if (b.tampon) tampon(ctx, ...b.tampon, alea);

  // Pointillés et encoches du talon à détacher.
  ctx.globalCompositeOperation = 'destination-out';
  for (let y = 26; y < HAUTEUR - 16; y += 14) ctx.fillRect(TALON - 2, y, 3, 7);
  for (const y of [0, HAUTEUR]) {
    ctx.beginPath();
    ctx.arc(TALON, y, 15, 0, Math.PI * 2);
    ctx.fill();
  }
  return canvas;
}

const equipe = (nom) => (nom === RENNES ? 'STADE RENNAIS F.C.' : nom.toUpperCase());

// Pseudo réduit aux caractères de la police : « 𝓔𝓷𝔃𝓸 🔴⚫ » devient « ENZO ».
const lisible = (nom) =>
  nom.normalize('NFKC').replace(/[^\p{Script=Latin}\p{N}\p{P} ]/gu, '').replace(/\s+/g, ' ').trim().toUpperCase();

function dateDuBillet(m) {
  const paris = { timeZone: 'Europe/Paris' };
  const jour = m.date.toLocaleDateString('fr-FR', { ...paris, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const heure = m.date.toLocaleTimeString('fr-FR', { ...paris, hour: '2-digit', minute: '2-digit' });
  return `${jour} - ${m.heure_confirmee ? heure : 'heure à confirmer'}`.toUpperCase();
}

// p : le match et le prono réunis (colonnes de matchs + buts_dom, buts_ext). interaction : pour le porteur du ticket.
async function ticket(p, interaction) {
  const { user, member } = interaction;
  const prono = { dom: p.buts_dom, ext: p.buts_ext };
  const cases = [['PRONO', `${prono.dom}-${prono.ext}`]];
  let marque = null;
  if (p.score_dom !== null) {
    const score = { dom: p.score_dom, ext: p.score_ext };
    const points = `+${calculerPoints(prono, score, config.points)}`;
    const [titre, couleur] = TAMPONS[verdict(prono, score)];
    cases.push(['SCORE', `${score.dom}-${score.ext}`], ['', '']);
    marque = [titre, `${points} PTS`, couleur];
  } else {
    const joueurs = classement(await db.pronosTermines(p.saison), config.points, await db.ajustements(p.saison));
    const rang = joueurs.findIndex((j) => j.userId === user.id);
    cases.push(['RANG', rang === -1 ? '-' : String(rang + 1)], ['POINTS', String(joueurs[rang]?.points ?? 0)]);
  }
  const numero = `${String(p.id).padStart(4, '0')}-${user.id.slice(-4)}`;
  const canvas = dessiner(
    {
      graine: Number(numero.replace('-', '')),
      domicile: equipe(p.domicile),
      exterieur: equipe(p.exterieur),
      competition: (COMPETITIONS[p.competition] ?? p.competition).toUpperCase(),
      stade: p.domicile === RENNES ? 'ROAZHON PARK - RENNES' : 'EN DÉPLACEMENT',
      tribune: p.domicile === RENNES ? 'TRIBUNE MORDELLES' : 'PARCAGE VISITEURS',
      date: dateDuBillet(p),
      saison: p.saison.replace('-', '/'),
      porteur: lisible(member?.displayName ?? user.displayName) || user.username.toUpperCase(),
      numero,
      cases,
      tampon: marque,
    },
    await chargerBlason(),
  );
  return new AttachmentBuilder(await canvas.encode('png'), {
    name: 'ticket.png',
    description: `Ticket de prono : ${p.domicile} ${prono.dom} - ${prono.ext} ${p.exterieur}`,
  });
}

module.exports = { ticket };
