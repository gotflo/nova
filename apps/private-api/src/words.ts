import { plain, valueWords } from "./french.ts";

// Le modèle propose parfois ce que personne n'a demandé. Ces règles cherchent dans la
// demande les mots qui autorisent chaque changement. Tous les textes sont sans accent.

const set = (words: string) => new Set(words.split(" "));

/** Une demande d'écriture, par opposition à une question. */
export const commanding =
  /\b(?:ajoute|rajoute|cree|planifie|programme|bloque|rappelle moi d|rappelle moi de|note que|prends|inscris|enregistre|supprime|efface|enleve|retire|annule|termine|coche|rouvre|reporte|remets|mets|deplace|decale|repousse|avance|devance|corrige|change|modifie|renomme|remplace)\b/;

const actions =
  "termine|finis|ferme|coche|decoche|rouvre|reporte|remets|mets|met|deplace|decale|repousse|" +
  "retarde|recule|avance|devance|corrige|change|modifie|renomme|efface|supprime|enleve|retire|" +
  "annule|donne|classe|marque|passe|fais|laisse|ajoute|rajoute|remplace|complete|pousse|ramene|fixe";
const follows =
  "a|au|aux|en|pour|d|de|du|vers|plus|moins|demain|aujourd|hier|avant|apres|comme|svp|stp|s il|" +
  "finalement|plutot|encore|maintenant|tout|jusqu|dans|sur|et|puis|pis|merci|par|haute?|basse|" +
  "urgente?|importante?|prioritaire|terminee?|faite?|finie?|lundi|mardi|mercredi|jeudi|vendredi|" +
  "samedi|dimanche|le \\d{1,2}|\\d{1,2}";
const pronoun = new RegExp(
  `\\b(?:${actions})(?: moi)? (?:le|la|les|ca|cela|lui|y|l)(?= (?:${follows})\\b|$)`,
);
// « Corrige à 75 », « reporte à demain » : le complément est sous-entendu.
const implied = new RegExp(
  `^(?:ok )?(?:nova )?(?:${actions}) (?:a|au|pour|en|plus|d|de|comme|\\d+)\\b`,
);
const correcting =
  /^(?:ah |oh |euh |mais )*(?:non|plutot|en fait|finalement|disons|pardon|oups|erreur|attends|je me suis trompe|je voulais dire)\b|\b(?:plutot|finalement)\b/;
const shown =
  /\b(?:cette|ce|cet|la|le|l|ma|mon|mes) (?:derniere? |meme )?(?:tache|note|depense|rendez vous|evenement)\b/;
const pointing = [
  pronoun,
  implied,
  correcting,
  shown,
  /\b(?:lui|dedans|celle ci|celui ci|celle la|celui la)\b/,
  /\b(?:ca|c) (?:est|etait|sera)\b/,
  /^(?:elle|il|ca) (?:est|etait)\b/,
  /\b(?:j ai|on a) (?:fini|termine)$/,
];

const determiners = set(
  "le la les l mon ma mes ton ta tes un une du des de d au aux ce cet cette ces chez avec",
);
const generic = set(
  "tache taches note notes depense depenses rendez vous evenement evenements agenda liste listes " +
    "priorite priorites urgence date heure texte titre nom montant prix total categorie rubrique place " +
    "tete fin suite fois lieu meme autre effet haut bas haute basse elevee elevees normale ligne nouvelle " +
    "nouveau debut duree echeance accord urgent urgente important importante prioritaire fini finie " +
    "termine terminee faite terminer faire comme sera par sur que qui plus dernieres derniers instant " +
    "deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize vingt trente " +
    "quarante cinquante soixante moment bonne bon suivante suivant precedente precedent ici la y lui ca cela celle celui avec",
);
/** Un mot de tous les jours : une date, un nombre, « tâche », « priorité ». */
export const isCommon = (word: string) =>
  /^\d/.test(word) || valueWords.has(word) || generic.has(word);
