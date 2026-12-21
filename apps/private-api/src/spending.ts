import type { Plan } from "@nova/contracts";
import { amounts, plain, unitPrice } from "./french.ts";

// Une dépense dite simplement se lit sans le modèle, quand il ne l'a pas reconnue.

const paid =
  /^(?:(?:ok|nova|bon|euh),? )*j['\u2019]ai (?:payé|dépensé|mis) \d+(?:[.,]\d{2})? ?(?:\$|dollars?|piastres?|piasses?) (?:de |d['\u2019]|du |des |en |pour |chez |au |aux |à la |à l['\u2019])(.+?)[.!\s]*$/i;
const link =
  "(?:de la |de l['\\u2019]|de |d['\\u2019]|du |des |en |pour |chez |au |aux |à la |à l['\\u2019])";
const article = /^(?:le |la |les |l['\u2019]|un |une |mon |ma |mes )/i;
const when =
  /(?:,? (?:avant[- ]hier|hier|aujourd['\u2019]hui|tantôt|(?:à|ce|cet|cette|en) (?:matin|midi|soir|après-midi|matinée|soirée)|matin|soir))+$/i;
// « Avec un billet de 50 », « parce que... » : la phrase dit autre chose qu'un nom.
const more =
  /\d|[^\p{L}'\u2019 -]|(?:^| )(?:avec|que|qui|parce|mais|sans|pas|puis|pis|sur|contre)(?: |$)/u;

/** « J'ai payé 60 $ d'essence et de lave-auto » : un montant, un nom, rien d'autre. */
export function spent(said: string): Plan | undefined {
  const { cents, broken, foreign } = amounts(said);
  if (cents.length !== 1 || broken || foreign || unitPrice(said)) return;
  const name = paid.exec(said.trim())?.[1].replace(when, "");
  if (!name || more.test(name) || name.split(" ").length > 6) return;
  const label = name
    .split(new RegExp(` et ${link}?`, "i"))
    .map((part) => part.replace(article, ""))
    .join(" et ");
  return {
    decision: "executer",
    actions: [{ name: "add_expense", label, amount: cents[0] / 100 }],
  };
}

/** « Combien j'ai mis chez Maxi ? » : un total, même si le modèle ne l'a pas vu. */
export const counted = (said: string): Plan | undefined =>
  /^(?:(?:ok|nova|bon|euh) )*combien (?:que |est ce que )?(?:j ai|ai je|on a|ca m a|ca nous a) (?:mis|paye|depense|coute|debourse)\b/.test(
    plain(said),
  )
    ? { decision: "executer", actions: [{ name: "sum_expenses" }] }
    : undefined;
