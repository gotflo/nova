# Environnement de démonstration · Phase 2

Les migrations PostgreSQL et les politiques RLS iront dans `migrations/`.
La fonction `functions/nova` recevra uniquement le texte, après consentement,
via `/functions/v1/nova/api/v1/commands`. Elle devra valider les mêmes contrats que
l’API privée et isoler chaque visite. Aucun accès au PC ou à GPT depuis la démo.
Aucun projet distant n’est requis en phase 1.
