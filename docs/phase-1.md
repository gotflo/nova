# Phase 1 : parcours vocal et installation

**État au 19 décembre 2026.** L'export statique fonctionne sur le poste de développement. La reconnaissance du mot avec des locuteurs indépendants et l'installation sur deux téléphones restent à valider. Les aperçus de tâches, de notes, d'agenda et de dépenses utilisent des données fictives.

## Vérifications effectuées

| Contrôle | Observation | Portée |
| --- | --- | --- |
| Installation des dépendances | Fichier de verrouillage accepté avec `--frozen-lockfile` | Node.js 24.24.0, pnpm 11.25.0 |
| Qualité du code | Types, ESLint et compilation Next.js réussis | Export statique avec Webpack |
| Vitest et Testing Library | 42 tests réussis dans 7 fichiers | Capture, détection, transcription, annulation, consentement et exemples |
| Playwright | 25 réussites sur 27 combinaisons définies | Chromium, Firefox et WebKit sous Windows. Le rechargement par le service worker hors ligne est réservé à Chromium, soit 2 combinaisons exclues |
| Interface | Aucun débordement horizontal détecté entre 320 et 1 280 px aux sept largeurs prévues | Thèmes clair et sombre vérifiés par axe-core sur la page d'accueil |
| HTTPS | Manifeste servi avec le statut 200 et certificat de test vérifié localement | Boucle locale, sans publication ni ajout de certificat au système |
| Transcription | Les deux phrases de contrôle ont été reconnues. Aucune requête audio détectée | Voix de synthèse française sous Windows. Chromium et modèle Whisper réels |
| Réveil | 12 prises, entraînement local, déclenchement de la dictée, interruption de page et suppression du profil réussis. Les 14 pistes se sont arrêtées | Quatre signaux artificiels. La précision sur une voix humaine demeure inconnue |

Les tests de navigateur vérifient les fonctions disponibles à cette étape. La [matrice globale](recette-nova.csv) conserve son statut initial tant que chaque scénario complet n'a pas été exécuté sur la cible prévue.

## Reproduire les essais vocaux

Depuis la racine, installer les dépendances et les navigateurs selon le [README](../README.md). Dans un premier terminal, lancer `pnpm build` puis `pnpm preview`. Dans un deuxième terminal, exécuter les commandes suivantes. La synthèse des phrases nécessite Windows PowerShell et une voix SAPI française installée.

```sh
cd apps/web
node scripts/whisper-smoke.mjs --url http://127.0.0.1:4173
node scripts/wake-smoke.mjs
```

Le premier script remplace le périphérique d'entrée par une voix de synthèse, clique sur « Parler », vérifie le texte et l'arrêt des pistes, puis recommence après rechargement. Il refuse les envois avec corps et les destinations imprévues. Sans l'option `--url`, il teste le worker isolé et mesure séparément préparation et transcription.

| Phrase synthétique | Texte observé dans l'interface | Temps total du dernier essai | Requêtes Hugging Face observées |
| --- | --- | ---: | ---: |
| Douze dollars et cinquante sous. | 12 dollars et 50 sous. | 15,35 s | 8 |
| Demain à dix-huit heures. | Demain à 18h | 8,80 s | 0 |

Ces durées vont du clic à l'affichage du texte. Elles incluent la parole, la détection du silence et le chargement éventuel du modèle. Les deux essais utilisent des phrases différentes. Ils ne permettent pas de calculer le gain attribuable au cache ni le délai au 95e centile.

Le second script alimente le détecteur avec des fréquences distinctes. Il teste l'enchaînement des états et les arrêts du micro. Il ne valide ni l'accent québécois, ni le bruit ambiant, ni la détection de personnes inconnues.

## Installation à valider sur téléphone

Pour tester l'export sur un réseau privé, utiliser un certificat HTTPS reconnu par le téléphone et correspondant au nom de l'hôte. L'aperçu accepte les variables `NOVA_HOST` pour l'interface réseau, `NOVA_CERT` et `NOVA_KEY` pour les chemins absolus du certificat et de la clé. Puis lancer `pnpm preview:https` sur le port 3443 par défaut. Les fichiers de certificat locaux sont exclus du dépôt. Une autre possibilité lors de la phase de livraison sera de publier uniquement `apps/web/out` sur Cloudflare Pages.

| Cas | Manipulation | Preuve attendue |
| --- | --- | --- |
| R01 et R02 | Sur Android avec Chrome puis sur iPhone avec Safari, installer depuis le navigateur. Fermer et rouvrir par l'icône. | Lancement autonome, micro coupé, marges sûres, versions système et navigateur |
| R03 | Couper le réseau en cours de saisie, recharger, rétablir le réseau et revenir à l'accueil. | Page de secours et absence de rejeu. La vérification de persistance attend la base |
| R24 à R26 | Refuser puis autoriser le micro. Tester Parler, la veille, la perte du premier plan, le verrouillage et l'arrêt manuel. | Aucun son transmis, pistes coupées et aucun redémarrage implicite |
| R27 | Pour chaque mot et appareil, faire intervenir cinq personnes distinctes de celles ayant entraîné le profil. Chacune réalise dix essais au calme et dix avec bruit. Puis diffuser une heure de paroles sans le mot. | Au moins 45 sur 50 au calme et 40 sur 50 avec bruit. Un faux réveil par heure au plus |
| R28 | Vérifier le montant et la date avec plusieurs accents, avec puis sans cache. Répéter 30 ordres après chargement. Tester le clavier en cas de panne. | Texte, taux d'erreur et délai au 95e centile. Objectif de 5 s après chargement |
| R35 et R36 | Agrandir à 200 %, naviguer au clavier, tester la réduction des animations, VoiceOver et TalkBack. | Focus visible, annonces lisibles et retour du focus après fermeture |

### Fiche à remplir par appareil

Consigner le modèle de téléphone, la version du système, le navigateur, le mot testé, les compteurs de détection, les délais de chargement à froid et en cache, la durée de transcription et les erreurs. Relever la mémoire si accessible, la chauffe et la variation de batterie sur 15 minutes. Utiliser des phrases fictives et conserver uniquement les mesures agrégées.

Si « Nova » échoue, évaluer « OK Nova » dans les mêmes conditions. Si aucun mot n'atteint les seuils, conserver le bouton « Parler » pour la démonstration. Si la transcription locale échoue, conserver la saisie au clavier. Le branchement des moteurs de compréhension et l'adaptation de Qwen relèvent des phases ultérieures.
