/** Un guillemet, une heure ou un montant ne se coupe jamais en bout de ligne. */
export const typeset = (text: string) =>
  text
    .replace(/« /g, "«\u00a0")
    .replace(/ (?=[»?!:;$])/g, "\u00a0")
    .replace(/(?<=\d) (?=h\b)|(?<=\dh|\d h|\d\u00a0h) (?=\d)/g, "\u00a0");
