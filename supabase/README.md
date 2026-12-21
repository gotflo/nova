# Supabase

## Pile privée

Le [profil de la CLI](config.jsonc) désactive les inscriptions et les sessions
anonymes. Avec un moteur de conteneurs compatible, lancer `pnpm exec supabase start`
depuis la racine. Les [migrations](migrations) utilisent les schémas fournis par
Supabase. Le [bootstrap](local/bootstrap.sql) est strictement réservé au banc
PGlite et ne doit jamais être appliqué à Supabase.

Créer deux utilisateurs privés confirmés dans Auth, sans invitation par courriel.
Le déclencheur SQL crée leurs profils. Placer une note et une tâche fictives
chez le premier et laisser le second vide. Configurer le serveur comme indiqué
dans le [guide de l'API privée](../apps/private-api/README.md). La clé publique
du projet est suffisante. Une clé d'administration est refusée par l'adaptateur.

## Projet distinct de démonstration

La démo publique requiert un environnement distinct de la pile privée.
Ne pas synchroniser sa configuration Auth avec le fichier privé du dépôt.

1. Activer l'extension `pg_cron` avant la deuxième migration. Appliquer les
   migrations dans l'ordre de leurs dates. Les deux dernières servent à l'espace
   privé et refusent les comptes de démonstration. Exposer uniquement le schéma `public` via la Data API.
   Vérifier la tâche `nova-cleanup` et l'exécution effective de la purge.
2. Autoriser les [connexions anonymes](https://supabase.com/docs/guides/auth/auth-anonymous)
   dans Auth, désactiver les fournisseurs inutiles et activer Turnstile. Conserver
   le secret Turnstile uniquement dans les réglages Auth. Tester qu'une requête
   sans preuve valide échoue sur Auth directement.
3. Fournir à la fonction `NOVA_WEB_ORIGIN` avec l'origine HTTPS exacte du site,
   sans chemin ni barre finale. La fonction lit `SUPABASE_URL` et utilise
   `NOVA_PUBLISHABLE_KEY` ou la clé anonyme du runtime. La vérification globale
   du JWT est désactivée pour permettre l'amorçage anonyme. Toutes les lectures et
   commandes vérifient l'utilisateur via Auth, puis la session et les droits en SQL.
4. Déployer la [fonction nova](functions/nova/index.ts) avec sa configuration Deno
   et les contrats partagés. Valider les appels `OPTIONS`, la révocation et les quotas
   en environnement de recette avant publication.
5. Pour compiler le site, définir `NEXT_PUBLIC_NOVA_MODE=public`,
   `NEXT_PUBLIC_NOVA_EDGE=https://<projet>.supabase.co/functions/v1/nova`
   et `NEXT_PUBLIC_TURNSTILE_SITE_KEY` avec la clé de site publique.
   Exécuter `pnpm build` puis utiliser uniquement `apps/web/out`.
   La politique de contenu est générée pour cette destination et Turnstile.

L'accès anonyme dure au plus une heure dans le client et son jeton reste en
mémoire. La [session](https://supabase.com/docs/guides/auth/sessions) est
contrôlée en base. Le profil de démo expire à 24 heures et les traces techniques
sont supprimées après sept jours. Si `pg_cron` n'est pas disponible, prévoir une
exécution périodique de `select nova_private.purge_expired()` par un rôle de
maintenance avant toute ouverture publique.

Les essais locaux des phases [2](../docs/phase-2.md), [3](../docs/phase-3.md) et
[4](../docs/phase-4.md) ne créent aucun projet distant.
