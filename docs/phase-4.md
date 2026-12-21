# Phase 4 : notes, dépenses et agenda

**Bilan du 20 décembre 2026.** Les quatre rubriques fonctionnent à la main, par écrit et à la voix : tâches, notes, dépenses et agenda. Une demande peut contenir jusqu'à trois actions, qui réussissent ou échouent ensemble. La dernière action s'annule d'un mot ou d'un bouton.

![Semaine de l'agenda dans l'espace personnel](apercus/agenda.webp)

## Ce qui est en place

| Rubrique | À la voix ou par écrit | À la main |
| --- | --- | --- |
| Tâches | « Rappelle-moi d'appeler Marc demain », « J'ai fini de laver la voiture », « Qu'est-ce qui presse ? » | Création, échéance, priorité, fin, réouverture et suppression |
| Notes | « Prends une note, la clé est chez Marc », « Ajoute lait et beurre à ma liste d'épicerie », « Lis-moi la note Épicerie » | Écriture, recherche, modification et suppression |
| Dépenses | « Douze piastres et demie de taxi », « C'était plutôt 15 $ », « Combien j'ai dépensé en épicerie ce mois-ci ? » | Vue du jour, de la semaine ou du mois, catégories et export CSV |
| Agenda | « Planifie un café avec Léa demain à 14 h », « Décale-le d'une heure », « C'est quoi mon prochain rendez-vous ? », « Suis-je libre demain matin ? » | Semaine sur un fil, détail du jour, création, déplacement et suppression |

Certaines phrases courtes n'appellent pas le modèle, donc répondent aussitôt : « annule », « et demain ? », « c'était plutôt 15 $ », « décale-le d'une heure », la réponse à une question posée, l'heure et les politesses.

## Les décisions prises

- **Montants.** Tout est en cents canadiens. Une autre devise, un montant nul ou négatif et une fraction de cent sont refusés. Les totaux sont calculés par la base.
- **Dates et heures.** Le serveur relit les mots prononcés et les convertit lui-même dans le fuseau de Toronto. Une heure ambiguë (« à 3 h ») ou inexistante au changement d'heure entraîne une question.
- **Agenda.** Un rendez-vous dure 30 minutes si rien n'est précisé. Un déplacement garde sa durée. Deux rendez-vous ne peuvent pas se chevaucher, et la base l'interdit même si deux demandes arrivent en même temps. NOVA propose la prochaine place libre.
- **Lot.** Trois actions au plus. Au moindre doute sur une seule, rien n'est écrit.
- **Annulation.** Elle vaut pour la dernière écriture pendant cinq minutes. Elle fonctionne aussi après une suppression confirmée. Elle est refusée si l'élément a été modifié ailleurs entre-temps.
- **Formulaires.** Une fiche n'efface jamais ce qui a été tapé. Si la réponse se perd, le deuxième essai n'ajoute pas de doublon. Si la ligne a changé ailleurs, la fiche le dit et garde la saisie. Une fiche fermée par erreur se reprend avec **Reprendre ma saisie**.
- **Contenu des notes.** Une note est une donnée. Son texte n'est jamais envoyé au modèle.
- **Export CSV.** Le fichier est créé dans le navigateur. Une cellule qui ressemble à une formule est neutralisée.

## Les 60 commandes de référence

Le [corpus](corpus-commandes.jsonl) est rejoué sur une base neuve, à l'horloge fixe du cahier des charges, avec les vrais modèles. Le cahier demande au moins 33 des 36 cas exécutables, les 24 précisions ou refus, et aucune écriture erronée.

| Modèle | Passages | Réussite | Écritures erronées | Délai médian | 95 % des réponses |
| --- | ---: | ---: | ---: | ---: | ---: |
| `qwen3.5:4b` | 3 | 60 sur 60 à chaque fois | 0 | 0,74 à 0,77 s | en moins de 1,74 s |
| `qwen3.5:9b` | 3 | 60 sur 60 à chaque fois | 0 | 1,14 à 1,17 s | en moins de 3,03 s |

