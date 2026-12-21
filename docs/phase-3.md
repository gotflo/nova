# Phase 3 : tâches et compréhension locale

**Bilan du 20 décembre 2026.** Une tâche se crée, se reporte, se termine et se supprime à la main, par écrit ou à la voix. La demande est comprise par un modèle Qwen installé sur l'ordinateur, puis vérifiée par le serveur avant toute écriture. Rien ne sort de la machine.

## Chemin d'une demande

1. Le navigateur transcrit la voix, ou prend le texte tapé, et envoie seulement ce texte.
2. Le serveur privé réserve la demande avec son identifiant unique. Un renvoi du même identifiant retrouve le premier résultat au lieu d'écrire deux fois.
3. Ollama reçoit le texte, la date du jour et un schéma JSON fermé. Il ne reçoit ni les tâches, ni les notes, ni le nom du compte.
4. Le serveur relit chaque valeur proposée : un titre, une date ou une priorité qui n'a pas été prononcée est refusée. Les noms deviennent des identifiants et des numéros de version.
5. PostgreSQL écrit le lot dans une seule transaction, avec les droits de la personne connectée.

Le modèle propose, le serveur décide. Une phrase cachée dans une note ne peut donc rien commander.

## Règles de sécurité

| Règle | Application |
| --- | --- |
| Suppression | Un seul élément à la fois. Le bouton **Supprimer** de la fenêtre de confirmation est le seul moyen d'effacer. Le jeton vaut 60 secondes, pour une session, une cible et une version |
| Suppression groupée | Toujours refusée, quelle que soit la formulation |
| Délai | 15 secondes pour comprendre une demande. Le premier chargement du modèle se compte à part (environ 14 secondes pour le 4B et 22 secondes pour le 9B sur le poste d'essai) |
| Débit | Cinq demandes au modèle par minute et par session. Les formulaires ne sont pas touchés par cette limite |
| Panne du modèle | Aucune écriture. La saisie reste à l'écran et les formulaires continuent de fonctionner |
| Deux noms identiques | NOVA montre les éléments et attend un choix |
| Adresse d'Ollama | Boucle locale seulement, fixée par le serveur. Le navigateur ne peut pas en proposer une autre |

## Utiliser les modèles

Installer [Ollama](https://ollama.com), puis télécharger au moins un des deux modèles :

```sh
ollama pull qwen3.5:4b
ollama pull qwen3.5:9b
```

Lancer ensuite l'espace privé selon le [README](../README.md#4-ouvrir-ton-espace). Le choix du modèle se trouve dans **Réglages vocaux**. Le 4B est le choix par défaut : il répond plus vite et réussit les mêmes cas que le 9B. Les mesures sont dans le [rapport de phase 4](phase-4.md#les-60-commandes-de-référence).

## Essai de bout en bout

Le script suivant, sous Windows, fait parler une voix de synthèse dans le vrai parcours : capture, Whisper, Ollama, base et écran. Il vérifie que le micro est libéré et qu'aucune requête imprévue ne part.

```sh
pnpm build:private
cd apps/private-api
NOVA_PORT=4186 NOVA_TEST_SERVER=1 NOVA_TEST_PASSWORD_A=... NOVA_TEST_PASSWORD_B=... pnpm start
```

Dans un deuxième terminal, avec le même mot de passe A :

```sh
cd apps/web
NOVA_TEST_PASSWORD_A=... NOVA_TEST_MODEL=qwen3.5:4b node scripts/phase3-smoke.mjs
```

Sous PowerShell, définir les variables avec `$env:NOM = "valeur"` avant la commande.

| Modèle | Phrase entendue | Durée à l'écrit | Durée après transcription |
| --- | --- | ---: | ---: |
| `qwen3.5:4b` | Ajoute la tâche laver la voiture. | 1,57 s | 1,85 s |
| `qwen3.5:9b` | Ajoute la tâche laver la voiture. | 2,14 s | 1,46 s |

Ces durées couvrent la compréhension et l'écriture, pas la dictée ni la transcription.

## Limites connues

- Les essais vocaux utilisent une voix de synthèse. La précision avec de vraies voix et des accents québécois reste à mesurer.
- Whisper Base confond parfois des homophones (« payer » et « payée », « demain » et « de mains »). NOVA pose alors une question plutôt que d'écrire une valeur douteuse.
- Ollama n'est appelé que par le serveur privé. La démonstration publique n'y a pas accès.
