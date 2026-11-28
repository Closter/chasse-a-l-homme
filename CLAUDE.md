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

### Messagerie
- Chaque équipe a son **chat d'équipe** : seuls ses membres le lisent.
- Un survivant capturé quitte le chat des survivants et rejoint celui des chasseurs.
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
| Message infiltré | Envoie un message dans le chat des chasseurs, affiché sous le nom d'un chasseur | 10 |
| Position floue | Pendant **3 tours**, la position révélée est un point au hasard dans un cercle de **40 m** autour de la vraie position | 10 |
| Tour prolongé | Le tour en cours dure **30 s de plus**, pour tout le monde | 15 |
| Fausse position | Le joueur choisit un point à **175 m maximum** de sa vraie position : c'est ce point qui est révélé au prochain tour | 20 |
| Invisibilité | La position n'est **pas révélée** au prochain tour | 25 |

### Capacités des chasseurs
| Capacité | Effet | Coût |
|---|---|---|
| Message infiltré | Envoie un message dans le chat des survivants, affiché sous le nom d'un survivant | 10 |
| Fausse position | Le joueur choisit un point à **175 m maximum** de sa vraie position : c'est ce point qui est révélé au prochain tour | 15 |
| Invisibilité | La position n'est **pas révélée** au prochain tour | 20 |
| Révélation générale | **15 s après l'activation**, les positions de tous les survivants sont révélées, en dehors du rythme des tours | 30 |

### Règles d'interaction (proposées, à valider)
- Le serveur vérifie toutes les capacités : solde de points suffisant, recharge terminée, distance ≤ 175 m pour la fausse position.
- La **révélation générale** respecte les capacités actives des survivants (invisibilité, fausse position, position floue). Sinon, ces capacités ne serviraient à rien face à elle.
- Pendant les 15 s qui précèdent la révélation générale, les survivants voient un **compte à rebours**. Ils ont donc le temps de réagir (fuir, activer une capacité).
- Pour le message infiltré, l'expéditeur choisit sous quel nom le message apparaît. Le serveur garde la trace du vrai expéditeur, pour l'afficher en fin de partie.

## Contraintes du projet
- Projet **non lucratif** : **0 € de budget**, uniquement des services gratuits.
- **Android uniquement** (pas d'iOS).
- Approche : **web app d'abord** pour mettre au point les règles, puis **Capacitor** pour la transformer en APK Android (localisation en arrière-plan via un plugin Capacitor), sans réécrire le code.
- Distribution finale : APK sur GitHub Releases (et éventuellement Obtainium pour les mises à jour). Pas de Play Store.

## Pile technique
- **Vite + React + TypeScript**
- **MapLibre GL JS** + tuiles **OpenFreeMap** (gratuit, sans clé API) : `https://tiles.openfreemap.org/styles/liberty`
- **Supabase**, offre gratuite : base de données Postgres + **PostGIS** (zones), temps réel, authentification. Attention : un projet gratuit est mis en pause après 7 jours d'inactivité.
- GPS via `navigator.geolocation` (nécessite **HTTPS**, sauf sur localhost).
- Hébergement de test en extérieur : GitHub Pages ou Cloudflare Pages (gratuits, en HTTPS).

## Principes de conception
- **Le serveur est la seule autorité** : le téléphone envoie sa position, mais le serveur décide (captures, zones, points), pour éviter la triche.
- Les positions sont envoyées souvent (toutes les 10 à 20 s), mais seul un **instantané par tour** (toutes les 1 min 30) est diffusé à l'équipe adverse.
- **Capture d'un survivant** : le GPS est trop imprécis (5 à 20 m en ville), donc la capture se fait par **scan d'un QR code** personnel affiché sur le téléphone du survivant (éventuellement combiné à une distance GPS de moins de 30 m).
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
- [ ] 11. Feuille de route n° 2 : projet Supabase + tables.

## Feuille de route
1. Carte MapLibre avec ma position
2. Projet Supabase + tables : `games`, `players` (équipe, statut), `positions`, `zones` (polygones PostGIS), `captures`
3. Envoi des positions + tours (révélation à l'équipe adverse à chaque fin de tour)
4. Mode debug (clic sur la carte = déplacement)
5. Chat d'équipe
6. Capture de survivant par QR code (le survivant passe chasseur)
7. Zones aléatoires + capture + points
8. Capacités (survivants puis chasseurs, voir « Règles du jeu »)
9. Lobby : création de partie, code pour rejoindre, périmètre dessiné sur la carte, durée, durée du tour, nombre de zones
10. Déploiement de test (GitHub Pages / Cloudflare Pages)
11. Passage à Capacitor → APK Android avec localisation en arrière-plan

## Consignes pour l'assistant
- Répondre en **français**.
- Expliquer chaque étape et chaque commande (je débute en JavaScript/TypeScript ; je fais déjà des scripts Python et de l'automatisation).
- Pour chaque commande, indiquer la sortie attendue approximative.
- Avancer par petites étapes testables.
