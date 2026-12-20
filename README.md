# NOVA · Assistant vocal en français

**Dis « Nova », attends le signal, puis demande « Ouvre mes notes ».** NOVA reconnaît le mot d’activation, transcrit ta voix et ouvre un aperçu dans le navigateur. L’audio reste sur ton appareil.

[Démo locale](#lancer-nova) · [Espace personnel](#essayer-les-deux-comptes-de-recette) · [Version mobile](docs/apercus/mobile.png) · [Thème sombre](docs/apercus/sombre.png) · [Cahier des charges](docs/NOVA-cahier-des-charges.pdf)

![Accueil de NOVA avec commande vocale, saisie et aperçu de la journée](docs/apercus/accueil.png)

## Ce que tu peux essayer

NOVA est une **PWA** installable. L’accueil vocal fonctionne sans compte, sans clé API et sans service d’inférence payant. La transcription et la détection du mot d’activation s’exécutent dans le navigateur. Quelques règles locales permettent de tester la navigation, les dates et les montants sur des données fictives. La phase 2 ajoute un espace personnel en lecture seule et une démo anonyme configurable.

| Dis ou écris | Résultat attendu |
| --- | --- |
| « Ouvre mes notes » | Affichage de deux notes d’exemple |
| « Nova, ouvre les dépenses » | Aperçu du total et des postes de dépense |
| « Douze dollars et cinquante sous » | Affichage de 12,50 $ CA, sans écriture |
| « Demain à dix-huit heures » | Affichage de l’heure reconnue, sans création d’événement |

Les cases des tâches se cochent en mémoire. Recharger la page réinitialise les données d’exemple. Le thème et le profil vocal personnalisé peuvent rester sur l’appareil.

## Lancer NOVA

Utilise **Node.js 24** et **pnpm 11**. Les versions de référence sont indiquées dans [`.node-version`](.node-version) et [`package.json`](package.json). La première installation nécessite une connexion Internet.

```sh
git clone https://github.com/gotflo/nova.git
cd nova
pnpm install --frozen-lockfile
pnpm dev
```

Ouvre [localhost:3000](http://localhost:3000) pour développer. Pour tester le manifeste, le service worker et les en-têtes de l’export, utilise la version de production.

```sh
pnpm build
pnpm preview
```

L’aperçu s’ouvre sur [127.0.0.1:4173](http://127.0.0.1:4173). L’export statique se trouve dans `apps/web/out`. Le serveur local écoute par défaut sur cet ordinateur uniquement.

### Essayer les deux comptes de recette

Après l’installation, lance la version privée pour tester une vraie session locale, l’isolation des comptes et la déconnexion. Les migrations PostgreSQL sont appliquées dans PGlite. Les identités de recette sont fictives. Cette configuration ne demande ni Docker ni clé Supabase.

```sh
pnpm build:private
pnpm preview:private
```

Ouvre [Mon espace](http://127.0.0.1:4174/espace/). Au premier lancement, le serveur génère deux mots de passe distincts dans `.local/comptes-recette.json`, un fichier local exclu de Git. Le champ `a` correspond à `a@example.test` et le champ `b` à `b@example.test`.

1. Connecte-toi avec A. Dans Notes, vérifie « Repère A ». Dans Tâches, vérifie « Dossier Azur ».
2. Actualise la page, déconnecte-toi puis utilise le bouton Retour. La note doit rester invisible.
3. Connecte-toi avec B. Ses deux listes sont vides. Tape « Ouvre mes notes » pour vérifier la navigation dans cet espace.

L’export privé `apps/web/out-private` reste local. Pour configurer Supabase Auth ou la démonstration publique protégée par Turnstile, consulte le [guide de phase 2](docs/phase-2.md).

### Première commande vocale

1. Lance **Réglages → Préparer Whisper** pour télécharger les fichiers à l’avance, ou touche directement **Parler**. Prévois environ 102 Mo au premier usage, dont 76,9 Mo de poids quantifiés. La mise en cache dépend du navigateur.
2. Autorise le micro et attends « Je t’écoute ». Dicte une phrase, puis fais une pause de 1,2 seconde ou touche **Terminer**. La capture s’arrête au bout de 5 secondes de silence initial ou de 15 secondes au total.
3. Consulte le texte et le résultat. Les durées du chargement et de la transcription sont visibles dans **Réglages**. Si le micro est refusé, le champ de saisie reste disponible.

### Personnaliser le mot d’activation

Choisis **Activer la veille** et donne ton accord. Enregistre trois exemples de chaque catégorie, soit « Nova », « OK Nova », des mots proches et le bruit ambiant. Entraîne le profil, puis active la veille. Choisis le mot à tester dans **Réglages**.

Le détecteur est expérimental. La veille fonctionne uniquement au premier plan. **Couper le micro** ou quitter l’application interrompt l’écoute. Le retour sur la page exige une nouvelle activation. Le profil peut être supprimé dans **Réglages → Gérer le profil vocal**.

## Architecture

| Composant | Responsabilité |
| --- | --- |
| [Interface](apps/web/src/app) | Next.js, React, TypeScript, Tailwind CSS, polices hébergées localement et export statique |
| [Session vocale](apps/web/src/voice/session.ts) | États du micro, annulation, retour en veille et lecture facultative avec une voix française locale |
| [Détection](apps/web/src/voice/wake) | TensorFlow.js Speech Commands, extraction de caractéristiques et apprentissage d’une couche de classification sur l’appareil |
| [Capture](apps/web/src/voice/capture) | AudioWorklet, conversion en PCM mono à 16 kHz et arrêt sur silence |
| [Transcription](apps/web/src/voice/whisper) | Whisper Base multilingue en 8 bits, Transformers.js et WebAssembly dans un Web Worker |
| [Contrats](packages/contracts/src/index.ts) | Validation TypeScript et Zod des textes, modes et destinations |
| [Aperçu](apps/web/src/demo/commands.ts) | Interprétation limitée aux exemples documentés et navigation locale |
| [Espace](apps/web/src/components/space) | Connexion, fermeture de session, contrôle du retour arrière et consultation des données |
| [API privée](apps/private-api) | Serveur Node.js sur la boucle locale, cookie HttpOnly, comptes de recette ou Supabase Auth local |
| [Fonction Edge](supabase/functions/nova) | Session anonyme, contrôle de l’origine, consentement et validation partagée avec le serveur privé |
| [PostgreSQL](supabase/migrations) | Isolation par ligne, contrôle des sessions, quotas, purge et suivi des commandes sans audio ni texte brut |

Le modèle de détection est préparé à la compilation avec contrôle des empreintes des fichiers. Le navigateur récupère les poids de [Whisper Base](https://huggingface.co/onnx-community/whisper-base) à une révision fixée. Le code ne transmet ni le son ni la transcription. L’entraînement du réveil conserve uniquement les paramètres du classificateur dans le stockage local du navigateur.

La déconnexion du réseau suspend les demandes. L’application ne rejoue aucune commande à la reconnexion.

## Vérifier le projet

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm check:edge
pnpm --filter @nova/web exec playwright install chromium firefox webkit
pnpm build
pnpm e2e
pnpm build:private
pnpm e2e:private
```

Les essais Playwright couvrent l’interface, le clavier, la perte de réseau, le refus du micro, les thèmes et les contrôles axe-core. Les [essais vocaux complémentaires](docs/phase-1.md) utilisent des flux synthétiques sans accéder à un microphone physique.

## Feuille de route

| Étape | État |
| --- | --- |
| 1 · Voix et installation | Prototype opérationnel sur ordinateur. Installation et mesures sur iPhone et Android à valider |
| 2 · Identité, base et API | Implémentée et testée localement. Validation restante sur la pile Supabase complète et avec Turnstile réel |
| 3 et 4 · Actions personnelles | Prévues. Tâches persistantes, notes, dépenses et agenda avec contrôles de confirmation |
| 5 · Trois moteurs interchangeables | Prévue. Qwen sur Ollama, Qwen3 sur Hugging Face et OpenAI facultatif. Comparaison sans écriture |
| 6 · Adaptation de Qwen3 | Prévue. LoRA ou QLoRA sur un jeu séparé du corpus de test |
| 7 à 9 · Démonstration et livraison | Prévues. Cloudflare Pages, recette sur appareils réels, corrections et nouveaux essais |

L’objectif d’hébergement reste de 0 $ dans les limites des offres gratuites. Le mode OpenAI restera privé et désactivé par défaut. Aucun des trois moteurs de compréhension n’est connecté à cette version.

## Documents de référence

- [Cahier des charges modifiable](docs/NOVA-cahier-des-charges.md)
- [Protocole et résultats de la phase 1](docs/phase-1.md)
- [Architecture, configuration et résultats de la phase 2](docs/phase-2.md)
- [56 scénarios de recette du projet](docs/recette-nova.csv)
- [60 commandes de référence réservées à l’évaluation](docs/corpus-commandes.jsonl)
