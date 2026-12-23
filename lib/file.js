// File d'attente : les appels à la fonction renvoyée s'exécutent l'un après l'autre, jamais en parallèle.
// Sans ça, la boucle et un minuteur pourraient publier deux fois le même message.
function unParUn(fonction) {
  let file = Promise.resolve();
  return (...args) => {
    const tour = file.then(() => fonction(...args));
    file = tour.catch(() => {});
    return tour;
  };
}

module.exports = { unParUn };
