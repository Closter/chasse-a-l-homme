# Chasse à l'homme : jeu de chasse à l'homme réelle en ville

## Le concept
- Jeu mobile qui se joue en extérieur, dans une zone définie (une ville, un quartier).
- **Deux équipes :**
  - **Survivants** : échappent aux chasseurs et capturent des zones pour gagner des points.
  - **Chasseurs** : attrapent les survivants. Un survivant attrapé **devient chasseur**.
- Les deux équipes dépensent leurs points pour activer des **capacités** (voir « Règles du jeu »).
- Les positions des joueurs sont **révélées** à chaque fin de tour (toutes les 1 min 30).

## Règles du jeu (version 1, valeurs à ajuster après les premiers tests)

### Le tour
- Un **tour** dure **1 min 30 (90 s)** (réglable dans le lobby). À la fin de chaque tour :
  1. les positions sont **révélées** à l'équipe adverse (instantané) ;
  2. les points gagnés avec les zones pendant le tour sont **crédités**.

### Qui voit qui
- **Lobby** (avant le départ) : tout le monde voit tout le monde **en direct**, pour vérifier que chaque GPS fonctionne.
- **En partie** :
  - ses **coéquipiers** : **en direct** (position envoyée toutes les ~15 s) ;
  - l'**équipe adverse** : seulement aux **révélations** (fin de tour, révélation générale), après application des capacités.

### Joueurs et équipes
- **Sans compte** : pour jouer, on choisit juste un pseudo (connexion anonyme Supabase).
- **Compte facultatif** : un joueur peut créer un compte pour garder ses **statistiques** d'une partie à l'autre. Supabase sait transformer un joueur anonyme en compte permanent sans changer son identifiant.
- **Équipes de départ** : une option du lobby, au choix du créateur :
  - **tirage au sort** (nombre de chasseurs réglable) ;
  - **choix** par le créateur.

