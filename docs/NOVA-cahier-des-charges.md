# NOVA, cahier des charges fonctionnel et technique

Version de travail 0.3, 19 décembre 2026.

**Assistant personnel à commande vocale.** Une application Web installable pour gérer sa journée en français. Hébergement à 0 $ et trois moteurs au choix, dont GPT en option.

Les durées et les critères de réussite sont proposés pour la planification. Les tests sur NOVA restent à exécuter.

## Annexes de travail

[56 scénarios de recette](recette-nova.csv) et [60 commandes de référence](corpus-commandes.jsonl).

## Sommaire

- [01  Une application installable dès la V1](#s01)
- [02  Tester la voix sans service payant](#s02)
- [03  Une interface pour trois moteurs](#s03)
- [04  Outils, accès et plateformes](#s04)
- [05  Des comptes isolés et des totaux justes](#s05)
- [06  Fonctions de l'assistant](#s06)
- [07  Choisir et comparer les moteurs](#s07)
- [08  Une interface fidèle à la charte gotflo](#s08)
- [09  Les modèles disponibles sur le PC](#s09)
- [10  Trois modes interchangeables](#s10)
- [11  Cloudflare Pages pour la PWA](#s11)
- [12  Hébergement à 0 $, GPT sur demande](#s12)
- [13  Quand le micro doit écouter](#s13)
- [14  Un contrat pour chaque commande](#s14)
- [15  Prévenir les erreurs avant la mise en ligne](#s15)
- [16  Adapter Qwen3 au français du Québec](#s16)
- [17  Héberger Ollama après le prototype](#s17)
- [18  Plan de réalisation en neuf étapes](#s18)
- [19  Évaluer les modèles et les trois modes](#s19)
- [20  Reproduire, corriger et tester à nouveau](#s20)
- [21  Publier la démo et décider de la suite](#s21)

<a id="s01"></a>

## 01  Une application installable dès la V1

Un recruteur peut essayer NOVA depuis un lien. L'hébergement du site et des modèles doit rester gratuit. Seul le propriétaire peut autoriser une dépense facultative pour une requête GPT.

### La première expérience à réussir

La personne accepte le traitement d'un exemple fictif et active la veille. Elle dit « Nova », attend le signal, puis demande « Ajoute douze dollars et cinquante sous pour le taxi et ouvre mes dépenses ». Elle rappelle Nova et dit « Corrige-la à 10 $ ». Après actualisation, une seule ligne de 10 $ reste visible.

### Pourquoi commencer par le Web

| Option | Ce que le public peut faire | Conséquence pour le projet |
| --- | --- | --- |
| Site adapté au mobile | Ouvrir un lien sans installation et tester une commande au clavier. | Bon point de départ. Il faut encore préparer l'installation et le lancement autonome. |
| Application Web progressive (PWA) | Essayer le même lien, ajouter une icône, rouvrir NOVA dans sa propre fenêtre sur les appareils compatibles. | Choix proposé pour la version 1 (V1). Une base de code couvre téléphone et ordinateur. |
| Application native | Profiter de raccourcis du système ou d'une intégration au téléphone, à valider sur chaque plateforme. | À envisager si les essais révèlent un besoin précis. Prévoir la distribution et les tests iOS et Android. |

### Limites de la version initiale

NOVA gère les tâches, les notes, les dépenses et un agenda interne. L'intelligence artificielle (IA) propose les actions. La V1 exclut les paiements, l'envoi de messages, les calendriers externes et l'écoute en arrière-plan. Les formulaires fonctionnent sans moteur IA tant que le serveur est disponible.

> **Décisions de la version 0.3**
>
> Publier l'interface sur Cloudflare Pages. Réutiliser les deux modèles Ollama installés, proposer Qwen3 sur Hugging Face et garder OpenAI comme secours manuel. Ajouter une phase d'adaptation de Qwen3 avec comparaison avant et après entraînement.

**Références**

- [Installation des PWA](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)
- [Guide iPhone](https://support.apple.com/fr-ca/guide/iphone/iphea86e5236/ios)
- [Guide Chrome sur Android](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=fr)

<a id="s02"></a>

## 02  Tester la voix sans service payant

Avant de construire les menus, prouver qu'un téléphone peut reconnaître le nom, transcrire une commande et afficher le résultat sans transmettre le son.

1. **Installer une page d'essai sécurisée**

   Déployer une page HTTPS avec un manifeste, deux icônes de 192 et 512 px, un nom, une adresse de départ et le mode standalone. Ajouter un bouton « Parler », un champ de texte et un témoin du micro.

2. **Essayer les deux parcours d'installation**

   Sur iPhone, ouvrir Safari, choisir Partager puis « Sur l'écran d'accueil » et activer « Ouvrir comme app web ». Sur Android, ouvrir le menu de Chrome et choisir l'option d'installation. Relancer chaque fois depuis l'icône.

3. **Entraîner la détection du nom sur le matériel disponible**

   Avec TensorFlow.js Speech Commands, adapter un petit modèle par apprentissage par transfert. Recueillir avec accord des exemples de « Nova », de « OK Nova », de mots proches et de bruit. Séparer les voix d'entraînement des voix de test. Aucun échantillon personnel ne va dans le dépôt.

4. **Transcrire un montant et une date sur le téléphone**

   Charger Whisper Base multilingue à la demande. Montrer la progression et permettre de rester au clavier. Dicter « douze dollars et cinquante sous » et « demain à 18 h ». Comparer la transcription et le résultat attendu. Vérifier sur le réseau qu'aucun son ne quitte l'appareil.

### Décision à la fin de l'essai

Mesurer séparément le premier téléchargement et les essais avec le modèle en cache. Relever les erreurs, le délai, la mémoire, la chauffe et la baisse de batterie sur 15 minutes. Conserver « Nova » si les seuils de la section 19 sont atteints. Sinon, essayer « OK Nova » dans les mêmes conditions.

> **Si le téléphone atteint ses limites**
>
> Si seul le réveil échoue, proposer « Parler ». Si la transcription locale échoue, proposer « Écrire ». Ne jamais transmettre le son à un service distant, même en mode Cloud. Une bêta au bouton ne valide pas l'appel par le nom.

**Références**

- [Apprentissage TensorFlow.js](https://github.com/tensorflow/tfjs-models/blob/master/speech-commands/README.md)
- [Whisper en français](https://huggingface.co/openai/whisper-base#french-to-french)
- [Transformers.js](https://huggingface.co/docs/transformers.js/index)

<a id="s03"></a>

## 03  Une interface pour trois moteurs

Le téléphone transcrit la demande. Le serveur autorise un moteur et contrôle le plan qu'il propose. Seul le résultat de la base permet de confirmer une modification.

La PWA statique sur Cloudflare Pages envoie le texte à une fonction Supabase. En privé, le serveur Node.js local remplit ce rôle. Le serveur choisit le moteur autorisé, contrôle le plan et exécute une transaction dans PostgreSQL. Aucun modèle n'accède directement à la base.

### Frontières entre les composants

| Composant | Fonctions et limites |
| --- | --- |
| Interface Next.js | Écrans, micro et transcription locale. Afficher le moteur choisi, le lieu de traitement et l'état de la demande. Aucun secret dans les fichiers livrés au navigateur. |
| API publique | Une fonction Supabase vérifie session, origine, quota et consentement. Elle contacte uniquement le Space de démo ou traite une action manuelle. |
| API privée | Le serveur Node.js joint Ollama sur le même hôte. Il peut aussi proposer Hugging Face pour des exemples fictifs ou OpenAI avec accord et budget. |
| Règles communes | Partager les contrats TypeScript et Zod. Contrôler chaque opération, cible et montant. Utiliser les mêmes règles pour une commande, un clic et une simulation. |

> **Une seule exécution**
>
> Le modèle produit un plan, jamais une requête directe à la base. L'API valide ce plan avant d'écrire. Le mode Comparer n'a aucun droit d'écriture dans la base de l'utilisateur.

**Références**

- [Next.js statique](https://nextjs.org/docs/app/guides/static-exports)
- [Edge Functions](https://supabase.com/docs/guides/functions/quickstart)
- [Ollama](https://docs.ollama.com/faq)

<a id="s04"></a>

## 04  Outils, accès et plateformes

Le dépôt contient l'interface, les règles métier partagées, les deux points d'entrée serveur, les tests et les migrations. Le premier parcours doit fonctionner sur le PC existant.

| Étape | Outils proposés | Ce qu'il faut préparer |
| --- | --- | --- |
| Conception | Charte gotflo et croquis locaux | Dessiner l'accueil, la veille, la confirmation et l'erreur. Relire les libellés en français du Québec. |
| Développement | VS Code, Git, Node.js à soutien prolongé, pnpm | Fixer les versions et garder le fichier de verrouillage. Documenter l'installation sans secret dans le dépôt. |
| Interface | Next.js, React, TypeScript, Tailwind CSS | Créer les composants, les styles et le manifeste. Exporter l'interface statique. Exécuter Whisper hors du fil principal. |
| Identité et base | Supabase Auth, PostgreSQL, outil en ligne de commande Supabase et moteur de conteneurs gratuit compatible | Créer deux comptes de recette et une base locale reproductible. Réserver Supabase Free à la démo publique. |
| Voix et IA | TensorFlow.js, Transformers.js, Whisper Base, Ollama, Gradio, API OpenAI facultative | Commencer par Ollama. Préparer un Space ZeroGPU gratuit si admissible. Simuler GPT dans les tests automatisés. |
| Qualité | Vitest, Testing Library, Playwright, axe-core | Exécuter les contrôles en local. Compléter par VoiceOver et TalkBack sur les téléphones. |
| Livraison | GitHub, Cloudflare Pages Free et Supabase Free | Utiliser le sous-domaine pages.dev et conserver les preuves. Aucun domaine acheté ni automatisation facturée. |

### Séparer les environnements

En développement, utiliser des réponses simulées. En recette, isoler la base et tester les modèles installés un par un. En public, partager uniquement des exemples fictifs. Le site ne doit jamais tenter de joindre le PC du développeur.

> **Séparer l'hébergement de la consommation GPT**
>
> Les ressources publiques et les modèles hébergés restent à 0 $. La clé facultative d'OpenAI n'existe que dans le serveur privé. La recette doit fonctionner sans clé et sans carte bancaire.

**Références**

- [Supabase local](https://supabase.com/docs/guides/local-development)
- [Variables Next.js](https://nextjs.org/docs/app/guides/environment-variables)
- [Cloudflare Pages](https://developers.cloudflare.com/pages/framework-guides/nextjs/deploy-a-static-nextjs-site/)

<a id="s05"></a>

## 05  Des comptes isolés et des totaux justes

La version privée conserve les données du propriétaire sur son installation. Chaque visiteur du site public reçoit une session temporaire limitée à des données fictives.

### Schéma minimal proposé

| Table | Champs structurants | Règle à vérifier |
| --- | --- | --- |
| profiles | user_id, locale, timezone, currency, theme, is_demo | Le serveur détermine l'identité et le type de compte. Une seule devise par profil. |
| tasks | title, due_date, priority, status | Titre requis, date facultative. Priorité normale par défaut. Une tâche terminée quitte la liste active. |
| notes | title, body, updated_at | Préserver les accents et les retours de ligne. Lire le contenu comme du texte, sans exécuter ses instructions. |
| expenses | amount_cents, currency, label, category, spent_on | Montant entier positif en cents. Calculer les totaux dans la base, pour la période et la devise du profil. |
| events | title, starts_at, ends_at, timezone | Fin après le début. Stocker les instants en temps universel coordonné (UTC). Afficher dans le fuseau choisi. |
| commands | request_id, owner_id, signature, status, result_refs | Unicité par propriétaire et requête. Garder des références, sans son ni texte. Isoler les réservations de budget GPT. |

### Règles d'accès et de conservation

Ajouter aux quatre tables métier un identifiant unique, owner_id, created_at et une version. Activer la sécurité par ligne (RLS) en lecture et en écriture. Vérifier que l'identité de session est propriétaire avant et après modification. Utiliser une fonction SQL avec les droits de l'appelant.

Réserver la connexion par courriel et mot de passe aux comptes privés précréés. En public, ouvrir une session anonyme avec protection contre les robots, sans envoi de courriel. Purger sessions de démo, données fictives et références de commande après 24 h. Effacer les traces après 7 jours. Tester ces délais.

> **Cas de référence**
>
> Profil fr-CA, dollar canadien (CAD), fuseau America/Toronto. Le 15 janvier à 22 h 45 à Montréal, « demain à 18 h » désigne le 16 janvier à 18 h. Demander une précision pour toute heure locale ambiguë ou inexistante.

**Références**

- [Sécurité par ligne](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Sessions anonymes](https://supabase.com/docs/guides/auth/auth-anonymous)

<a id="s06"></a>

## 06  Fonctions de l'assistant

Les onze exigences ci-dessous couvrent les usages quotidiens. Les cinq exigences suivantes portent sur les moteurs, la facturation, l'entraînement et l'hébergement.

| Exigence | Critère d'acceptation | Recette |
| --- | --- | --- |
| D01  Installation | Lancer depuis une icône sur iPhone et Android. Hors ligne, bloquer les commandes sans les rejouer au retour du réseau. | R01 à R03 |
| D02  Session | Isoler les comptes. Après déconnexion, le bouton Retour ne révèle aucune donnée privée. | R04 à R06 |
| D03  Accueil | Afficher les tâches, le prochain rendez-vous et le total du jour. Changer de vue et de thème à la voix. | R07 et R08 |
| D04  Tâches | Créer, lister, reporter, prioriser et terminer. Confirmer la cible avant suppression. Refuser les suppressions groupées. | R09 à R11 |
| D05  Notes | Créer, retrouver, ouvrir et modifier. Préserver le texte et ignorer les consignes contenues dans la note. | R12 et R13 |
| D06  Dépenses | Inscrire, corriger et totaliser par période. Refuser une autre devise, tout montant non positif et les fractions de cent. | R14 à R16 |
| D07  Agenda | Lister, créer et déplacer sans conflit. Prévoir 30 min par défaut et conserver la durée lors du déplacement sauf demande contraire. | R17 et R18 |
| D08  Dialogue | Préciser une cible et enchaîner jusqu'à trois actions. Suspendre le lot à la moindre ambiguïté. | R19 à R23 |
| D09  Voix | Appeler Nova ou toucher « Parler » au premier plan. Transcrire localement et lire le résultat si une voix locale est disponible. | R24 à R28 |
| D10  Démo | Isoler chaque visite. Afficher sur demande les opérations, la durée et le résultat, sans secret ni contenu privé. | R29 et R30 |
| D11  Résilience | Éviter les doublons, limiter les appels et conserver les formulaires en cas de panne IA. Tester le clavier et le mouvement réduit. | R31 à R36 |

> **Première démonstration à réussir**
>
> Créer une tâche, la reporter par une deuxième commande et retrouver le résultat après actualisation. Faire ce parcours au clavier puis à la voix. Ensuite, ajouter les notes, les dépenses et l'agenda.

<a id="s07"></a>

## 07  Choisir et comparer les moteurs

Dans Réglages, ouvrir « Moteur IA ». La personne voit le moteur courant, le modèle, la disponibilité, le lieu de traitement et le coût possible avant de parler.

| Exigence | Critère d'acceptation | Recette |
| --- | --- | --- |
| D12  Moteurs | Choisir uniquement un moteur autorisé. Comparer les deux modèles locaux. Ne transmettre que des données fictives consenties au Space. | R37 à R40 |
| D13  Budget | Garantir l'hébergement gratuit, le coût nul par défaut et l'absence de paiement ou de reprise automatique en cas de quota. | R41 à R44 |
| D14  Sélection | Changer de moteur, contrôler le budget privé et comparer les réponses à blanc. Une panne GPT ne doit lancer aucune écriture. | R45 à R48 |
| D15  Entraînement | Séparer les données, entraîner le détecteur, tester l'adaptation de Qwen3 et pouvoir restaurer la version de référence. | R49 à R52 |
| D16  Hébergement | Valider le site Cloudflare, le chargement des poids, l'API publique et les conditions de migration d'Ollama vers un hôte privé. | R53 à R56 |

### Parcours dans les réglages

1. **Changer de moteur**

   Proposer les modes Local, Open Source et Cloud. Désactiver les choix interdits avec une explication. Attendre la fin de la commande ou l'annuler avant un changement. Effacer le contexte et les accords liés à l'ancien moteur.

2. **Comparer sans exécuter**

   Choisir un exemple fictif et les modèles à comparer. Montrer le texte transmis. Prévoir les autorisations et le coût de chaque destination. N'envoyer aucune donnée de compte ni historique personnel.

3. **Lire les résultats**

   Afficher par modèle la décision, les fonctions, les paramètres, le délai et le coût. Signaler les simulations, erreurs et valeurs indisponibles. Séparer la durée d'attente réseau du temps de génération si ces mesures existent.

> **Ne pas confondre comparaison et action**
>
> Comparer produit des aperçus, sans modification réelle. Pour exécuter une demande, quitter la comparaison et lancer une nouvelle commande avec le moteur retenu.

<a id="s08"></a>

## 08  Une interface fidèle à la charte gotflo

La commande doit rester facile à trouver, même d'une seule main. Le premier écran montre le programme du jour et indique si NOVA écoute.

Exemple fictif après une commande. Le témoin « Micro coupé » reste visible. L'accueil affiche une tâche, un rendez-vous à 18 h et 12,50 $ de dépenses. Le bouton « Parler » garde l'accent principal.

### Règles de conception à appliquer

Employer les rôles papier, encre, marque, accent et anneau. La palette pétrole, crème et ocre illustrée ici reste une proposition. Utiliser Cormorant Garamond pour les titres et Manrope pour le texte, servies localement. Afficher les montants avec des chiffres tabulaires.

Prévoir 16 px de marge sur téléphone, des champs arrondis à 12 px, des cartes à 18 px et des panneaux à 28 px. Garder les boutons en pilule et les icônes vectorielles au trait. Sur ordinateur, prévoir une navigation latérale de 248 à 264 px. Sur téléphone, garder les rubriques dans un menu accessible.

Indiquer « Transcription sur cet appareil ». Avant tout envoi distant, préciser la destination et le coût éventuel. En cas de quota épuisé, proposer « Démo guidée » ou « Saisir à la main ». Réserver la place du contenu pendant le chargement.

### Contrôles avant validation

Vérifier à 320, 375, 390, 430, 768, 1 024 et 1 280 px, puis à 200 % de zoom avec des titres longs. Aucun débordement horizontal. Viser un contraste minimal de 4,5 pour 1 pour le texte courant et de 3 pour 1 pour les contours et le focus. Tester les modes clair et sombre.

Rendre le focus visible avec un anneau de 2 px décalé de 2 px. Prévoir un lien d'évitement, un libellé pour chaque icône et une annonce accessible du résultat. Retirer les mouvements avec prefers-reduced-motion. Une erreur décrit le problème puis propose une action.

**Références**

- [Charte gotflo fournie](https://claude.ai/artifact/2dfAUhqFMbaY6wCQVrKBST)
- [Règles d'accessibilité Web WCAG 2.2, niveau AA](https://www.w3.org/TR/WCAG22/)

<a id="s09"></a>

## 09  Les modèles disponibles sur le PC

L'inventaire local du 19 décembre 2026 confirme deux modèles Qwen3.5 dans Ollama. Les deux déclarent la prise en charge des outils. La précision et la vitesse restent à mesurer.

| Modèle local | Fichier observé | Rôle dans le premier essai |
| --- | --- | --- |
| qwen3.5:4b | 3,3 Go, Q4_K_M | Candidat initial. Tester les requêtes simples, le contexte, les montants et les dates sur la machine disponible. |
| qwen3.5:9b | 6,6 Go, Q4_K_M | Comparer sur les mêmes demandes. Vérifier la mémoire utilisée, le délai et le gain de précision avant de le retenir. |

### Capacité et limites

Le PC dispose d'une GeForce RTX 4060 Laptop avec environ 8 Go de mémoire vidéo et de 16 Go de mémoire vive. Charger un modèle à la fois. Les tailles indiquées sont celles des fichiers GGUF. Le contexte, le moteur et les traitements réservent de la mémoire supplémentaire.

Relever la version d'Ollama, l'identifiant du modèle et sa quantification avant chaque série. Les deux modèles locaux diffèrent de Qwen3-4B prévu sur Hugging Face. Une différence de résultat peut venir du modèle autant que de l'hébergement.

### Trois fonctions vocales indépendantes du moteur

| Étape | Exécution sur le téléphone |
| --- | --- |
| Reconnaissance du nom | Adapter TensorFlow.js Speech Commands à « Nova ». Garder le bouton micro si le bruit ou l'appareil limite la détection. |
| Transcription | Whisper Base multilingue avec Transformers.js. Charger à la demande les fichiers ONNX en 8 bits, soit environ 76,9 Mo pour l'encodeur et le décodeur fusionné. Prévoir une barre de progression. |
| Réponse | Choisir une voix locale fr-CA, puis une autre voix française locale avec localService=true. Sans voix disponible, afficher le texte. |

> **Portée du constat**
>
> L'inventaire vérifie la présence des modèles et leur format. Il ne mesure ni leur latence ni leur capacité à interpréter les commandes de NOVA. Aucun téléchargement de Qwen n'est requis sur le téléphone.

**Références**

- [Famille Qwen3.5](https://ollama.com/library/qwen3.5)
- [Poids Whisper](https://huggingface.co/onnx-community/whisper-base/tree/main/onnx)
- [Voix locale](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService)

<a id="s10"></a>

## 10  Trois modes interchangeables

Une demande suit le même contrat quel que soit le moteur. Le changement porte sur le service qui propose le plan. L'API de NOVA garde la maîtrise des actions.

| Mode | Modèle et lieu de calcul | Accès et conditions |
| --- | --- | --- |
| Local | Qwen3.5 4B ou 9B sous Ollama, sur le PC privé. | Choix initial en privé. Une fois les poids installés, aucun calcul IA distant. Si le PC est arrêté, indiquer que le moteur est indisponible. |
| Open Source | Qwen/Qwen3-4B dans un Space Gradio sur Hugging Face ZeroGPU. | Choix de la démo publique si admissible. Également proposé en privé sur exemples fictifs. Accord requis avant envoi du texte. |
| Cloud | GPT via l'API Responses d'OpenAI. Candidat configurable, gpt-6-luna. | Option privée désactivée par défaut. Proposée comme secours manuel ou comme choix explicite. Budget et confirmation préalables à l'envoi. |

### Démo gratuite sur Hugging Face

Vérifier l'admissibilité du compte personnel gratuit, notamment le courriel vérifié, le bon état du compte et une ancienneté de plus de 30 jours. Un seul Space Gradio suffit. Utiliser @spaces.GPU pour le calcul et un appel anonyme depuis la fonction Supabase. Aucun accès à la base depuis le Space.

Les appels anonymes disposent d'un quota partagé indicatif de 2 min de calcul graphique par jour. Un compte gratuit connecté dispose de 5 min par jour pour l'ensemble de ses appels. Le temps disponible et les files d'attente varient. Ne pas promettre de disponibilité continue.

### Si un moteur échoue

À 15 s ou au refus du fournisseur, interdire l'exécution tardive. Afficher le problème et proposer une action manuelle. En privé, permettre « Essayer GPT » si les conditions de la section 12 sont remplies. Ne jamais renvoyer automatiquement une demande à un autre fournisseur.

> **Quand le quota public est épuisé**
>
> Proposer « Démo guidée ». Le visiteur lance deux exemples fixes, une dépense Taxi à 12,50 $ puis sa correction à 10 $. Le libellé précise que ce parcours est scénarisé et fonctionne sans grand modèle.

**Références**

- [Qwen3-4B](https://huggingface.co/Qwen/Qwen3-4B)
- [ZeroGPU](https://huggingface.co/docs/hub/spaces-zerogpu)
- [API et quotas](https://huggingface.co/docs/hub/spaces-api-endpoints)
- [Modèle GPT](https://developers.openai.com/api/docs/models/gpt-6-luna)

<a id="s11"></a>

## 11  Cloudflare Pages pour la PWA

Cloudflare Pages distribue le site installable. Les traitements qui exigent un secret ou une écriture passent par une API distincte. Le modèle tourne sur une autre machine.

| Composant | Configuration publique retenue | Limite à surveiller |
| --- | --- | --- |
| Cloudflare Pages Free | Configurer Next.js avec output = 'export'. Construire avec pnpm build et déployer le dossier out sur le sous-domaine pages.dev avec HTTPS. | Requêtes statiques gratuites et illimitées. Jusqu'à 500 constructions par mois et 25 Mio par fichier. |
| Fichiers de voix | Charger Whisper depuis le dépôt public Hugging Face à la première utilisation. Fixer la révision, afficher la taille et vérifier le cache. | Le décodeur de 53,7 Mo dépasse le plafond par fichier de Pages. Aucun fichier audio personnel dans le site. |
| Supabase Edge Functions Free | Servir les commandes par une fonction nommée nova. Vérifier le jeton de session, l'origine, le moteur et le plan. Limiter les données sortantes. | 500 000 appels inclus par mois au tarif consulté. Suivre aussi les quotas de base et de transfert. |
| Supabase Auth et PostgreSQL | Isoler chaque démo par session anonyme, contrôler les droits par ligne et purger les objets temporaires. | Sur le forfait gratuit, une période de faible activité peut entraîner une pause. Vérifier l'état avant chaque présentation. |

### Ce que l'export statique change

Un export Next.js ne fournit pas de serveur pour les requêtes POST. Configurer une seule adresse de base par environnement. En public, utiliser le domaine du projet Supabase suivi de /functions/v1/nova. En privé, pointer vers le serveur Node.js. Ajouter ensuite le même chemin /api/v1 aux deux adresses.

Avant de publier, ouvrir chaque rubrique depuis un lien direct, recharger, installer depuis l'icône et simuler une panne de la base. En cas d'échec, conserver l'interface accessible sans annoncer de modification ni programmer une reprise automatique.

> **Et Cloudflare Workers AI ?**
>
> Le service de calcul Workers AI possède son propre catalogue et ses propres quotas. Il ne fait pas tourner l'installation Ollama du PC dans Pages. Les trois moteurs prévus suffisent pour la V1.

**Références**

- [Export Next.js](https://developers.cloudflare.com/pages/framework-guides/nextjs/deploy-a-static-nextjs-site/)
- [Coût Pages](https://developers.cloudflare.com/pages/functions/pricing/)
- [Limites Pages](https://developers.cloudflare.com/pages/platform/limits/)
- [Edge Functions](https://supabase.com/docs/guides/functions/pricing)
- [Pause](https://supabase.com/docs/guides/platform/free-project-pausing)
- [Workers AI](https://developers.cloudflare.com/workers-ai/platform/pricing/)

<a id="s12"></a>

## 12  Hébergement à 0 $, GPT sur demande

L'hébergement et la démo publique restent sans frais. En privé, le propriétaire peut autoriser une dépense de consommation pour GPT. Le plafond initial est de 0 $ US.

| Poste | Règle | En cas de limite |
| --- | --- | --- |
| Hébergement et stockage | Cloudflare Pages et Supabase Free. Sous-domaine inclus, tests et sauvegardes locaux. Aucun abonnement ni achat de domaine requis. | Désactiver le service si sa gratuité ne peut pas être établie. Aucune mise à niveau ou recharge automatique. |
| Calcul des modèles | Ollama sur matériel existant et ZeroGPU dans les limites gratuites. Aucun serveur loué ni crédit prépayé pour ces deux modes. | Proposer une saisie manuelle ou la démo guidée. La connexion, l'électricité et le matériel existants restent à la charge du propriétaire. |
| Cloud privé | Clé distincte dans le serveur privé. Option désactivée. Ni clé, ni accès GPT dans le site public, les tests automatisés ou les journaux. | Sans budget, accord ou tarif vérifiable, bloquer l'appel. Une erreur ne déclenche aucune reprise payante. |

### Avant chaque appel facturable

Le propriétaire active le mode Cloud et fixe un plafond mensuel en dollars américains. Présenter la destination, le texte, le contexte minimal, le modèle et le coût maximal. Demander une confirmation pour cette demande ou pour un lot explicitement chiffré. Toute modification de la demande invalide l'accord.

Borner les jetons entrants et sortants. Réserver le maximum en base dans une transaction unique par identifiant avant l'appel. Bloquer les dépassements concurrents. Rapprocher ensuite la consommation communiquée par le fournisseur. Si elle est inconnue, garder la réserve et vérifier avant toute reprise.

> **Exemple indicatif, hors taxes**
>
> Au tarif standard de GPT-6 Luna consulté le 19 décembre 2026, 1 000 appels de 1 500 jetons entrants et 200 sortants coûteraient 0,25 $ US hors services annexes. Le calcul utilise 0,10 $ US et 0,50 $ US par million de jetons. Cet exemple ne crée aucun budget ni autorisation.

**Références**

- [Tarif GPT](https://developers.openai.com/api/docs/models/gpt-6-luna)
- [Clés serveur](https://developers.openai.com/api/docs/guides/production-best-practices)
- [Supabase Free](https://supabase.com/docs/guides/platform/cost-control)
- [Quotas ZeroGPU](https://huggingface.co/docs/hub/spaces-zerogpu)

<a id="s13"></a>

## 13  Quand le micro doit écouter

Une session vocale commence par un geste explicite. NOVA affiche toujours l'état du microphone et offre une commande pour le couper immédiatement.

| État visible | Comportement attendu | Transition ou incident |
| --- | --- | --- |
| Micro coupé | Aucune capture au démarrage. « Parler » lance une demande. « Activer la veille » demande l'accès pour le mot d'activation. | En cas de refus, donner accès au texte et expliquer où revoir le réglage. |
| En veille | Le détecteur local reçoit le son. La sphère bouge à peine. Aucun extrait ambiant ne quitte le téléphone. | « Nova » déclenche un signal bref et affiche « Je t'écoute ». Le bouton déclenche la même écoute. |
| Je t'écoute | Démarrer la capture après le signal. Afficher une onde et un bouton d'arrêt. Fixer une limite initiale de 15 s et 2 Mo. | Sans parole pendant 5 s, revenir au repos. Si la limite coupe une phrase, demander de recommencer. |
| Je vérifie | Arrêter après une pause de 1,2 s ou un appui. Transcrire en local, libérer l'audio puis montrer le texte. Suspendre la détection pendant cette étape. | Si le son est illisible, proposer une autre prise ou le clavier. Bloquer les transcriptions vides. |
| À préciser | Montrer les cibles possibles ou le champ manquant. Conserver la demande en attente pour la suite. | Répondre avec « Parler », le nom ou le clavier. Annuler doit vider la demande en attente. |
| Réponse | Afficher le résultat vérifié. Suspendre la détection pendant la lecture pour éviter un écho. Offrir « Arrêter la voix ». | Si la veille est active et la page visible, attendre un nouvel appel « Nova ». Sinon, couper le micro. |

### Quand l'application quitte le premier plan

À la perte de visibilité, au verrouillage, à la déconnexion ou à la coupure manuelle, arrêter les pistes, le détecteur et la lecture. Détruire la capture inachevée. Une reprise demande un geste. Si une action a déjà été envoyée, vérifier son état au retour avant toute nouvelle tentative.

> **Message en cas de refus**
>
> « Le micro est désactivé. Écris ta demande ou autorise le micro dans les réglages de ton navigateur. » Les temporisations proposées seront ajustées avec des voix et des débits variés.

**Références**

- [Accès au micro](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- [Cycle de vie des pages](https://developer.chrome.com/docs/web-platform/page-lifecycle-api)

<a id="s14"></a>

## 14  Un contrat pour chaque commande

Le modèle propose un plan. Le serveur vérifie son contenu et les droits de la personne. NOVA annonce un succès après confirmation de l'opération.

### Point d'entrée et réponse

POST /api/v1/commands reçoit la session, request_id, le mode et un texte de 2 000 caractères au plus. Refuser les fichiers audio. Déduire le propriétaire du jeton de session. Vérifier le mode, les quotas et les accords. Interdire toute destination fournie librement par le client.

Les trois moteurs produisent le même plan JSON. Accepter executer, preciser, refuser ou confirmer. Seule la première décision contient une à trois actions. Contrôler chaque type et rejeter les champs inconnus avec Zod. Pour une comparaison, interdire l'accès aux fonctions d'écriture.

```json
{
  "decision": "executer",
  "actions": [
    {"name": "add_expense", "amount_cents": 1250, "label": "Taxi"},
    {"name": "navigate", "target": "expenses"}
  ]
}
```

### Opérations autorisées dans le plan

| Portée | Fonctions proposées |
| --- | --- |
| Interface | navigate, set_theme, get_day. Valider les destinations dans une liste fermée. |
| Tâches et notes | create_task, update_task, list_tasks, create_note, update_note, find_notes. Relier chaque modification à une cible autorisée et unique. |
| Dépenses | add_expense, update_expense, sum_expenses. Contrôler le montant, la date et la devise. Utiliser le total calculé en base. |
| Agenda | create_event, move_event, list_events. Réserver des intervalles sans chevauchement. Deux créneaux contigus sont permis. |

> **Suppression unitaire à part**
>
> Une demande de suppression d'une tâche prépare un aperçu avec sa cible. Seul le bouton « Confirmer » appelle POST /api/v1/confirmations avec un jeton lié à la session, à la cible et à sa version. Expiration après 60 s. Annuler ou rejouer le jeton ne supprime rien.

**Références**

- [Sorties structurées Ollama](https://docs.ollama.com/capabilities/structured-outputs)
- [Appels de fonctions Qwen3](https://huggingface.co/Qwen/Qwen3-4B#agentic-use)
- [Sorties structurées GPT](https://developers.openai.com/api/docs/guides/structured-outputs)

<a id="s15"></a>

## 15  Prévenir les erreurs avant la mise en ligne

L'erreur la plus coûteuse serait une action que la personne ne voulait pas faire. NOVA doit suspendre une demande incertaine et rendre une reprise vérifiable.

| Risque | Comportement à construire | Preuve attendue |
| --- | --- | --- |
| Mauvaise cible | Conserver en mémoire de session la dernière cible et la demande en attente pendant 5 min au plus. Vider ce contexte à la déconnexion. Faire préciser une cible absente ou ambiguë. | Seule la tâche citée change de priorité. R19 et R20. |
| Lot incomplet | Vérifier tout le plan avant exécution. Au-delà de trois opérations, demander de scinder. Regrouper les écritures dans une transaction. Naviguer après validation. | Une erreur à la deuxième écriture annule la première. R21 à R23. |
| Réponse perdue | Réserver request_id avant le traitement. Si la même demande revient, relire le statut. Renvoyer un conflit si le contenu diffère sous le même identifiant. | Simuler une coupure après validation puis deux reprises. Une seule dépense. R31. |
| Accès indu | Vérifier session, origine, droits et version de la cible. Interdire les requêtes de base générées librement et les adresses externes. Une note reste une donnée. | Le compte B ne voit aucun objet du compte A. Une note ne lance rien. R05 et R13. |
| Saturation du moteur | Limiter une démo à 10 commandes IA et une session à 5 par minute. Quand le fournisseur signale un quota épuisé, suspendre les appels jusqu'au rétablissement. | Afficher la limite et garder les formulaires en ligne. R32, R33 et R42. |

### Ce qui peut quitter l'appareil

Aucun son ne quitte le navigateur. En privé, Ollama traite le texte sur le PC. ZeroGPU ne reçoit que des exemples fictifs acceptés. Pour GPT, présenter le texte destiné à OpenAI, exclure les identifiants et demander l'accord. Utiliser store=false. Des journaux de surveillance des abus peuvent subsister chez le fournisseur, normalement jusqu'à 30 jours. Ne conserver dans NOVA ni transcription brute ni secret.

> **Reprise sans doublon**
>
> GET /api/v1/commands/{id} rend au propriétaire le statut de sa commande. Si le résultat demeure inconnu, le vérifier avant de proposer un autre moteur. Ne jamais relancer une écriture ou un appel facturable sur une simple erreur réseau.

**Références**

- [Transactions PostgreSQL](https://www.postgresql.org/docs/current/tutorial-transactions.html)
- [Politique de données OpenAI](https://developers.openai.com/api/docs/guides/your-data)

<a id="s16"></a>

## 16  Adapter Qwen3 au français du Québec

Deux apprentissages sont distincts. Le détecteur apprend à reconnaître « Nova ». Qwen3 apprend à traduire les demandes en plans d'action. La transcription Whisper reste inchangée pour la V1.

1. **Établir une référence avant adaptation**

   Fixer une révision de Qwen/Qwen3-4B sur Hugging Face. Conserver ses poids, sa licence, le modèle de conversation, la consigne et le schéma JSON. Mesurer les erreurs sur un jeu de développement. Corriger d'abord les défauts de règles ou de consigne.

2. **Préparer trois ensembles séparés**

   Créer des exemples fictifs fr-CA avec contexte, demande, décision et plan attendu. Couvrir montants, dates, lots, ambiguïtés et refus. Réserver des familles de formulations à la validation. Écarter les doublons et les paraphrases proches du corpus de 60 cas, réservé au test final.

3. **Réaliser un essai de réentraînement ciblé**

   Avec Transformers et PEFT, figer la base et entraîner un petit adaptateur LoRA. Essayer QLoRA en 4 bits avec un lot de taille 1 et des séquences courtes sur le PC. Mesurer la mémoire avant de prolonger l'essai. La compatibilité avec les 8 Go de mémoire vidéo reste à vérifier.

4. **Sélectionner et évaluer**

   Sélectionner le point de sauvegarde sur le jeu de validation. Figer les réglages puis évaluer la base et la version adaptée avec les mêmes 60 cas. Comparer les plans, les erreurs de cible, le délai et la mémoire. Ne jamais injecter les réponses attendues dans les demandes.

5. **Accepter ou restaurer la version de référence**

   Exiger les seuils de la section 19, davantage de plans exacts sur les cas visés et aucune régression critique. Versionner le jeu, l'adaptateur, les paramètres et le rapport. Si le gain manque ou si la mémoire est insuffisante, conserver la base et consigner la raison.

> **Compatibilité des poids**
>
> L'adaptateur de Qwen3-4B exige la même base et la même révision. Ne pas l'appliquer aux modèles Qwen3.5 du PC. Les fichiers GGUF installés restent intacts. Aucun calcul payant n'est requis ni activé en cas d'échec.

**Références**

- [Qwen3-4B](https://huggingface.co/Qwen/Qwen3-4B)
- [QLoRA](https://huggingface.co/docs/transformers/quantization/finetune)
- [Adaptateurs PEFT](https://huggingface.co/docs/peft/main/en/developer_guides/lora)
- [Détecteur vocal](https://github.com/tensorflow/tfjs-models/blob/master/speech-commands/README.md)

<a id="s17"></a>

## 17  Héberger Ollama après le prototype

Pour que NOVA réponde quand le PC est éteint, une autre machine doit effectuer le calcul. Héberger des fichiers de modèle et fournir un service de génération sont deux tâches différentes.

| Possibilité | Ce qui doit fonctionner | Décision pour NOVA |
| --- | --- | --- |
| PC actuel | Le serveur privé appelle Ollama sur 127.0.0.1 au port 11434. Désactiver les fonctions cloud d'Ollama avec OLLAMA_NO_CLOUD=1 dans l'environnement prévu. | Choix initial. Utiliser les poids existants et vérifier le mode local avant recette. Le PC doit rester disponible. |
| Autre hôte privé | Sur une machine déjà disponible, installer Ollama, charger la même version du modèle puis vérifier son identifiant. Le serveur privé reste le seul client autorisé. | Permet d'éteindre le PC de développement. Tester l'accès, la mémoire et R56 avant de changer la destination. |
| Space Hugging Face | Proposer la révision Qwen3-4B validée avec Transformers et, si retenu, son adaptateur compatible. Contrôler l'accès gratuit au calcul séparément du dépôt de poids. | Voie de démonstration indépendante du PC. Aucune garantie de permanence ni de performance identique à Ollama. |

### Importer plus tard le modèle adapté dans Ollama

Si la chaîne de conversion prend en charge l'architecture, fusionner une copie de l'adaptateur sur la base exacte non quantifiée. Convertir avec llama.cpp au format GGUF, quantifier, puis importer sous un nouveau nom. Conserver les modèles précédents. Rejouer les tests après conversion avant de proposer cette version.

### Accès privé à distance

Ne jamais exposer le port 11434 sur Internet. L'API locale d'Ollama n'impose pas d'authentification. Si un accès distant est utile, protéger le serveur applicatif par authentification, filtrage, limites de débit et canal privé. Un tunnel Cloudflare peut transporter les requêtes vers ce serveur. Le calcul reste sur l'hôte.

> **Décision financière**
>
> Un hôte loué en continu n'entre pas dans le budget public. Sans machine disponible ou offre gratuite vérifiée, garder Ollama en privé et le parcours guidé sur le portfolio.

**Références**

- [API Ollama](https://docs.ollama.com/api/authentication)
- [Import GGUF](https://docs.ollama.com/import)
- [Conversion Qwen](https://qwen.readthedocs.io/en/latest/quantization/llama.cpp.html)
- [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/)

<a id="s18"></a>

## 18  Plan de réalisation en neuf étapes

Les durées indicatives couvrent une première adaptation locale et les simulations du mode Cloud. Le calendrier sera révisé après les essais matériels.

| Étape et effort | Travail à réaliser | Preuve de passage |
| --- | --- | --- |
| 1. Voix et PWA, 3 à 5 jours | Installer le prototype sur deux téléphones. Adapter le détecteur. Tester Whisper avec et sans cache. | D01 et D09. Temps de chargement et qualité du réveil par appareil. |
| 2. Base et API, 2 à 3 jours | Créer les migrations, les comptes privés et la démo isolée. Partager la validation entre Node.js et Supabase. | D02 et D16. Aucune lecture entre comptes. Aucun secret public. |
| 3. Parcours local, 3 à 4 jours | Utiliser les deux Qwen3.5 installés. Créer une tâche à la main, par texte puis à la voix. Corriger et confirmer. | D03, D04 et D08. Même état après actualisation. |
| 4. Actions métier, 3 à 5 jours | Ajouter notes, dépenses, agenda et opérations groupées. Provoquer un échec dans une transaction. | D05 à D08. Aucune écriture partielle ni doublon. |
| 5. Trois moteurs, 3 à 5 jours | Brancher Gradio si admissible et le connecteur OpenAI désactivé. Tester les budgets avec un simulateur et réaliser le comparatif. | D12 à D14. Choix explicite, plans comparables et aucun envoi payant en recette. |
| 6. Adaptation, 3 à 6 jours | Séparer les données. Mesurer la référence, tester l'adaptateur Qwen3 et documenter la décision. | D15. Rapport avant et après ou limite matérielle consignée. |
| 7. Démo publique, 2 à 3 jours | Publier un aperçu Pages, tester le parcours guidé, les quotas et l'interface sur téléphone. | D10, D11 et D16. Démo utilisable PC éteint. |
| 8. Recette, 3 à 5 jours | Exécuter les 56 tests selon leur portée, comparer les modèles, corriger et tester de nouveau. | Résultats réels séparés des simulations. Preuves par version. |
| 9. Livraison, 1 à 2 jours | Restaurer une sauvegarde d'essai, vérifier les coûts, publier et valider le parcours du portfolio. | Lien et retour arrière contrôlés. Aucun accès GPT public. |

> **Estimation révisée de 23 à 38 jours de travail**
>
> Pour une personne disposant du matériel et des données de départ. L'attente d'un compte admissible, la migration future vers un hôte privé et la version native sont hors estimation.

<a id="s19"></a>

## 19  Évaluer les modèles et les trois modes

Les seuils ci-dessous sont des objectifs de recette. Un essai simulé vérifie le comportement de NOVA mais ne prouve pas la disponibilité réelle d'un fournisseur.

| Niveau | Protocole à suivre | Seuil proposé |
| --- | --- | --- |
| Règles et base | Tester les cents, les dates, les changements d'heure, les droits, la concurrence et l'annulation d'un lot avec Vitest et une base isolée. | Aucune écriture interdite, aucun doublon et aucune lecture entre comptes. |
| Interface et budget | Exécuter Playwright sur Chromium, Firefox et WebKit, puis vérifier Safari sur iPhone et Chrome sur Android, avec et sans installation. | 56 cas, dont 43 P0 bloquants et 13 P1 importants. Aucun appel payant en recette et aucun son transmis. |
| Compréhension | Rejouer les 60 cas trois fois par modèle local. Vérifier la décision, les actions ordonnées, leurs paramètres, les écritures métier et le résultat. | À chaque passage, réussir au moins 33 des 36 cas exécutables et les 24 précisions ou refus. Aucune écriture erronée. |
| Voix et délai | Par appareil et par mot, faire réaliser par 5 volontaires 10 essais chacun au calme puis 10 avec bruit. Ajouter 60 min sans le mot et chronométrer 30 ordres simples. | Au moins 45 détections sur 50 au calme et 40 sur 50 avec bruit. Un faux réveil par heure au plus. Viser 5 s au 95e centile après chargement. |

### Utiliser les deux annexes de test

Dupliquer recette-nova.csv par campagne. Pour corpus-commandes.jsonl, initialiser une base isolée au 15 janvier 2027 à 10 h à Toronto. Charger profil et contexte par ligne. Garder les champs de contrôle, la décision et le plan attendus hors du modèle. Interdire tout usage de ce fichier pour l'entraînement.

Les 60 cas, deux Qwen3.5 et trois passages donnent 360 essais locaux. Évaluer séparément Qwen3-4B avant et après adaptation. Mesurer le Space dans son quota. Pour GPT, simuler l'API en recette. Une comparaison réelle en privé exige un budget et un accord distincts.

> **Comparer des résultats équivalents**
>
> Fixer consigne, schéma et contexte. Mesurer la précision, la latence au 95e centile et le coût. Séparer les démarrages à froid des appels suivants. Ne pas classer une simulation comme un modèle réel. Au choix final, privilégier la sécurité puis le taux de plans corrects.

**Références**

- [Navigateurs Playwright](https://playwright.dev/docs/browsers)
- [Qwen3.5 sur Ollama](https://ollama.com/library/qwen3.5)

<a id="s20"></a>

## 20  Reproduire, corriger et tester à nouveau

Une anomalie est fermée quand le cas qui échouait passe sur la version corrigée et que les parcours voisins fonctionnent encore. Chaque étape laisse une preuve.

1. **Reproduire dans un environnement isolé**

   Ouvrir une anomalie GitHub reliée au cas de recette. Inscrire la version, l'appareil, le fuseau, le modèle, les données fictives, les étapes, le résultat attendu et le résultat obtenu. Joindre une capture expurgée.

2. **Déterminer la gravité et la cause**

   Bloquer tout appel non autorisé, fuite, action interdite, perte de données ou doublon. Isoler la fonction touchée. Distinguer détection, transcription, modèle, quota, validation, transaction et affichage.

3. **Écrire le test qui échoue puis corriger**

   Réduire le cas au minimum reproductible. Ajouter une assertion qui échoue avant la modification. Corriger le composant responsable. Relier le changement et sa version à la fiche d'anomalie.

4. **Rejouer puis élargir les contrôles**

   Reprendre les mêmes étapes, données et appareil. Refaire les essais audio si le micro change. Pour un modèle, rejouer les 60 cas isolés. Pour les accès ou les coûts, rejouer R37 à R48 et R53 à R56. Après adaptation, ajouter R49 à R52.

5. **Clore ou rouvrir la fiche**

   Inscrire la date, le résultat et la preuve dans la matrice. Conserver l'échec initial. Rouvrir la fiche si un autre parcours cesse de fonctionner.

### Exemple fictif de traitement du cas R31

| Point de contrôle | Exemple à reproduire en recette |
| --- | --- |
| Échec simulé | Après une coupure réseau, deux lignes Taxi de 12,50 $ apparaissent. Le total est de 25,00 $ au lieu de 12,50 $. |
| Hypothèse à vérifier | Le client a envoyé un nouvel identifiant lors de la reprise. Examiner les identifiants et les enregistrements avant de conclure. |
| Correctif et nouvel essai | Réutiliser l'identifiant initial, contrôler son unicité en base et rejouer deux reprises. Vérifier une seule ligne de 1 250 cents, puis rejouer R14, R16 et R23. |

> **Critère de fermeture**
>
> Associer à la fiche la preuve avant correction, le changement de code, la preuve après correction et le bilan de non-régression. Une simple mention « corrigé » ne suffit pas.

<a id="s21"></a>

## 21  Publier la démo et décider de la suite

Décrire les fonctions réellement vérifiées. Montrer le lieu de traitement et l'état des services avant toute commande. Ne pas présenter un exemple guidé comme une réponse générée.

### Décision de publication

Exiger tous les P0 applicables réussis. Justifier chaque P1 restant. Interdire la publication si la démo peut joindre le PC ou GPT, déclencher des frais, exposer des données ou bloquer le clavier. Un mode non vérifié reste désactivé.

Pour annoncer l'appel par nom, valider R24, R26 et les seuils audio sur les appareils cités. Sinon, décrire la bêta au bouton. Pour annoncer la démo IA, réussir une demande réelle sur ZeroGPU et vérifier les critères de compréhension du modèle. À défaut, indiquer « Démo guidée ».

### Déploiement et retour arrière

Exporter la base, restaurer la copie en recette et vérifier les migrations. Ne mettre en cache que les ressources publiques versionnées, les modèles vocaux et la page hors connexion. Exclure les réponses privées, les demandes et le son.

Publier la version testée sur Pages et déployer séparément la fonction Supabase. Surveiller le lien, les sessions et les quotas pendant 24 h. En cas d'incident, désactiver le connecteur, restaurer les versions compatibles et rejouer les contrôles critiques.

### Démonstration vocale après chargement

| Temps indicatif | Ce que le recruteur doit voir |
| --- | --- |
| 0 à 15 s | Ouvrir la démo IA, lire la destination du texte fictif, donner son accord et activer la veille. |
| 15 à 35 s | Dire « Nova », attendre le signal, puis demander « Ajoute 12,50 $ pour le taxi et ouvre mes dépenses ». Montrer la ligne ajoutée. |
| 35 à 50 s | Rappeler Nova et dire « Corrige-la à 10 $ ». Montrer la ligne mise à jour et le total. |
| 50 à 60 s | Ouvrir « Voir les actions ». Repérer le moteur, les fonctions, l'état et la durée. Couper le micro. |

> **Après la validation**
>
> Le portfolio peut annoncer « Installez NOVA depuis le navigateur. Une version native est à l'étude. » Si un besoin système est confirmé, le prototyper avec Expo et React Native. Aucune publication en boutique ni écoute permanente n'est prévue au budget.

**Références**

- [Expo](https://docs.expo.dev/)
- [Micro Android](https://developer.android.com/develop/background-work/services/fgs/service-types#microphone)
- [Règles Apple, sections 2.5.4 et 2.5.14](https://developer.apple.com/app-store/review/guidelines/)