export const isDeterminer = (word: string) => determiners.has(word);
const verb = new RegExp(
  `^(?:${actions}|montre|affiche|calcule|planifie|cree|rappelle|note|ouvre|combien)$`,
);
export const isVerb = (word: string) => verb.test(word);
/** Un nom est dit, autre que les mots de tous les jours : « le lavage », « la tâche ménage ». */
export function namesSomething(text: string) {
  const words = plain(text).split(" ");
  return words.some((word, index) => {
    if (determiners.has(word) || isCommon(word)) return false;
    const before = words[index - 1];
    return (
      determiners.has(before) ||
      /^(?:tache|note|depense|evenement)$/.test(before) ||
      (before === "vous" && words[index - 2] === "rendez")
    );
  });
}
/** « Reporte-la », « cette tâche », « c'était hier » : la demande désigne le dernier élément. */
export function pointsBack(text: string) {
  const said = plain(text);
  return pointing.some((way) => way.test(said)) && !namesSomething(said);
}

const calm =
  /\b(?:pas|plus|moins|peu) (?:si |tres |trop |aussi )?(?:urgente?s?|importante?s?|prioritaires?|pressante?s?|pressee?s?)\b/;
/** La priorité dite, et non celle que le modèle suppose. */
export function priorityIn(
  text: string,
): "high" | "normal" | "low" | undefined {
  const said = plain(text);
  if (
    /\bnormale?\b/.test(said) ||
    /\b(?:enleve|retire|annule)\b.*\b(?:priorite|urgence)\b/.test(said)
  )
    return "normal";
  if (
    calm.test(said) ||
    /\b(?:basse|faible|minimale?|rien ne presse|sans presse)\b/.test(said)
  )
    return "low";
  if (
    /\b(?:urgen\w*|prioritaires?|priorite|importante?s?|presse|pressante?s?|critique|haute|elevee|au plus vite|des que possible)\b/.test(
      said,
    )
  )
    return "high";
}
/** Terminée ou rouverte, selon les mots et non selon la proposition. */
export function statusIn(text: string): "done" | "pending" | undefined {
  const said = plain(text).replace(/\ben fait\b/g, " ");
  if (
    /\b(?:rouvr\w*|reouvr\w*|decoche\w*|reactive\w*)\b|\b(?:pas|plus) (?:encore |vraiment |tout a fait )?(?:finie?|terminee?|faite?)\b/.test(
      said,
    )
  )
    return "pending";
  if (
    /\b(?:termin\w*|finie?s?|finir|fait|faite?s?|coche\w*|complet\w*|regle\w*|ferme\w*|barre\w*|raye\w*|accompli\w*|boucl\w*|clotur\w*|reussi\w*)\b|^(?:ok |nova |bon |voila |ca y est )*(?:j ai|on a) /.test(
      said,
    )
  )
    return "done";
}
export const dropsDate = (text: string) =>
  /\b(?:sans|pas de|plus de|plus d|aucune) (?:date|echeance)\b|\b(?:enleve|retire|supprime|efface|annule|ote)\b.*\b(?:date|echeance)\b/.test(
    plain(text),
  );
export function themeIn(text: string): "dark" | "light" | undefined {
  const said = plain(text);
  if (/\b(?:sombres?|nuit|noire?|foncee?)\b/.test(said)) return "dark";
  if (/\b(?:claire?|jour|blanche?|lumineux|pale)\b/.test(said)) return "light";
}
export const asksNote = (text: string) =>
  /\b(?:notes?|noter|memo|pense bete|inscris|ecris|ecrire|garde|retiens|enregistre|prends|cree|ajoute|nouvelle|idees?|marque|liste)\b/.test(
    plain(text),
  );

const small = set(
  "les des une mon mes ton tes ses nos vos leur aux par sur sous sans que qui quoi est ont avec chez " +
    "son sa ce cet cette ces et ou donc car ni ne pas tres bien deja encore tout toute tous toutes ai as",
);
// Le participe change parfois toute la fin du verbe.
const roots: Record<string, string> = {
  pris: "pren",
  prise: "pren",
  mis: "mett",
  mise: "mett",
  ecrit: "ecri",
  fait: "fair",
  faite: "fair",
  ouvert: "ouvr",
  rendu: "rend",
  peint: "pein",
};
/** Le début des mots qui comptent : « j'ai sorti les poubelles » rejoint « Sortir les poubelles ». */
export const stems = (text: string, ignored?: Set<string>) =>
  plain(text)
    .split(" ")
    .filter(
      (word) =>
        word.length > 2 &&
        !small.has(word) &&
        !ignored?.has(word) &&
        !(valueWords.has(word) && !roots[word]),
    )
    .map((word) => roots[word] ?? word.slice(0, 4));
export const covers = (wide: string[], narrow: string[]) =>
  narrow.length > 0 && narrow.every((stem) => wide.includes(stem));