### Capture d'un survivant (système de confiance)
- Le chasseur touche **« J'ai attrapé… »** et choisit le survivant.
- Le survivant reçoit **« X dit t'avoir attrapé »** avec deux boutons : **Confirmer** / **Contester**.
- **Confirmer** : la capture est validée par le serveur (le survivant passe chasseur, +20 points au chasseur, fin de partie si c'était le dernier survivant).
- **Contester** : rien ne se passe (le chasseur est prévenu).
- Sans réponse au bout de **60 s**, la demande **expire**.
- Une seule demande en attente par survivant ; un chasseur ne peut pas envoyer plus d'une demande toutes les **10 s**.
- La distance GPS entre les deux est enregistrée à titre indicatif, mais n'est pas vérifiée.

### Fin de partie
- Les **chasseurs** gagnent s'ils attrapent tous les survivants avant la fin du temps.
- Sinon, les **survivants encore libres** gagnent, classés par points.

### Messagerie
- **Messages privés uniquement** (d'un joueur à un autre), pas de chat de groupe.
- On ne peut écrire qu'à un joueur de **sa propre équipe**.
- Un survivant capturé ne voit plus ses conversations avec les survivants : il peut désormais écrire aux chasseurs.
- Seule exception : les capacités « message infiltré » (voir plus bas).

### Zones
- Les zones apparaissent **aléatoirement** dans le périmètre de la partie (en évitant les zones interdites).
- Forme : un **cercle de 25 m de rayon** (plus grand que l'imprécision du GPS, de 5 à 20 m).
- Zones actives en même temps : **3** (réglable dans le lobby).
- **Capture** (survivants uniquement) : rester **30 s** dans la zone. C'est vérifié par le serveur avec PostGIS.
- Une zone capturée rapporte **10 points** au survivant qui l'a capturée (crédités à la fin du tour), puis elle disparaît et une nouvelle zone apparaît ailleurs.

### Points
- Les points sont **individuels** : chaque joueur dépense les siens.
- **Survivants** : 10 points par zone capturée.
- **Chasseurs** : **20 points** par survivant capturé, plus **2 points par tour** pour chaque chasseur. Sans ce revenu régulier, ils ne pourraient jamais utiliser leurs capacités.
- Un survivant capturé **perd ses points** et repart à 0 en tant que chasseur.
- Chaque capacité a un **temps de recharge de 3 tours** par joueur, pour éviter qu'on l'enchaîne.

### Capacités des survivants
| Capacité | Effet | Coût |
|---|---|---|
| Message infiltré | Envoie un message privé à un chasseur, affiché sous le nom d'un autre chasseur | 10 |
| Position floue | Pendant **3 tours**, la position révélée est un point au hasard dans un cercle de **80 m** de rayon autour de la vraie position | 10 |
| Tour prolongé | Le tour en cours dure **30 s de plus**, pour tout le monde (**une seule fois par tour** pour toute l'équipe) | 15 |
| Fausse position | Le joueur choisit un point à **175 m maximum** de sa vraie position : c'est ce point qui est révélé au prochain tour | 20 |
| Invisibilité | La position n'est **pas révélée** au prochain tour | 25 |

### Capacités des chasseurs
| Capacité | Effet | Coût |
|---|---|---|
| Message infiltré | Envoie un message privé à un survivant, affiché sous le nom d'un autre survivant | 10 |
| Fausse position | Le joueur choisit un point à **175 m maximum** de sa vraie position : c'est ce point qui est révélé au prochain tour | 15 |
| Invisibilité | La position n'est **pas révélée** au prochain tour | 20 |
| Révélation générale | **15 s après l'activation**, les positions de tous les survivants sont révélées, en dehors du rythme des tours (**une seule fois par tour** pour toute l'équipe) | 30 |

### Règles d'interaction (proposées, à valider)
- Le serveur vérifie toutes les capacités : solde de points suffisant, recharge terminée, distance ≤ 175 m pour la fausse position.
- Si plusieurs capacités sont actives, l'ordre est : **invisibilité**, puis **fausse position** (révélée telle quelle, sans flou), puis **position floue**.
- La **révélation générale** respecte les capacités actives des survivants (invisibilité, fausse position, position floue). Sinon, ces capacités ne serviraient à rien face à elle.
- Pendant les 15 s qui précèdent la révélation générale, les survivants voient un **compte à rebours**. Ils ont donc le temps de réagir (fuir, activer une capacité).
- Pour le message infiltré, l'expéditeur choisit sous quel nom le message apparaît. Le serveur garde la trace du vrai expéditeur, pour l'afficher en fin de partie.

## Contraintes du projet
- Projet **non lucratif** : **0 € de budget**, uniquement des services gratuits.
- **Android uniquement** (pas d'iOS).
- Approche : **web app uniquement**, publiée sur **GitHub Pages**. Décision (décembre 2026) : pas de Capacitor ni d'APK.
- Conséquence : un site web ne peut pas envoyer la position écran éteint (le navigateur met la page en pause). Il faut garder l'écran allumé pendant la partie.

## Pile technique
- **Vite + React + TypeScript**
- **MapLibre GL JS** + tuiles **OpenFreeMap** (gratuit, sans clé API) : `https://tiles.openfreemap.org/styles/liberty`
- **Supabase**, offre gratuite : base de données Postgres + **PostGIS** (zones), temps réel, authentification. Attention : un projet gratuit est mis en pause après 7 jours d'inactivité.
- GPS via `navigator.geolocation` (nécessite **HTTPS**, sauf sur localhost).
- Hébergement de test en extérieur : GitHub Pages ou Cloudflare Pages (gratuits, en HTTPS).

## Principes de conception
- **Le serveur est la seule autorité** : le téléphone envoie sa position, mais le serveur décide (captures, zones, points), pour éviter la triche.
- Les positions sont envoyées souvent (toutes les 10 à 20 s), mais seul un **instantané par tour** (toutes les 1 min 30) est diffusé à l'équipe adverse. Les coéquipiers, eux, se voient en direct.
- **Capture d'un survivant** : le GPS est trop imprécis (5 à 20 m en ville) pour décider seul. Choix retenu : un **système de confiance** (le chasseur déclare, le survivant confirme), voir « Capture d'un survivant ». L'idée du QR code est abandonnée (la table `player_secrets` n'est plus utilisée).
- **Capture de zone** : il faut rester X secondes dans un polygone. La vérification se fait côté serveur avec PostGIS.
- Prévoir un **mode debug** : un clic sur la carte déplace le joueur.
- Tests multi-joueurs sur PC : plusieurs onglets Chrome, chacun avec une position simulée (F12 > ⋮ > More tools > Sensors).
- À penser : RGPD (données de localisation, suppression en fin de partie), zones interdites (routes, voies ferrées), bouton pause/urgence.

## Environnement
- PC Windows, PowerShell.
- Projet : `E:\Programmation\chasse-a-l-homme`
- Installés : Node.js (LTS), Git, VS Code.

## Avancement
- [x] 1. Node.js installé
- [x] 2. Git installé
- [x] 3. VS Code installé
- [x] 4. Projet créé : `npm create vite@latest chasse-a-l-homme -- --template react-ts`
- [x] 5. `npm install`
- [x] 6. `npm install maplibre-gl @supabase/supabase-js` (OK, 0 vulnérabilité)
- [x] 7. `npm run dev` : vérifier `http://localhost:5173`
- [x] 8. HTTPS pour le téléphone : `npm install -D @vitejs/plugin-basic-ssl`, puis `vite.config.ts` avec `basicSsl()` et `server: { host: true }`. Ouvrir l'adresse `Network` (https://192.168.x.x:5173) sur le téléphone, même Wi-Fi, accepter l'avertissement de certificat, autoriser Node dans le pare-feu (réseaux privés).
- [x] 9. Test GPS : `App.tsx` minimal avec `watchPosition` (latitude, longitude, précision).
- [x] 10. Feuille de route n° 1 : carte MapLibre plein écran + marqueur de ma position + bouton « Me recentrer » (testé sur le téléphone).
  - Piège résolu : avec Vite, MapLibre v6 ne trouve pas son worker (« Worker failed to load »). Solution dans `App.tsx` : `import urlWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'` puis `maplibregl.setWorkerUrl(urlWorker)`.
- [x] 11. Feuille de route n° 2 : projet Supabase + tables.
- [x] 12. Feuille de route n° 3 : envoi des positions + tours.
  - [x] App branchée sur Supabase : `src/supabase.ts` (client typé + connexion anonyme), `.env.local` (non versionné), `src/database.types.ts` (types générés, à régénérer après chaque migration)
  - [x] Écran d'accueil `src/Accueil.tsx` (pseudo, créer, rejoindre) ; `src/Carte.tsx` (code de la partie + joueurs rechargés toutes les 5 s) ; partie mémorisée dans `localStorage`. Testé à deux (PC + téléphone).
  - [x] Migration 4 (`20261128155743_positions_visibles.sql`) : fonction `visible_positions` (règle « Qui voit qui »), testée (6 cas)
  - [x] Envoi de la position toutes les 15 s + affichage des autres joueurs (marqueurs bleus, lecture toutes les 5 s) dans `Carte.tsx`. Testé PC + téléphone.
  - [x] Lancer la partie : migration 5 (`20261128160749_lancer_partie.sql`, `start_game`, testée sur 9 cas) + bouton « Lancer » et cases « chasseur » pour le créateur dans `Carte.tsx`. Testé PC + téléphone.
  - [x] Fin de tour : migration 6 (`20261128161848_fin_de_tour.sql`) : `private.end_rounds()` (révélations, +2 pts par chasseur, tour suivant ou fin de partie) appelée par la tâche `pg_cron` « fin-de-tour » toutes les 5 s ; `latest_reveals` (security invoker, la RLS filtre). Testée (10 cas). Affichage : compte à rebours + points orange « Pseudo · T3 » dans `Carte.tsx`. Testé PC + téléphone.
  - Suivi de la tâche : `select * from cron.job_run_details order by start_time desc limit 5;`
- [x] 13. Feuille de route n° 4 : mode debug (case à cocher dans le panneau, visible seulement avec `npm run dev` grâce à `import.meta.env.DEV` ; clic sur la carte = position envoyée). Testé.
- [x] 14. Feuille de route n° 5 : messages privés. Migration 7 (`20261128163505_messages_prives.sql`) : `send_message` (même équipe, 1–500 caractères, 1 message/s) et `my_messages` (ne renvoie jamais le vrai expéditeur ; seulement les correspondants de son équipe actuelle). Testée (12 cas). Écran `src/Messagerie.tsx` (bouton « ✉ Messages » + badge, liste, bulles, lecture toutes les 3 s). Testé à deux.
- [x] 15. Feuille de route n° 6 : capture par confirmation. Migration 8 (`20261129100536_capture_confirmee.sql`) : table `capture_claims` + `claim_capture` / `answer_capture` (testée, 14 cas). Écran `src/Capture.tsx` (bouton « 🎯 J'ai attrapé… » du chasseur, alerte Confirmer/Contester du survivant, lecture toutes les 3 s) ; points affichés dans le bandeau d'équipe. Testé à deux.
- [x] 16. Feuille de route n° 9 : lobby (fait avant les zones, car elles ont besoin du périmètre).
  - [x] Migration 9 (`20261129101658_lobby_reglages.sql`) : `update_game_settings`, `set_perimeter` (GeoJSON, polygone valide, 1 ha à 25 km²), `get_perimeter`, `start_game` exige un périmètre. Testée (15 cas).
  - [x] Écran `src/Reglages.tsx` (résumé pour tous, formulaire ⚙ pour le créateur). Testé.
  - [x] Dessin du périmètre : `src/Perimetre.tsx` (le créateur touche la carte pour placer les coins, puis « ✓ Valider » → `set_perimeter` ; contour rouge visible par tous via `get_perimeter`, lu toutes les 5 s). Sans périmètre, le serveur bloque le lancement. Testé.
  - À faire plus tard (anti-triche) : le serveur ne peut pas vérifier un GPS ; prévoir un contrôle de vitesse dans `send_position` (refuser un déplacement impossible, ex. > 50 km/h à pied).
  - Note : sur PC, la position vient du Wi-Fi/IP (précision ~1 500 m) ; c'est normal, le vrai GPS n'existe que sur le téléphone.
  - [x] Projet créé : `chasse-a-l-homme`, réf. `dopfstsbpcfrkjtjigvf`, région `eu-central-1` (Francfort), Postgres 17. URL : `https://dopfstsbpcfrkjtjigvf.supabase.co`
  - [x] Connecteur Supabase (MCP) branché pour l'assistant
  - [x] Migration 1 (`supabase/migrations/20261128150803_tables_initiales.sql`) : PostGIS + 10 tables, RLS activée partout, sans policy (tout est fermé)
  - [x] Migration 2 (`20261128151339_acces_et_fonctions.sql`) : règles de lecture RLS + fonctions `create_game`, `join_game`, `send_position` (schéma `private` pour les fonctions utilitaires des règles)
  - [x] Migration 3 (`20261128151626_droits_lecture.sql`) : `revoke all` pour `anon`/`authenticated`, puis `grant select` aux joueurs sur les 7 tables lisibles
  - [x] Test complet (14 vérifications) dans un bloc `do` annulé par une erreur finale : tout passe, base restée vide
  - [x] Connexion anonyme activée (Authentication > Sign In / Providers). Les anonymes ont le rôle `authenticated` : les règles RLS ne doivent jamais dire « tout utilisateur connecté peut lire », toujours « membre de la partie » ou « sa propre ligne ».
  - Méthode : chaque changement de la base = un fichier dans `supabase/migrations/`, appliqué via le connecteur Supabase. Renommer le fichier avec la version renvoyée par le serveur.
  - Piège : dans ce projet, `anon` et `authenticated` n'ont **aucun droit par défaut** sur les nouvelles tables. Chaque nouvelle table lisible doit recevoir un `grant select ... to authenticated` explicite, en plus de sa règle RLS.
  - Alerte « SECURITY DEFINER exécutable par authenticated » sur `create_game`, `join_game`, `send_position` : voulue (c'est l'API du jeu).
- [x] 17. Feuille de route n° 12 (avancée pour jouer en 4G) : GitHub Pages.
  - [x] `vite.config.ts` : `base: '/chasse-a-l-homme/'` pour le build seulement ; `.github/workflows/deploy.yml` (build + publication à chaque push sur main)
  - [x] Dépôt rendu public, Pages activé (Source : GitHub Actions), variables `VITE_SUPABASE_URL` et `VITE_SUPABASE_PUBLISHABLE_KEY` dans Settings > Secrets and variables > Actions > Variables
  - [x] Test en 4G : `https://closter.github.io/chasse-a-l-homme/` (2 parties OK). Problème relevé : batterie, plus de 1 % par minute sur le téléphone du créateur.
  - [ ] Économie de batterie, étape 1 : lectures espacées (positions 10 s, état 10 s + relecture en fin de tour, révélations à chaque nouveau tour + 30 s, messages et captures 5 s, périmètre lu une fois en partie) et mises en pause quand l'écran est éteint (`src/visibilite.ts`). Environ 50 requêtes par minute au lieu de 100. À tester en 4G.
  - Étape 2, plus tard : temps réel Supabase à la place des lectures répétées.
- [x] 18. Feuille de route n° 7 : zones aléatoires + capture + points.
  - [x] Migration 10 (`20261129183347_zones.sql`) : déclencheur `zones_au_lancement` (zones créées au passage lobby → running), `private.spawn_zone` (point au hasard dans le périmètre rétréci du rayon, à 100 m des autres zones si possible), `private.check_zones` appelée par `send_position` (chrono dans `zone_presence`, remis à zéro après 40 s de silence, capture après `zone_capture_s`, nouvelle zone), `end_rounds` verse +10 pts par zone aux joueurs encore survivants (`zones.credited`), `active_zones` (zones actives + mes zones non versées + mon chrono). Testée (21 cas).
  - [x] Écran `src/Zones.tsx` : disques jaunes (vert quand j'y suis), chrono « Capture de zone : 15 / 30 s », « +10 pts à la fin du tour ». Testé (capture + points en fin de tour).
  - [x] Migration 11 (`20261129184458_zones_sur_chemins.sql`) : table interne `zone_candidates`, `set_zone_candidates` (créateur, lobby, 3 000 points max, hors périmètre ignorés), `spawn_zone` tire d'abord parmi ces points, sinon au hasard. Testée (11 cas).
  - [x] `src/chemins.ts` : à la validation du périmètre, requête Overpass (OpenStreetMap) des trottoirs, chemins, rues calmes, places et parcs (sans grands axes, voies ferrées, passages piétons, ni lieux privés), découpés en points tous les 20 m et envoyés au serveur. Message au créateur dans `Perimetre.tsx`. Testé.
- Publication : `deploy.yml` a deux tâches (`compilation`, puis `publication`), car la mise en ligne ne trouvait parfois pas l'artifact tout juste envoyé (« No artifacts named github-pages »). Si l'erreur revient : onglet Actions > « Re-run failed jobs ».
- [x] 19. Feuille de route n° 8 : capacités.
  - [x] Migration 12 (`20261130183455_capacites_base.sql`) : `private.ability_catalog` (seul endroit des coûts et durées), `use_ability` (points, recharge de 3 tours, refus si le tour se termine), `my_abilities`, `private.insert_reveals` (révélations après capacités, réutilisable pour la révélation générale), `ability_uses.team` (les capacités de survivant s'arrêtent à la capture). Invisibilité et position floue. Testée (28 cas).
  - [x] Migration 13 (`20261130184142_flou_80_m.sql`) : la position floue passe de 40 à 80 m maximum (dans `private.insert_reveals`). Testée (5 cas, dont 300 tirages).
  - [x] Écran `src/Capacites.tsx` : bouton « ⚡ Capacités », coûts et recharges lus sur le serveur (sans lecture répétée), rappel des capacités actives. Testé.
  - [x] Migration 14 (`20261130184906_fausse_position.sql`) : fausse position (20 pts survivant, 15 pts chasseur). `use_ability` reçoit en plus `p_lat` / `p_lng` (facultatifs) et vérifie, avant le paiement, une position reçue il y a moins d'une minute et un point à 175 m maximum ; `insert_reveals` révèle ce point. Testée (18 cas).
  - [x] Choix du point : `src/ChoixPoint.tsx` (cercle violet de 175 m, point à toucher, Valider / Annuler), avertissements dans `Capacites.tsx` quand deux capacités se gênent, calculs partagés dans `src/geo.ts`. Testé.
  - [x] Migration 15 (`20261201175736_tour_prolonge.sql`) : tour prolongé (15 pts, survivants, +30 s sur `round_ends_at`, `ends_at` inchangé). Une seule fois par tour pour toute la partie, même si son auteur est attrapé ; le tour suivant garde sa durée normale. Testée (15 cas).
  - [x] Tour prolongé dans `Capacites.tsx` (texte + rappel « +30 s sur ce tour »). Testé.
  - [x] Migration 16 (`20261201180621_revelation_generale.sql`) : révélation générale (30 pts, chasseurs, une par tour). `games.general_reveal_at` (heure prévue, lisible par les joueurs, sans l'auteur), `private.general_reveals` ; la tâche pg_cron « fin-de-tour » lance maintenant `general_reveals` puis `end_rounds` (une erreur dans la première bloquerait aussi les fins de tour). Refus si une autre est en attente ou si la partie finit avant. Testée (18 cas).
  - [x] Révélation générale à l'écran : `src/AlerteRevelation.tsx` (compte à rebours, lu toutes les 5 s par les survivants seulement, écran allumé), 📡 sur les points révélés. Testé.
  - [x] Migration 17 (`20261201181200_mode_test.sql`) : mode test, pour essayer les capacités sans attendre. `games.test_mode` (décoché par défaut, verrouillé au lancement), `set_test_mode` (créateur, lobby), `admin_set_points` (créateur, partie de test en cours, 0 à 1 000 points). Testée (15 cas).
  - [x] Écran `src/ModeTest.tsx` : case « 🧪 Mode test » dans le lobby, étiquette « Partie de test » pour tous, panneau « 🧪 Admin » du créateur (+10, +50, 0, nombre précis). Marche aussi sur le site en ligne. Testé.
  - [x] Migration 18 (`20261202182411_message_infiltre.sql`) : message infiltré (10 pts, les deux équipes). Le corps de `use_ability` passe dans `private.activer_capacite` (partagée) ; `use_ability` refuse le message infiltré ; `send_infiltrated_message` vérifie destinataire adverse, nom affiché = coéquipier du destinataire, texte 1–500, PUIS paie, PUIS enregistre (`sender_id` = vrai expéditeur, jamais renvoyé par `my_messages`). Testée (20 cas, dont les autres capacités).
  - [x] Formulaire dans `Capacites.tsx` (destinataire, nom affiché, texte ; grisé si l'équipe adverse a moins de 2 joueurs). Testé à 3 joueurs.
- [x] 20. Points cachés aux adversaires.
  - [x] Migration 19 (`20261204175231_points_caches.sql`) : `players.points` n'est plus lisible directement (droits colonne par colonne) ; `game_players` renvoie les joueurs avec les points de moi et de mes coéquipiers (null pour les adversaires ; tout pour le créateur d'une partie de test et une fois la partie finie). Retrait de TRUNCATE / REFERENCES / TRIGGER sur toutes les tables (TRUNCATE ignore la RLS), aussi pour les futures tables. Testée (11 cas).
  - [x] `Carte.tsx` (liste via `game_players`, points des coéquipiers affichés) et `ModeTest.tsx`. Testé.
  - Piège : une nouvelle colonne de `players` n'est pas lisible tant qu'on n'ajoute pas `grant select (colonne) on public.players to authenticated`.

- [x] 21. Feuille de route n° 10 : fin de partie.
  - [x] Migration 20 (`20261204192742_fin_de_partie.sql`) : déclencheur `nettoyage_fin_de_partie` (passage à `finished`, par le temps ou par la dernière capture) qui efface positions, révélations, présences dans les zones, points des fausses positions, et fait expirer les demandes de capture ; `final_results` (classement : équipe gagnante d'abord, puis points ; captures et zones par joueur) et `infiltrated_messages` (vrai auteur, nom affiché, destinataire, texte ; visibles par tous), seulement une fois la partie finie. Testée (11 cas, les deux façons de finir).
  - [x] Écran `src/FinDePartie.tsx` (s'ouvre tout seul : vainqueur, classement, messages infiltrés, « Voir la carte » / « Quitter la partie ») ; `Carte.tsx` n'envoie plus la position une fois la partie finie. Testé.
  - [x] Migration 21 (`20261204202012_menage_parties.sql`) : `private.menage_parties()` supprime les parties créées il y a plus de 24 h (sauf une partie en cours avant son heure de fin), tout le reste part en cascade ; tâche pg_cron « menage-parties » toutes les heures (minute 17). Testée (8 cas).
  - Pour l'étape 11 : enregistrer les statistiques dans une table à part AVANT ce ménage. Les comptes anonymes (auth.users) ne sont pas supprimés.

- [x] 22. Site installable comme une application (PWA) : `public/manifest.webmanifest` (nom, plein écran, portrait, couleurs), icônes `public/icon-192.png` et `icon-512.png` (cible rouge, dessin dans la zone sûre pour la découpe d'Android), liens dans `index.html` (Vite ajoute `/chasse-a-l-homme/` à la compilation). Testé sur le téléphone (Chrome > ⋮ > « Installer l'application »).

- [x] 23. Feuille de route n° 11 : comptes facultatifs + statistiques.
  - [x] Réglages Supabase (Authentication > Sign In / Providers) : Email activé, « Confirm email » et « Secure email change » désactivés (le service d'e-mails gratuit n'écrit qu'aux membres du projet), connexion anonyme activée.
  - [x] Migration 22 (`20261207174352_statistiques.sql`) : table `player_stats` (une ligne par `user_id`, lecture de sa propre ligne seulement), déclencheur `enregistrement_stats` à la fin de la partie (avant `nettoyage_fin_de_partie`, ordre alphabétique), parties de test ignorées. Migration 23 (`20261207174730_stats_victoire.sql`) : victoire = équipe gagnante ET jamais attrapé (un survivant attrapé garde ses stats des deux rôles). Testées.
  - [x] Écran `src/Compte.tsx` sur l'accueil : statistiques, « Créer un compte » (`updateUser` e-mail puis mot de passe : même `user_id`), « Se connecter » (`signInWithPassword`, les stats du joueur anonyme sont perdues), « Se déconnecter ». `oublierConnexion()` dans `supabase.ts`. Testé.
  - [x] Migration 24 (`20261212105414_supprimer_compte.sql`) : `delete_my_account` (sans paramètre) supprime la ligne `auth.users` de l'appelant, le reste part en cascade (y compris les parties dont il est l'hôte). Refusé pendant une partie en cours, ou si d'autres joueurs attendent dans un lobby qu'il a créé. Testée (9 cas).
  - [x] Bouton « Supprimer mon compte » + confirmation dans `Compte.tsx`. Testé.
  - [x] Compte supprimé ailleurs : `connexionAnonyme()` (`supabase.ts`) vérifie avec `getUser()` que le compte existe encore, sinon crée un nouveau joueur anonyme. Réseau coupé ou serveur en panne : la session est gardée. Testé (8 cas simulés + navigateur).

- [x] 24. Carte et menu séparés (`Carte.tsx`). Reste à essayer dans une vraie partie à plusieurs.
  - Carte : barre du haut (mes points, fin du tour, fin de partie), icône ✉ seulement s'il y a un message non lu, ⌖, « ☰ Menu » (⚠ si erreur), compteur avant la prochaine lecture des points bleus (10 s ; joueurs dans le lobby, coéquipiers en partie). Menu plein écran : onglets Partie / Capacités / Messages, et « 🎯 J'ai attrapé… » au-dessus pour le chasseur.
  - Page par défaut : menu dans le lobby, carte en partie. La carte n'est jamais détruite : le menu est posé par-dessus.
  - Piège : le menu caché est en `display: none` (la messagerie doit continuer à lire). Ce qui doit se voir aussi sur la carte (alerte de capture, choix d'un point, dessin du périmètre, fin de partie) passe par `createPortal(…, document.body)`.

## Feuille de route
1. Carte MapLibre avec ma position
2. Projet Supabase + tables : `games`, `players` (équipe, statut), `positions`, `zones` (polygones PostGIS), `captures`
3. Envoi des positions + tours (révélation à l'équipe adverse à chaque fin de tour)
4. Mode debug (clic sur la carte = déplacement)
5. Messages privés entre coéquipiers
6. Capture de survivant par confirmation (le chasseur déclare, le survivant confirme, puis passe chasseur)
7. Zones aléatoires + capture + points
8. Capacités (survivants puis chasseurs, voir « Règles du jeu »)
9. Lobby : création de partie, code pour rejoindre, périmètre dessiné sur la carte, durée, durée du tour, nombre de zones, attribution des équipes (tirage ou choix)
10. Fin de partie : vainqueurs, classement, suppression des positions (RGPD)
11. Comptes facultatifs + statistiques (ne pas compter les parties de test : `games.test_mode`)
12. Déploiement de test (GitHub Pages / Cloudflare Pages)
13. ~~Passage à Capacitor → APK Android~~ : abandonné, le jeu reste un site sur GitHub Pages

## Consignes pour l'assistant
- Répondre en **français**.
- Expliquer chaque étape et chaque commande (je débute en JavaScript/TypeScript ; je fais déjà des scripts Python et de l'automatisation).
- Pour chaque commande, indiquer la sortie attendue approximative.
- Avancer par petites étapes testables.
