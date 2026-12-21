# Phase 2 : comptes, base de données et API

**Bilan du 20 décembre 2026.** Les deux comptes privés et les politiques PostgreSQL ont été vérifiés localement. Les parcours Supabase Auth, PostgREST et Turnstile restent à confirmer sur la pile complète. À la fin de cette étape, l'espace permettait de consulter des notes et des tâches. Les modifications et les modèles de compréhension sont venus ensuite, avec la [phase 3](phase-3.md) et la [phase 4](phase-4.md).

![Écran de connexion à l'espace personnel](apercus/connexion.webp)

[Voir la déconnexion sur petit écran](apercus/deconnexion-mobile.webp) ou [essayer la version privée](../README.md#4-ouvrir-ton-espace)

## Environnements

| Version | Interface | Identité et données |
| --- | --- | --- |
| Accueil | `pnpm build` puis `pnpm preview`, port 4173 | Exemples de phase 1, comptes désactivés par défaut |
| Privée | `pnpm build:private` puis `pnpm preview:private`, port 4174 | Deux comptes de recette PGlite ou Supabase Auth local explicitement configuré |
| Démo publique | Export configuré avec une URL Edge et une clé publique Turnstile | Visiteur anonyme, jeton en mémoire, données fictives et purge programmée. Aucun accès au PC |

La [configuration privée](../apps/private-api/README.md) et la [configuration publique](../supabase/README.md) ont des destinations distinctes. La PWA publique ne contient aucune clé d'administration ni adresse du serveur privé. Aucune connexion payante n'est nécessaire.

## Chemin d'une demande

1. Le serveur contrôle la méthode et l'origine. Le parcours privé utilise un cookie HttpOnly. Une visite publique commence par un défi Turnstile et emploie ensuite un jeton anonyme.
2. L'API identifie la personne à partir de sa session. Un identifiant de propriétaire dans le corps d'une demande est refusé. Le client Supabase utilise les droits du demandeur.
3. PostgreSQL vérifie le propriétaire, le type de compte et la session encore active. Les tables métier protègent les lectures et les écritures par ligne. Seules les colonnes nécessaires à l'interface sortent de l'API.
4. La déconnexion retire le contenu de l'écran, interrompt l'accès et avertit les autres onglets privés. Le retour arrière ou la restauration de la page déclenche un nouveau contrôle. Si la déconnexion échoue, le contenu reste masqué et le bouton de nouvelle tentative reste disponible.

### Contrat HTTP partagé

Le préfixe est `/api/v1` sur le serveur Node.js et `/functions/v1/nova/api/v1` sur le projet de démo.

| Route | Portée et résultat |
| --- | --- |
| `POST /auth/login` | Privé. Courriel et mot de passe d'un compte précréé, puis cookie de session |
| `POST /auth/demo` | Public. Preuve Turnstile obligatoire et ouverture d'une session anonyme |
| `GET /space` | Profil, notes et tâches du propriétaire. Réponse sans mise en cache |
| `POST /auth/logout` | Révocation de la session utilisée et fermeture locale |
| `POST /commands` | Validation du texte, du mode et de l'identifiant unique. En public, seuls des exemples prédéfinis avec accord explicite sont admis |
| `GET /commands/{id}` | Résultat accessible uniquement au propriétaire de la demande |

Le champ de l'espace oriente la personne vers Notes ou Tâches localement. L'API de commandes teste séparément la validation d'aperçus de navigation. Elle répond avec `simulated: true` et ne contacte aucun fournisseur IA. Un rejeu identique retrouve le même résultat. Changer la cible en conservant l'identifiant renvoie un conflit HTTP 409. Les quotas sont de cinq aperçus par minute et par session et de dix par démo. Une indisponibilité ne produit aucune écriture différée.

### Conservation

Les profils, tâches, notes, dépenses, événements et références de commande sont créés par les deux premières [migrations](../supabase/migrations). Les montants sont en cents canadiens, les événements utilisent des instants avec fuseau et les modifications incrémentent la version des lignes.

La session d'accès est limitée à une heure dans la configuration prévue. Les lignes d'une démo sont illisibles dès 24 heures. La maintenance nettoie ensuite les comptes temporaires et les données associées, puis les traces âgées de sept jours. Le contrôle d'échéance ne dépend pas du prochain passage du nettoyage. La fonction doit être planifiée avec `pg_cron` ou par un processus de maintenance. Le serveur de recette local l'exécute toutes les cinq minutes.

## Résultats de la campagne locale

| Commande | Résultat | Vérification principale |
| --- | ---: | --- |
| `pnpm test` côté Web | 52 réussis | Voix, contrats, saisie, sessions, états de chargement et déconnexion |
| `pnpm test:api` inclus dans `pnpm test` | 23 réussis | 10 tests PostgreSQL, 7 tests du point d'entrée partagé et 6 tests de l'adaptateur Supabase |
| `pnpm e2e:private` | 18 réussis | Six parcours dans Chromium, Firefox et WebKit, avec deux identités fictives |
| `pnpm e2e` | 25 réussis, 2 exclus | Vérifications de l'accueil. Le rechargement hors ligne via service worker est limité à Chromium |

**118 tests réussis** sur les versions locales. Le lint Web, la vérification TypeScript, le contrôle Deno et les deux compilations ont réussi. Les exports privé et standard ont chacun passé un contrôle de 72 fichiers portant sur la taille, le format et des marqueurs de secrets ou de données de recette.

- **R04**. Le lien direct vers Notes exige une session et le rechargement conserve le compte connecté.
- **R05**. B ne voit ni « Repère A » ni « Dossier Azur ». Les accès croisés et la réaffectation du propriétaire sont bloqués au niveau de PostgreSQL.
- **R06**. L'historique, l'onglet voisin et la reconnexion ne révèlent plus la note après déconnexion. Un identifiant de session révoqué ne donne plus accès aux lignes.
- **R55 partiel**. Les essais locaux couvrent les requêtes interdites, le consentement, les erreurs de service et les quotas. Les réponses du service Supabase sont simulées. Le contrôle réel du CAPTCHA n'a pas été effectué.

Deux essais vocaux complémentaires ont aussi réussi. **Whisper Base** a transcrit « 12 dollars et 50 sous » puis « Demain à 18h » sur une voix synthétique. Le second essai n'a nécessité aucune requête vers Hugging Face. Le détecteur a été entraîné sur douze signaux artificiels et les quatorze pistes de test se sont arrêtées. Ces contrôles ne mesurent pas la précision de voix humaines.

## Limites et suite

Docker et Podman sont absents du poste. PGlite exécute les migrations et les règles SQL dans PostgreSQL embarqué avec un schéma Auth local de recette. Il ne reproduit pas la concurrence entre plusieurs processus PostgreSQL. Aucune instance Supabase hébergée, liaison distante Ollama ou publication Cloudflare Pages n'a été créée.

Avant la démo publique, rejouer les contrôles d'isolation et de révocation avec Supabase Auth et PostgREST, tester Turnstile, vérifier la purge planifiée, puis compléter la recette sur les téléphones cibles. Les tests locaux ne clôturent pas les scénarios de la [matrice globale](recette-nova.csv) qui dépendent de ces environnements.
