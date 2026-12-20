# API privée · Phase 2

Depuis la racine, exécuter `pnpm build:private`, puis `pnpm preview:private`.
Le [serveur](src/start.ts) sert l’export privé et les routes `/api/v1` depuis
[127.0.0.1:4174](http://127.0.0.1:4174/espace/). La variable `NOVA_PORT`
permet de changer le port. L’écoute réseau reste sur la boucle locale.

## Deux configurations

- **Recette embarquée**. Sans paramètres Supabase, [PGlite](src/fixture.ts)
  applique les migrations dans `.local/pglite` et crée deux comptes fictifs.
  Les mots de passe aléatoires sont lisibles dans `.local/comptes-recette.json`.
  Ne jamais réutiliser ces identifiants ou y déposer des données réelles.
  Le redémarrage invalide les sessions de recette.
- **Supabase local**. Renseigner ensemble `NOVA_SUPABASE_URL` et
  `NOVA_PUBLISHABLE_KEY` dans l’environnement du processus Node.
  Utiliser deux comptes précréés dans Auth. Le serveur délègue alors la
  connexion à Supabase et les appels SQL à PostgREST avec le jeton du demandeur.
  Aucun repli vers les comptes locaux si Supabase est indisponible.

Le navigateur reçoit un cookie de session HttpOnly, SameSite Strict, limité à
`/api/v1` et à une heure. L’accès local HTTP est réservé à la recette.
La [validation](../../supabase/functions/_shared/api.ts) est commune au point
d’entrée Edge. Les actions métier et les fournisseurs IA ne sont pas activés.

## Contrôles

`pnpm test:api` utilise des bases isolées en mémoire et des réponses HTTP
simulées. Après compilation, `pnpm e2e:private` lance son propre serveur sur
le port 4184 avec deux mots de passe éphémères et sans trace de formulaire.
Voir le [rapport de phase 2](../../docs/phase-2.md).