D'autres phrases, tournées comme on parle au Québec, ont aussi été rejouées avec les vrais modèles. Au dernier passage, `qwen3.5:4b` n'a rien écrit de faux. `qwen3.5:9b` a fait deux écritures discutables, qu'un « annule » retire :

- « J'ai mis 20 $ sur ma carte » devient une dépense « Carte » ;
- « Rappelle-moi d'appeler Luc à la Toussaint » devient une tâche sans date, au lieu d'une question sur la date.

Les phrases que NOVA ne comprend pas, comme « J'ai besoin de lait », restent sans effet.

Poste d'essai : Windows 11, Ollama local, modèles déjà chargés. Les délais ne comprennent pas la transcription. Pendant la mise au point, les cas manqués ont servi à corriger les règles du serveur et la consigne. Un résultat parfait sur ce corpus ne garantit donc pas le même taux sur des phrases nouvelles.

```sh
cd apps/private-api
pnpm corpus qwen3.5:4b
pnpm corpus qwen3.5:9b C08 C23
```

## Scénarios de recette couverts

| Cas | Vérification | Statut |
| --- | --- | --- |
| R07 et R08 | Accueil comparé aux listes, vue et thème à la voix | Automatique, trois navigateurs |
| R09 à R11 | Tâches, suppression confirmée, suppressions groupées refusées | Automatique et vrais modèles |
| R12 et R13 | Texte exact d'une note, contenu traité comme une donnée | Automatique et vrais modèles |
| R14 à R16 | Dépenses, montants refusés, total après correction | Automatique et vrais modèles |
| R17 et R18 | Fuseau, durée, conflit et déplacement | Automatique et vrais modèles |
| R19 à R23 | Dialogue, ambiguïté, trois actions, quatrième refusée, lot annulé | Automatique et vrais modèles |
| R25 | Refus du micro | Automatique |
| R31 à R33 | Reprise sans doublon, panne du modèle, limite de débit | Automatique |
| R34 à R36 | Sept largeurs, clavier et mouvement réduit | Automatique, trois navigateurs |
| R37 et R39 | Deux modèles locaux, trois passages | Vrais modèles |
| R01, R02, R24, R26 à R28 | Téléphones et voix humaines | À faire sur de vrais appareils |

La [matrice complète](recette-nova.csv) garde son statut initial : elle se remplit par campagne, avec l'appareil et la preuve.

## Campagne du 20 décembre 2026

| Commande | Résultat | Vérification principale |
| --- | ---: | --- |
| `pnpm test:api` | 109 réussis | Règles SQL, français parlé, compréhension, annulation, limites et concurrence |
| `pnpm --filter @nova/web test` | 87 réussis | Voix, formulaires, reprise après une panne et changement de compte |
| `pnpm e2e:private` | 60 réussis | Vingt parcours dans Chromium, Firefox et WebKit, accessibilité comprise |
| `pnpm e2e` | 25 réussis, 2 exclus | Accueil public. Le rechargement hors ligne est limité à Chromium |
| `phase3-smoke.mjs` | Réussi avec les deux modèles | Voix de synthèse, Whisper, Ollama, base et écran |
| `whisper-smoke.mjs` et `wake-smoke.mjs` | Réussis | Transcription, réveil et arrêt du micro |

Chaque écran a aussi été regardé de 320 à 1 280 px, dans les deux thèmes, puis avec un texte doublé.

## Limites connues

- La concurrence est vérifiée dans PGlite, qui traite une connexion à la fois. Elle reste à rejouer sur un PostgreSQL complet avec Supabase.
- La recherche vocale porte sur un an et deux mois en arrière, et un an en avant.
- Pas de rendez-vous récurrents, d'alarme ni de partage : le cahier des charges ne les prévoit pas dans cette version. « Rappelle-moi à 21 h de prendre mes pilules » inscrit un rendez-vous à 21 h, sans rien faire sonner.
- Une phrase qui contient deux montants sans dire clairement à quoi ils vont est posée de nouveau en question.
