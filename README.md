# NOVA, assistant vocal en français

**Dis « Nova », attends le signal, puis parle comme d'habitude.** NOVA note tes tâches, tes idées, tes dépenses et tes rendez-vous, les retrouve et fait les totaux. Ta voix reste sur ton appareil, et la compréhension se fait sur ton propre ordinateur.

![Accueil de NOVA : commande vocale, saisie et feuille de la journée](docs/apercus/accueil.webp)

## Sommaire

1. [Ce que tu peux demander](#1-ce-que-tu-peux-demander)
2. [Aperçus](#2-aperçus)
3. [Lancer NOVA](#3-lancer-nova)
4. [Ouvrir ton espace](#4-ouvrir-ton-espace)
5. [La voix et le mot d'activation](#5-la-voix-et-le-mot-dactivation)
6. [Architecture](#6-architecture)
7. [Principes](#7-principes)
8. [Vérifier le projet](#8-vérifier-le-projet)
9. [Limites connues](#9-limites-connues)
10. [Ce qui reste à faire](#10-ce-qui-reste-à-faire)
11. [Documents](#11-documents)

## 1. Ce que tu peux demander

| Dis ou écris | Ce que fait NOVA |
| --- | --- |
| « Rappelle-moi d'appeler Marc demain » | Ajoute la tâche avec son échéance |
| « Rajoute lait, pain et beurre à ma liste d'épicerie » | Complète la note, une ligne par article |
| « Douze piastres et demie de taxi » | Inscrit 12,50 $ dans les dépenses du jour |
| « C'était plutôt 15 $ » | Corrige la dernière dépense |
| « Planifie un café avec Léa demain à 14 h » | Réserve 30 minutes, ou propose la prochaine place libre |
| « Décale-le d'une heure » | Déplace le rendez-vous sans changer sa durée |
| « Combien j'ai dépensé en épicerie ce mois-ci ? » | Donne le total calculé par la base |
| « C'est quoi mon prochain rendez-vous ? » | Répond et ouvre l'agenda au bon jour |
| « Suis-je libre demain après-midi ? » | Répond oui, ou nomme ce qui occupe ce moment |
| « Qu'est-ce qui presse ? » | Nomme les tâches en retard, puis les priorités élevées |
| « Annule » | Défait la dernière action |

Tout se fait aussi à la main : chaque rubrique a son formulaire, qui marche même si le modèle est arrêté. L'accueil public, lui, montre les mêmes gestes sur une journée fictive, sans compte.

## 2. Aperçus

| Agenda de la semaine | Dépenses du mois |
| --- | --- |
| ![Agenda de la semaine](docs/apercus/agenda.webp) | ![Dépenses du mois par catégorie](docs/apercus/depenses.webp) |

| Notes | Choix entre deux tâches du même nom |
| --- | --- |
| ![Notes et recherche](docs/apercus/notes.webp) | ![NOVA demande de quelle tâche il s'agit](docs/apercus/taches.webp) |

[Version mobile](docs/apercus/mobile.webp), [thème sombre](docs/apercus/sombre.webp) et [écran de connexion](docs/apercus/connexion.webp).

## 3. Lancer NOVA

Il faut **Node.js 24** et **pnpm 11**. Les versions exactes sont dans [`.node-version`](.node-version) et [`package.json`](package.json). La première installation demande une connexion Internet.

```sh
git clone https://github.com/gotflo/nova.git
cd nova
pnpm install --frozen-lockfile
pnpm dev
```

Ouvre [localhost:3000](http://localhost:3000) pour développer. Pour essayer l'application installable, avec son service worker et ses en-têtes de sécurité, prends la version de production :

```sh
pnpm build
pnpm preview
```

Elle s'ouvre sur [127.0.0.1:4173](http://127.0.0.1:4173). Le serveur n'écoute que cet ordinateur.

## 4. Ouvrir ton espace

La version privée fonctionne avec une base PostgreSQL embarquée, gardée sur ton disque. Elle ne demande ni Docker ni clé d'API. Ses deux comptes servent aux essais : garde-y des données fictives.

1. Installe [Ollama](https://ollama.com) et un modèle :

   ```sh
   ollama pull qwen3.5:4b
   ```

2. Construis puis lance la version privée :

   ```sh
   pnpm build:private
   pnpm preview:private
   ```

3. Ouvre [Mon espace](http://127.0.0.1:4174/espace/). Au premier lancement, deux comptes d'essai sont créés. Leurs mots de passe se trouvent dans `.local/comptes-recette.json`, un fichier exclu de Git : le champ `a` pour `a@example.test`, le champ `b` pour `b@example.test`.

Sans Ollama, l'espace s'ouvre quand même. Seule la commande par phrase est indisponible. Pour utiliser Supabase à la place de la base embarquée, suis le [guide de l'API privée](apps/private-api/README.md).

## 5. La voix et le mot d'activation

1. Touche **Parler**. Au premier usage, le navigateur télécharge Whisper (environ 102 Mo). Tu peux le faire à l'avance dans les réglages.
2. Autorise le micro, attends « Je t'écoute » et parle. Une pause de 1,2 seconde termine la phrase. La capture s'arrête après 5 secondes de silence au départ, ou 15 secondes au total.
3. Le texte entendu et la réponse s'affichent. Si le micro est refusé, la saisie au clavier fait la même chose.

Pour appeler NOVA par son nom, choisis **Activer la veille**, enregistre trois exemples de chaque catégorie (« Nova », « OK Nova », des mots proches, le bruit ambiant), puis entraîne le profil. Ce détecteur est expérimental. Il fonctionne seulement quand l'application est au premier plan, et la quitter coupe le micro.

## 6. Architecture

| Partie | Rôle |
| --- | --- |
| [Interface](apps/web/src/app) | Next.js en export statique, React et TypeScript. Polices Alegreya servies localement |
| [Espace](apps/web/src/components/space) | Connexion, rubriques, formulaires, choix, confirmation et annulation |
| [Voix](apps/web/src/voice) | Mot d'activation avec TensorFlow.js, capture, puis Whisper Base dans un worker |
| [API privée](apps/private-api) | Serveur Node.js sur la boucle locale, session par cookie HttpOnly |
| [Compréhension](apps/private-api/src/resolve.ts) | Vérifie chaque valeur proposée par le modèle avant d'écrire |
| [Français parlé](apps/private-api/src/french.ts) | Nombres en lettres, montants, dates, heures et fuseau de Toronto |
| [Contrats](packages/contracts/src/index.ts) | Formats partagés et contrôlés avec Zod |
| [PostgreSQL](supabase/migrations) | Isolation par compte, transactions, conflits d'agenda et purge |
| [Fonction Edge](supabase/functions/nova) | Démonstration publique anonyme, avec la même validation |

Une demande suit toujours le même chemin : voix, texte, proposition du modèle, vérification par le serveur, transaction, puis réponse lue dans la base.

## 7. Principes

- **Le modèle propose, le serveur décide.** Une date, un montant ou un nom qui n'a pas été prononcé n'est jamais écrit.
- **Une question plutôt qu'une erreur.** Au moindre doute, rien n'est modifié et NOVA demande une précision.
- **Effacer demande un geste.** Une suppression se confirme au bouton, un élément à la fois. La dernière action s'annule.
- **Tes données restent chez toi.** Le son ne quitte pas l'appareil. Le modèle ne reçoit ni tes notes, ni tes tâches, ni ton nom.
- **Coût nul.** Aucun service payant n'est appelé.

## 8. Vérifier le projet

| Commande | Ce qu'elle fait |
| --- | --- |
| `pnpm typecheck` et `pnpm lint` | Types et règles de code |
| `pnpm test` | Tests de l'interface, du serveur et de la base |
| `pnpm check:edge` | Contrôle de la fonction Edge avec Deno |
| `pnpm build` puis `pnpm e2e` | Accueil public dans Chromium, Firefox et WebKit |
| `pnpm build:private` puis `pnpm e2e:private` | Espace privé dans les trois navigateurs, avec axe |
| `pnpm --filter @nova/private-api corpus` | Les 60 commandes de référence avec le vrai modèle |

Avant les essais de navigateur, installe-les une fois : `pnpm --filter @nova/web exec playwright install chromium firefox webkit`.

Dernière campagne, le 20 décembre 2026, sous Windows 11 :

| Campagne | Résultat |
| --- | --- |
| Serveur et base | 109 tests réussis |
| Interface | 87 tests réussis |
| Espace privé dans trois navigateurs | 60 parcours réussis |
| Accueil public dans trois navigateurs | 25 parcours réussis, 2 réservés à Chromium |
| Commandes de référence | 60 sur 60, trois fois de suite, avec chacun des deux modèles |

Le détail se trouve dans le [rapport de phase 4](docs/phase-4.md).

## 9. Limites connues

- L'installation sur iPhone et Android et la précision avec de vraies voix ne sont pas encore mesurées.
- Whisper Base confond parfois des homophones. NOVA pose alors une question, mais il faut répéter.
- Rien ne sonne. « Rappelle-moi à 21 h » inscrit un rendez-vous, sans alarme, et rien ne se répète d'une semaine à l'autre.
- Le profil du mot d'activation reste dans le navigateur après la déconnexion. Il s'efface dans **Configurer le réveil vocal**.
- La compréhension demande un ordinateur capable de faire tourner Ollama. La démonstration publique se limite à des exemples.
- La base embarquée sert une personne à la fois. Les essais de concurrence sur un PostgreSQL complet restent à faire.

## 10. Ce qui reste à faire

| Étape | État |
| --- | --- |
| 1. Voix et installation | Fonctionne sur ordinateur. À valider sur téléphone |
| 2. Comptes, base et API | Fait en local. À valider avec Supabase complet et Turnstile |
| 3. Tâches et modèle local | Fait |
| 4. Notes, dépenses et agenda | Fait |
| 5. Trois moteurs au choix | À venir : Ollama, Qwen3 sur Hugging Face et OpenAI facultatif, désactivé par défaut |
| 6. Adaptation de Qwen3 | À venir |
| 7 à 9. Démonstration publique, recette et livraison | À venir |

## 11. Documents

- [Cahier des charges](docs/NOVA-cahier-des-charges.md), aussi en [PDF](docs/NOVA-cahier-des-charges.pdf)
- [Phase 1 : voix et installation](docs/phase-1.md)
- [Phase 2 : comptes, base et API](docs/phase-2.md)
- [Phase 3 : tâches et modèle local](docs/phase-3.md)
- [Phase 4 : notes, dépenses et agenda](docs/phase-4.md)
- [Les 56 scénarios de recette](docs/recette-nova.csv)
- [Les 60 commandes de référence](docs/corpus-commandes.jsonl), réservées à l'évaluation
