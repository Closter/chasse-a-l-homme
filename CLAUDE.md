# Chasse à l'homme : jeu de chasse à l'homme réelle en ville

## Le concept
- Jeu mobile qui se joue en extérieur, dans une zone définie (une ville, un quartier).
- **Deux équipes :**
  - **Survivants** : échappent aux chasseurs et capturent des zones pour gagner des points. Ces points servent à acheter des capacités (invisibilité temporaire, fausse position, radar…).
  - **Chasseurs** : attrapent les survivants. Un survivant attrapé **devient chasseur**.
- Les positions des joueurs sont **révélées périodiquement** (par exemple toutes les minutes).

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
- Les positions sont envoyées souvent (toutes les 10 à 20 s), mais seul un **instantané par minute** est diffusé à l'équipe adverse.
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
3. Envoi des positions + révélation toutes les minutes à l'équipe adverse
4. Mode debug (clic sur la carte = déplacement)
5. Capture de survivant par QR code (le survivant passe chasseur)
6. Capture de zones + points
7. Capacités
8. Lobby : création de partie, code pour rejoindre, périmètre dessiné sur la carte, durée
9. Déploiement de test (GitHub Pages / Cloudflare Pages)
10. Passage à Capacitor → APK Android avec localisation en arrière-plan

## Consignes pour l'assistant
- Répondre en **français**.
- Expliquer chaque étape et chaque commande (je débute en JavaScript/TypeScript ; je fais déjà des scripts Python et de l'automatisation).
- Pour chaque commande, indiquer la sortie attendue approximative.
- Avancer par petites étapes testables.
