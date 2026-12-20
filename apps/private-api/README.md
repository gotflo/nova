# API privée · Phase 2

Le processus Node.js séparé de l’export statique recevra `POST /api/v1/commands`.
Il validera `command` de `@nova/contracts`, la session et les droits avant toute
inférence ou transaction. Ollama restera sur l’interface locale de la machine.
Le mode Cloud exigera une clé côté serveur, un budget et un accord.
Aucun serveur d’inférence n’est démarré par la phase 1.
