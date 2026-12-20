# NOVA · Assistant vocal en français

**Dis « Nova », attends le signal, puis demande « Ouvre mes notes ».** NOVA reconnaît le mot d’activation, transcrit ta voix et ouvre un aperçu dans le navigateur. L’audio reste sur ton appareil.

[Démo locale](#lancer-nova) · [Version mobile](docs/apercus/mobile.png) · [Thème sombre](docs/apercus/sombre.png) · [Résultats des essais](docs/phase-1.md) · [Cahier des charges](docs/NOVA-cahier-des-charges.pdf)

![Accueil de NOVA avec commande vocale, saisie et aperçu de la journée](docs/apercus/accueil.png)

## Ce que tu peux essayer

Cette première version est une **PWA** installable. Elle fonctionne sans compte, sans clé API et sans service d’inférence payant. La transcription et la détection du mot d’activation s’exécutent dans le navigateur. Quelques règles locales permettent de tester la navigation, les dates et les montants sur des données fictives.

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

Le modèle de détection est préparé à la compilation avec contrôle des empreintes des fichiers. Le navigateur récupère les poids de [Whisper Base](https://huggingface.co/onnx-community/whisper-base) à une révision fixée. Le code ne transmet ni le son ni la transcription. L’entraînement du réveil conserve uniquement les paramètres du classificateur dans le stockage local du navigateur.

La déconnexion du réseau suspend les demandes. L’application ne rejoue aucune commande à la reconnexion.

## Vérifier le projet

```sh
pnpm typecheck
pnpm lint
pnpm test
pnpm --filter @nova/web exec playwright install chromium firefox webkit
pnpm build
pnpm e2e
```

Les essais Playwright couvrent l’interface, le clavier, la perte de réseau, le refus du micro, les thèmes et les contrôles axe-core. Les [essais vocaux complémentaires](docs/phase-1.md) utilisent des flux synthétiques sans accéder à un microphone physique.

## Feuille de route

| Étape | État |
| --- | --- |
| 1 · Voix et installation | Prototype opérationnel sur ordinateur. Installation et mesures sur iPhone et Android à valider |
| 2 · Identité, base et API | Prévue. [API privée Node.js](apps/private-api/README.md), [Supabase](supabase/README.md), PostgreSQL et sécurité par ligne |
| 3 et 4 · Actions personnelles | Prévues. Tâches persistantes, notes, dépenses et agenda avec contrôles de confirmation |
| 5 · Trois moteurs interchangeables | Prévue. Qwen sur Ollama, Qwen3 sur Hugging Face et OpenAI facultatif. Comparaison sans écriture |
| 6 · Adaptation de Qwen3 | Prévue. LoRA ou QLoRA sur un jeu séparé du corpus de test |
| 7 à 9 · Démonstration et livraison | Prévues. Cloudflare Pages, recette sur appareils réels, corrections et nouveaux essais |

L’objectif d’hébergement reste de 0 $ dans les limites des offres gratuites. Le mode OpenAI restera privé et désactivé par défaut. Aucun des trois moteurs de compréhension n’est connecté à cette version.

## Documents de référence

- [Cahier des charges modifiable](docs/NOVA-cahier-des-charges.md)
- [Protocole et résultats de la phase 1](docs/phase-1.md)
- [56 scénarios de recette du projet](docs/recette-nova.csv)
- [60 commandes de référence réservées à l’évaluation](docs/corpus-commandes.jsonl)
