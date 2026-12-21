# API privée

Depuis la racine, exécuter `pnpm build:private`, puis `pnpm preview:private`.
Le [serveur](src/start.ts) sert l'export privé et les routes `/api/v1` depuis
[127.0.0.1:4174](http://127.0.0.1:4174/espace/). La variable `NOVA_PORT`
permet de changer le port. L'écoute réseau reste sur la boucle locale.

## Deux configurations

- **Recette embarquée**. Sans paramètres Supabase, [PGlite](src/fixture.ts)
  applique les migrations dans `.local/pglite` et crée deux comptes fictifs.
  Les mots de passe aléatoires sont lisibles dans `.local/comptes-recette.json`.
  Ne jamais réutiliser ces identifiants ou y déposer des données réelles.
  Le redémarrage invalide les sessions de recette.
- **Supabase local**. Renseigner ensemble `NOVA_SUPABASE_URL` et
  `NOVA_PUBLISHABLE_KEY` dans l'environnement du processus Node.
  Utiliser deux comptes précréés dans Auth. Le serveur délègue alors la
  connexion à Supabase et les appels SQL à PostgREST avec le jeton du demandeur.
  Aucun repli vers les comptes locaux si Supabase est indisponible.

Le navigateur reçoit un cookie de session HttpOnly, SameSite Strict, limité à
`/api/v1` et à une heure. L'accès local HTTP est réservé à la recette.
La [validation](../../supabase/functions/_shared/api.ts) est commune au point
d'entrée Edge.

## Comprendre une demande

| Fichier | Rôle |
| --- | --- |
| [ollama.ts](src/ollama.ts) | Consigne, schéma fermé et appel à Ollama sur la boucle locale |
| [dialogue.ts](src/dialogue.ts) | Ce qui se comprend sans le modèle : annuler, répondre, corriger, choisir |
| [french.ts](src/french.ts) | Nombres, montants, dates et heures dits en français |
| [resolve.ts](src/resolve.ts) | Vérifie chaque valeur et transforme les noms en identifiants |
| [target.ts](src/target.ts) | Retrouve la ligne dont on parle, ou demande laquelle |
| [questions.ts](src/questions.ts) | « C'est quand ? », « Suis-je libre ? », « Qu'est-ce qui presse ? » |
| [spending.ts](src/spending.ts) | Dépenses simples lues sans le modèle |
| [lot.ts](src/lot.ts) | Découpe une phrase qui contient plusieurs actions |
| [agenda.ts](src/agenda.ts) | Créneaux, durées et conflits |
| [wording.ts](src/wording.ts) | Toutes les phrases que NOVA répond |
| [assistant.ts](src/assistant.ts) | Contexte de la session, confirmation, annulation et écriture |

La consigne contient des exemples de formulation. Les valeurs du
[corpus](../../docs/corpus-commandes.jsonl) n'y figurent pas.

| Route privée | Effet |
| --- | --- |
| `POST /api/v1/commands` | Phrase tapée ou transcrite, modèle permis et identifiant unique |
| `POST /api/v1/records` | Action d'un formulaire, sans modèle |
| `GET /api/v1/period/{du}/{au}` | Rendez-vous, dépenses et total d'une période |
| `GET /api/v1/items/{nature}/{id}` | Version actuelle d'une ligne, pour reprendre une fiche modifiée ailleurs |
| `POST /api/v1/choices` | Réponse à « De quelle tâche parles-tu ? » |
| `POST /api/v1/confirmations` | Accord ou refus d'une suppression, avec un jeton de 60 secondes |
| `POST /api/v1/undo` | Défait la dernière écriture pendant cinq minutes |
| `POST /api/v1/context` | Vide la conversation en cours |
| `POST /api/v1/model` | Charge d'avance un des deux modèles permis |

## À savoir

- Un cookie ne distingue pas les ports. Un autre programme servi sur
  `127.0.0.1` pourrait recevoir celui de NOVA. Éviter d'ouvrir l'espace en même
  temps qu'un site local dont on ignore la provenance.
- Le serveur accepte trente connexions par minute, tous comptes confondus. Au-delà,
  chacun attend une minute.

## Contrôles

`pnpm test:api` utilise des bases isolées en mémoire et des réponses HTTP
simulées. Après compilation, `pnpm e2e:private` lance son propre serveur sur
le port 4184 avec deux mots de passe éphémères et sans trace de formulaire.
Les 60 commandes de référence se rejouent avec le vrai modèle par
`pnpm corpus qwen3.5:4b`, suivi au besoin des cas voulus (`C08 C23`).

Rapports : [phase 2](../../docs/phase-2.md), [phase 3](../../docs/phase-3.md) et
[phase 4](../../docs/phase-4.md).
