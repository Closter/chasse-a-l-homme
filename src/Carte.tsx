import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// « ?url » : Vite ne charge pas le fichier, il nous donne juste son adresse
import urlWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { connexionAnonyme, supabase, type Partie } from './supabase'
import { Messagerie } from './Messagerie'
import { Capture } from './Capture'
import { Reglages } from './Reglages'
import { Perimetre } from './Perimetre'
import { Zones } from './Zones'
import { Capacites } from './Capacites'
import { AlerteRevelation } from './AlerteRevelation'
import { ModeTest } from './ModeTest'
import { FinDePartie } from './FinDePartie'
import type { Database, Tables } from './database.types'
import { usePageVisible } from './visibilite'

// MapLibre calcule les tuiles dans un « worker » (un fil d'exécution séparé).
// Vite déplace la bibliothèque dans son cache, donc MapLibre ne retrouve plus
// ce fichier tout seul : on lui donne son adresse explicitement.
maplibregl.setWorkerUrl(urlWorker)

// Style de carte OpenFreeMap : gratuit, sans clé API
const STYLE_CARTE = 'https://tiles.openfreemap.org/styles/liberty'

const ENVOI_POSITION_MS = 15_000 // envoi de ma position au serveur
// Lectures du serveur : espacées pour économiser la batterie et la 4G
// (chaque requête réveille l'antenne pendant plusieurs secondes)
const LECTURE_AUTRES_MS = 10_000 // positions en direct (elles changent toutes les 15 s)
const LECTURE_REVELATIONS_MS = 30_000 // sécurité : relues surtout à chaque nouveau tour
const LECTURE_JOUEURS_MS = 10_000 // liste des joueurs + état de la partie
const MARGE_FIN_TOUR_MS = 3_000 // le serveur passe au tour suivant dans les 5 s
const MARGE_REVELATION_MS = 6_000 // la révélation générale a lieu dans les 5 s

// Ce qu'on garde de chaque mesure GPS
type Position = {
  latitude: number
  longitude: number
  precision: number // en mètres (rayon d'incertitude)
  heure: string
}

// Un joueur tel qu'on l'affiche : 4 colonnes de la table players
// Points : null pour les adversaires (le serveur les cache)
type Joueur = Database['public']['Functions']['game_players']['Returns'][number]

// L'état de la partie : quelques colonnes de la table games
type EtatPartie = Pick<
  Tables<'games'>,
  | 'status'
  | 'host_user_id'
  | 'hunter_count'
  | 'current_round'
  | 'round_ends_at'
  | 'ends_at'
  | 'winner'
  | 'duration_min'
  | 'round_duration_s'
  | 'zone_count'
  | 'general_reveal_at'
  | 'test_mode'
>

// Les deux pages de l'écran, et les onglets du menu
type Page = 'carte' | 'menu'
type Onglet = 'partie' | 'capacites' | 'messages'

// Libellés affichés pour chaque équipe
const NOM_EQUIPE = { hunter: 'chasseur', survivor: 'survivant' } as const

type Props = {
  partie: Partie
  onQuitter: () => void
}

const BLEU_COEQUIPIER = '#1e66f5' // position en direct (lobby, coéquipiers)
const ORANGE_ADVERSAIRE = '#ef6c00' // révélation de l'équipe adverse

// Fabrique le marqueur d'un autre joueur : un texte au-dessus d'un point coloré.
// textContent (et pas innerHTML) : un pseudo comme « <script> » reste du texte,
// il ne peut pas injecter de code dans la page.
function creerEtiquette(libelle: string, couleur: string): HTMLElement {
  const conteneur = document.createElement('div')
  conteneur.style.cssText =
    'display:flex;flex-direction:column;align-items:center;pointer-events:none'

  const texte = document.createElement('div')
  texte.textContent = libelle
  texte.style.cssText = `background:${couleur};color:white;font:12px sans-serif;padding:1px 6px;border-radius:4px;margin-bottom:2px;white-space:nowrap`

  const point = document.createElement('div')
  point.style.cssText = `width:14px;height:14px;border-radius:50%;background:${couleur};border:2px solid white;box-shadow:0 0 3px rgba(0,0,0,.5)`

  conteneur.append(texte, point)
  return conteneur
}

// Change le texte d'une étiquette déjà affichée (1er enfant du conteneur)
function majEtiquette(marqueur: maplibregl.Marker, libelle: string) {
  const texte = marqueur.getElement().firstElementChild
  if (texte && texte.textContent !== libelle) texte.textContent = libelle
}

// Affiche une durée en secondes sous la forme « 1:05 »
function formatDuree(secondes: number): string {
  const s = Math.max(0, Math.ceil(secondes))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function Carte({ partie, onQuitter }: Props) {
  const [position, setPosition] = useState<Position | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [envoi, setEnvoi] = useState('Position pas encore envoyée')
  const [joueurs, setJoueurs] = useState<Joueur[]>([])
  // Partie terminée : on n'envoie plus sa position (le serveur la refuse
  // de toute façon). Une « ref », car l'envoi est réglé une seule fois.
  const termineeRef = useRef(false)
  const [etat, setEtat] = useState<EtatPartie | null>(null)
  const [monId, setMonId] = useState<string | null>(null) // mon identifiant Supabase
  // Joueurs cochés « chasseur » par le créateur (Set = ensemble sans doublon)
  const [choix, setChoix] = useState<Set<string>>(new Set())
  const [lancement, setLancement] = useState(false)
  // Augmenter ce compteur relit tout de suite l'état de la partie (après un réglage)
  const [rechargementEtat, setRechargementEtat] = useState(0)
  // L'heure actuelle, mise à jour chaque seconde pour le compte à rebours
  const [maintenant, setMaintenant] = useState(() => Date.now())
  // Page affichée ? (false écran éteint ou appli en arrière-plan : lectures en pause)
  const visible = usePageVisible()
  useEffect(() => {
    const minuterie = setInterval(() => setMaintenant(Date.now()), 1000)
    return () => clearInterval(minuterie)
  }, [])

  // Page choisie par le joueur (null : celle par défaut), onglet du menu,
  // et nombre de messages non lus (compté par la messagerie)
  const [choixPage, setChoixPage] = useState<{
    statut: EtatPartie['status'] | undefined
    page: Page
  } | null>(null)
  const [onglet, setOnglet] = useState<Onglet>('partie')
  const [nonLus, setNonLus] = useState(0)
  // Heure (ms) de la prochaine lecture des positions en direct
  const [prochaineLecture, setProchaineLecture] = useState<number | null>(null)

  // Mon identifiant, pour savoir si je suis le créateur
  useEffect(() => {
    connexionAnonyme().then(setMonId).catch(() => setMonId(null))
  }, [])

  // useRef : une « boîte » qui garde une valeur entre deux affichages,
  // SANS redessiner la page quand elle change (contrairement à useState).
  const conteneurRef = useRef<HTMLDivElement>(null) // le <div> où dessiner la carte
  const carteRef = useRef<maplibregl.Map | null>(null)
  // La même carte, mais en état : le composant Perimetre en a besoin, et
  // doit être redessiné quand elle est prête (une ref ne le préviendrait pas)
  const [carteChargee, setCarteChargee] = useState<maplibregl.Map | null>(null)
  // Vrai pendant le dessin du périmètre ou le choix d'un point :
  // le mode debug ignore alors les clics
  const dessinRef = useRef(false)
  const [dessin, setDessin] = useState(false) // cache les boutons de la carte
  // useCallback : garde la MÊME fonction d'un affichage à l'autre. Sinon, les
  // effets qui en dépendent (ChoixPoint) seraient relancés chaque seconde.
  const signalerDessin = useCallback((actif: boolean) => {
    dessinRef.current = actif
    setDessin(actif)
  }, [])
  const marqueurRef = useRef<maplibregl.Marker | null>(null)
  // Marqueurs des autres joueurs, rangés par identifiant de joueur
  const autresRef = useRef(new Map<string, maplibregl.Marker>())
  // Marqueurs des révélations adverses, rangés par identifiant de joueur
  const revelationsRef = useRef(new Map<string, maplibregl.Marker>())

  // Mode debug : le GPS est ignoré, un clic sur la carte déplace le joueur.
  // Deux versions : l'état (pour l'affichage) et une ref (lue par les
  // fonctions GPS/clic créées une seule fois, qui ne voient pas l'état à jour).
  const [modeDebug, setModeDebug] = useState(false)
  const modeDebugRef = useRef(false)
  function basculerDebug(actif: boolean) {
    setModeDebug(actif)
    modeDebugRef.current = actif
  }
  // Curseur en croix sur la carte quand le mode debug est actif
  useEffect(() => {
    const canvas = carteRef.current?.getCanvas()
    if (canvas) canvas.style.cursor = modeDebug ? 'crosshair' : ''
  }, [modeDebug])

  // ---------------------------------------------------------------------
  // Carte + GPS + envoi de ma position au serveur
  // ---------------------------------------------------------------------
  useEffect(() => {
    if (!conteneurRef.current) return
    let actif = true // passe à false quand on quitte l'écran

    // 1. Créer la carte (centrée sur la France en attendant le GPS)
    const carte = new maplibregl.Map({
      container: conteneurRef.current,
      style: STYLE_CARTE,
      center: [2.35, 46.6], // [longitude, latitude] : attention à l'ordre !
      zoom: 5,
    })
    carte.addControl(new maplibregl.NavigationControl(), 'top-right') // boutons + / − / boussole
    carteRef.current = carte
    // « load » : le style est chargé, on peut ajouter nos propres couches
    carte.on('load', () => {
      if (actif) setCarteChargee(carte)
    })

    // 2. Envoyer la dernière position connue au serveur
    let derniere: Position | null = null
    async function envoyer() {
      if (!derniere || termineeRef.current) return
      const { error } = await supabase.rpc('send_position', {
        p_game_id: partie.game_id,
        p_lat: derniere.latitude,
        p_lng: derniere.longitude,
        p_accuracy_m: derniere.precision,
      })
      if (!actif) return
      setEnvoi(error ? `❌ Envoi : ${error.message}` : `Envoyée à ${new Date().toLocaleTimeString()}`)
    }
    // Toutes les 15 s, même si on ne bouge pas (sinon on « disparaît »
    // au bout de 5 min pour les autres)
    const minuterieEnvoi = setInterval(envoyer, ENVOI_POSITION_MS)

    // 3. Placer mon joueur (appelé par le GPS, ou par un clic en mode debug)
    let premiereMesure = true
    function placer(nouvelle: Position) {
      derniere = nouvelle
      const lngLat: [number, number] = [nouvelle.longitude, nouvelle.latitude]
      setPosition(nouvelle)
      setErreur(null)

      // Créer le marqueur la 1re fois, puis seulement le déplacer
      if (!marqueurRef.current) {
        marqueurRef.current = new maplibregl.Marker({ color: '#d32f2f' })
          .setLngLat(lngLat)
          .addTo(carte)
      } else {
        marqueurRef.current.setLngLat(lngLat)
      }

      // À la première mesure : zoomer sur le joueur et envoyer tout de suite
      if (premiereMesure) {
        carte.flyTo({ center: lngLat, zoom: 17 })
        premiereMesure = false
        envoyer()
      }
    }

    // 4. Suivre la position GPS (ignorée en mode debug)
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (modeDebugRef.current) return
        placer({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          precision: pos.coords.accuracy,
          heure: new Date(pos.timestamp).toLocaleTimeString(),
        })
      },
      (err) => setErreur(`Erreur ${err.code} : ${err.message}`),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    )

    // 5. Mode debug : un clic sur la carte déplace le joueur et l'envoie
    //    aussitôt (le serveur ignore les envois à moins de 3 s d'intervalle ;
    //    l'envoi des 15 s rattrape alors la dernière position)
    carte.on('click', (e) => {
      if (!modeDebugRef.current || dessinRef.current) return
      placer({
        latitude: e.lngLat.lat,
        longitude: e.lngLat.lng,
        precision: 5,
        heure: new Date().toLocaleTimeString(),
      })
      envoyer()
    })

    // 6. Nettoyage : arrêter le GPS, l'envoi, et détruire la carte
    return () => {
      actif = false
      navigator.geolocation.clearWatch(watchId)
      clearInterval(minuterieEnvoi)
      marqueurRef.current = null
      carteRef.current = null
      setCarteChargee(null)
      carte.remove()
    }
  }, [partie.game_id])

  // ---------------------------------------------------------------------
  // Positions des autres joueurs que j'ai le droit de voir (toutes les 5 s)
  // ---------------------------------------------------------------------
  useEffect(() => {
    if (!visible) return // écran éteint : on ne lit rien (les marqueurs restent)
    let actif = true
    const marqueurs = autresRef.current

    async function charger() {
      const debut = Date.now()
      const { data, error } = await supabase.rpc('visible_positions', {
        p_game_id: partie.game_id,
      })
      const carte = carteRef.current
      if (!actif || !carte) return
      setProchaineLecture(debut + LECTURE_AUTRES_MS) // pour le compteur affiché
      if (error) {
        setErreur(error.message)
        return
      }

      // Créer ou déplacer le marqueur de chaque joueur reçu
      const vus = new Set<string>()
      for (const j of data) {
        vus.add(j.player_id)
        const lngLat: [number, number] = [j.lng, j.lat]
        const existant = marqueurs.get(j.player_id)
        if (existant) {
          existant.setLngLat(lngLat)
        } else {
          const marqueur = new maplibregl.Marker({
            element: creerEtiquette(j.name, BLEU_COEQUIPIER),
            anchor: 'bottom',
          })
            .setLngLat(lngLat)
            .addTo(carte)
          marqueurs.set(j.player_id, marqueur)
        }
      }
      // Retirer ceux qui ne sont plus visibles (déconnectés, autre équipe…)
      for (const [id, marqueur] of marqueurs) {
        if (!vus.has(id)) {
          marqueur.remove()
          marqueurs.delete(id)
        }
      }
    }

    charger()
    const minuterie = setInterval(charger, LECTURE_AUTRES_MS)
    return () => {
      actif = false
      clearInterval(minuterie)
    }
  }, [partie.game_id, visible])

  // ---------------------------------------------------------------------
  // Révélations de l'équipe adverse : points orange « Pseudo · T3 », qui
  // restent en place jusqu'à la révélation suivante (📡 = révélation
  // générale). On les relit à chaque nouveau tour (current_round change),
  // quand une révélation générale vient d'être faite (general_reveal_at
  // redevient vide), plus toutes les 30 s par sécurité.
  // ---------------------------------------------------------------------
  const tourActuel = etat?.current_round
  const heureGenerale = etat?.general_reveal_at ?? null
  useEffect(() => {
    if (!visible) return
    let actif = true
    const marqueurs = revelationsRef.current

    async function charger() {
      const { data, error } = await supabase.rpc('latest_reveals', { p_game_id: partie.game_id })
      const carte = carteRef.current
      if (!actif || !carte) return
      if (error) {
        setErreur(error.message)
        return
      }
      const vus = new Set<string>()
      for (const r of data) {
        vus.add(r.player_id)
        const lngLat: [number, number] = [r.lng, r.lat]
        const libelle = `${r.name} · T${r.round_no}${r.kind === 'general' ? ' 📡' : ''}`
        const existant = marqueurs.get(r.player_id)
        if (existant) {
          existant.setLngLat(lngLat)
          majEtiquette(existant, libelle)
        } else {
          const marqueur = new maplibregl.Marker({
            element: creerEtiquette(libelle, ORANGE_ADVERSAIRE),
            anchor: 'bottom',
          })
            .setLngLat(lngLat)
            .addTo(carte)
          marqueurs.set(r.player_id, marqueur)
        }
      }
      // Un joueur devenu coéquipier (survivant capturé) n'est plus « adverse »
      for (const [id, marqueur] of marqueurs) {
        if (!vus.has(id)) {
          marqueur.remove()
          marqueurs.delete(id)
        }
      }
    }

    charger()
    const minuterie = setInterval(charger, LECTURE_REVELATIONS_MS)
    return () => {
      actif = false
      clearInterval(minuterie)
    }
  }, [partie.game_id, visible, tourActuel, heureGenerale])

  // Retirer tous les marqueurs des autres joueurs en quittant l'écran
  // (pas à chaque pause : ils restent affichés quand l'écran se rallume)
  useEffect(() => {
    const autres = autresRef.current
    const revelations = revelationsRef.current
    return () => {
      for (const marqueur of [...autres.values(), ...revelations.values()]) marqueur.remove()
      autres.clear()
      revelations.clear()
    }
  }, [partie.game_id])

  // ---------------------------------------------------------------------
  // État de la partie + liste des joueurs (toutes les 10 s, en pause écran éteint)
  // (Plus tard, le temps réel de Supabase remplacera ces rechargements.)
  // ---------------------------------------------------------------------
  useEffect(() => {
    if (!visible) return
    let actif = true
    async function charger() {
      // Les deux requêtes partent en même temps (Promise.all)
      const [reponseJoueurs, reponsePartie] = await Promise.all([
        // Les points des adversaires arrivent vides (null) : seul le
        // serveur décide qui voit quoi
        supabase.rpc('game_players', { p_game_id: partie.game_id }),
        supabase
          .from('games')
          .select(
            'status, host_user_id, hunter_count, current_round, round_ends_at, ends_at, winner, duration_min, round_duration_s, zone_count, general_reveal_at, test_mode',
          )
          .eq('id', partie.game_id)
          .single(), // une seule ligne attendue
      ])
      if (!actif) return
      if (reponseJoueurs.error) setErreur(reponseJoueurs.error.message)
      else setJoueurs(reponseJoueurs.data)
      if (reponsePartie.error) setErreur(reponsePartie.error.message)
      else {
        setEtat(reponsePartie.data)
        termineeRef.current = reponsePartie.data.status === 'finished'
      }
    }
    charger()
    const minuterie = setInterval(charger, LECTURE_JOUEURS_MS)
    return () => {
      actif = false
      clearInterval(minuterie)
    }
  }, [partie.game_id, rechargementEtat, visible])

  // Relire l'état juste après la fin du tour (3 s de marge pour le serveur),
  // pour voir le nouveau tour sans attendre les 10 s. Le nouveau numéro de
  // tour déclenche à son tour la lecture des révélations (voir plus haut).
  const finTour = etat?.round_ends_at
  useEffect(() => {
    if (!finTour) return
    const delai = Date.parse(finTour) - Date.now() + MARGE_FIN_TOUR_MS
    if (delai < 0) return // déjà passé : la lecture des 10 s s'en chargera
    const minuterie = setTimeout(() => setRechargementEtat((n) => n + 1), delai)
    return () => clearTimeout(minuterie)
  }, [finTour])

  // Même principe pour la révélation générale : relire l'état 6 s après
  // l'heure prévue. Le serveur l'a alors faite et a vidé l'heure, ce qui
  // relance la lecture des révélations.
  useEffect(() => {
    if (!heureGenerale) return
    const delai = Date.parse(heureGenerale) - Date.now() + MARGE_REVELATION_MS
    if (delai < 0) return // déjà passé : la lecture des 10 s s'en chargera
    const minuterie = setTimeout(() => setRechargementEtat((n) => n + 1), delai)
    return () => clearTimeout(minuterie)
  }, [heureGenerale])

  // Bouton « Me recentrer »
  function recentrer() {
    if (position && carteRef.current) {
      carteRef.current.flyTo({ center: [position.longitude, position.latitude], zoom: 17 })
    }
  }

  // Case « chasseur » cochée ou décochée par le créateur
  function basculerChoix(idJoueur: string) {
    setChoix((avant) => {
      const apres = new Set(avant) // on crée un NOUVEL ensemble : React ne voit
      if (apres.has(idJoueur)) apres.delete(idJoueur) // pas les modifications
      else apres.add(idJoueur) // faites « sur place »
      return apres
    })
  }

  // Bouton « Lancer la partie » (créateur seulement)
  async function lancer() {
    setLancement(true)
    setErreur(null)
    const { error } = await supabase.rpc('start_game', {
      p_game_id: partie.game_id,
      // aucune case cochée : on n'envoie rien, le serveur fait un tirage au sort
      p_hunter_ids: choix.size > 0 ? [...choix] : undefined,
    })
    setLancement(false)
    if (error) {
      setErreur(error.message)
      return
    }
    // Recharger tout de suite l'état, sans attendre les 5 s
    setEtat((avant) => (avant ? { ...avant, status: 'running' } : avant))
  }

  // Valeurs calculées à chaque affichage
  const enLobby = etat?.status === 'lobby'
  const jeSuisCreateur = etat !== null && monId !== null && etat.host_user_id === monId
  const moi = joueurs.find((j) => j.id === partie.player_id)
  const monEquipe = moi?.team ?? null
  const mesPoints = moi?.points ?? 0
  const lancementPossible = joueurs.length >= 2 && choix.size < joueurs.length
  // Secondes restantes avant la fin du tour et de la partie
  // (Date.parse transforme le texte « 2026-11-28T16:20:24Z » en millisecondes)
  const resteTour = etat?.round_ends_at ? (Date.parse(etat.round_ends_at) - maintenant) / 1000 : null
  const restePartie = etat?.ends_at ? (Date.parse(etat.ends_at) - maintenant) / 1000 : null

  const enPartie = etat?.status === 'running'

  // Compteur avant la prochaine actualisation des positions en direct : tous
  // les joueurs dans le lobby, mes coéquipiers en partie (rien si je suis seul)
  const suivis = joueurs.filter(
    (j) => j.id !== partie.player_id && (enLobby || (enPartie && j.team === monEquipe)),
  )
  const resteLecture =
    suivis.length > 0 && prochaineLecture !== null
      ? Math.min(
          LECTURE_AUTRES_MS / 1000,
          Math.max(0, Math.floor((prochaineLecture - maintenant) / 1000)),
        )
      : null

  // Page affichée. Le choix du joueur ne vaut que pour l'étape où il l'a
  // fait : au lancement ou à la fin de la partie, on revient à la page par
  // défaut (le menu dans le lobby, la carte ensuite).
  const statut = etat?.status
  const page =
    choixPage && choixPage.statut === statut ? choixPage.page : enLobby ? 'menu' : 'carte'
  const auMenu = page === 'menu'
  // L'onglet des capacités n'existe que pendant la partie
  const ongletAffiche: Onglet = onglet === 'capacites' && !enPartie ? 'partie' : onglet
  const voirCarte = () => setChoixPage({ statut, page: 'carte' })
  const voirMenu = () => setChoixPage({ statut, page: 'menu' })

  // Style d'un panneau d'onglet. « display: none » cache sans détruire : la
  // messagerie continue de relever les messages pendant qu'on est sur la carte.
  const panneau = (nom: Onglet): CSSProperties => ({
    ...styles.panneau,
    display: ongletAffiche === nom ? 'flex' : 'none',
  })

  return (
    <>
      {/* La carte occupe tout l'écran, et reste active sous le menu */}
      <div ref={conteneurRef} style={{ position: 'absolute', inset: 0 }} />

      <div style={styles.calque}>
        {/* ---------- Barre du haut, commune à la carte et au menu ---------- */}
        {enPartie && (
          <div style={styles.barre}>
            <div
              style={{
                ...styles.case,
                color: 'white',
                background: monEquipe === 'hunter' ? '#c62828' : '#2e7d32',
              }}
            >
              <span style={styles.legende}>Mes points</span>
              <strong style={styles.valeur}>{mesPoints}</strong>
            </div>
            <div style={styles.case}>
              <span style={styles.legende}>Fin du tour {etat.current_round}</span>
              <strong style={styles.valeur}>
                {resteTour !== null ? formatDuree(resteTour) : '…'}
              </strong>
            </div>
            <div style={styles.case}>
              <span style={styles.legende}>Fin de partie</span>
              <strong style={styles.valeur}>
                {restePartie !== null ? formatDuree(restePartie) : '…'}
              </strong>
            </div>
          </div>
        )}
        {enLobby && (
          <div style={styles.barre}>
            <div style={styles.case}>
              <span style={styles.legende}>Code de la partie</span>
              <strong style={{ ...styles.valeur, letterSpacing: 2 }}>{partie.code}</strong>
            </div>
            <div style={styles.case}>
              <span style={styles.legende}>Joueurs</span>
              <strong style={styles.valeur}>{joueurs.length}</strong>
            </div>
          </div>
        )}

        {/* Urgent, donc visible sur les deux pages, seulement quand il le faut */}
        <AlerteRevelation
          partie={partie}
          statut={statut}
          monEquipe={monEquipe}
          heureConnue={heureGenerale}
          maintenant={maintenant}
        />
        {/* Fin de partie : vainqueur, classement, messages infiltrés */}
        <FinDePartie
          partie={partie}
          statut={statut}
          gagnant={etat?.winner}
          onQuitter={onQuitter}
        />

        {/* Sur la carte : secondes avant l'actualisation des points bleus */}
        {!auMenu && resteLecture !== null && (
          <div style={styles.compteur}>
            <span style={styles.pointBleu} />
            {enLobby ? 'Joueurs' : 'Coéquipiers'} : <strong>{resteLecture} s</strong>
          </div>
        )}

        {/* ---------- Le menu : tout le reste ---------- */}
        <div style={{ ...styles.menu, display: auMenu ? 'flex' : 'none' }}>
          {/* Chasseur : bouton « J'ai attrapé… », visible dans tous les onglets.
              Survivant : l'alerte de capture s'affiche aussi sur la carte. */}
          <Capture partie={partie} joueurs={joueurs} monEquipe={monEquipe} statut={statut} />

          <div style={styles.onglets}>
            <BoutonOnglet actif={ongletAffiche === 'partie'} onClick={() => setOnglet('partie')}>
              👥 Partie
            </BoutonOnglet>
            {enPartie && (
              <BoutonOnglet
                actif={ongletAffiche === 'capacites'}
                onClick={() => setOnglet('capacites')}
              >
                ⚡ Capacités
              </BoutonOnglet>
            )}
            <BoutonOnglet
              actif={ongletAffiche === 'messages'}
              onClick={() => setOnglet('messages')}
            >
              ✉ Messages
              {nonLus > 0 && <span style={styles.badge}>{nonLus}</span>}
            </BoutonOnglet>
          </div>

          {/* ----- Onglet Partie ----- */}
          <div style={panneau('partie')}>
            {monEquipe && (
              <div
                style={{
                  ...styles.equipe,
                  background: monEquipe === 'hunter' ? '#c62828' : '#2e7d32',
                }}
              >
                Tu es {NOM_EQUIPE[monEquipe].toUpperCase()}
              </div>
            )}

            {/* Zones : disques jaunes sur la carte, chrono de capture du survivant */}
            <Zones partie={partie} carte={carteChargee} statut={statut} monEquipe={monEquipe} />

            {/* Liste des joueurs ; « (toi) » à côté de son propre pseudo.
                Dans le lobby, le créateur a une case « chasseur » par joueur. */}
            <strong>Joueurs</strong>
            <ul style={{ margin: 0, paddingLeft: 22 }}>
              {joueurs.map((j) => (
                <li key={j.id} style={{ padding: '3px 0' }}>
                  {enLobby && jeSuisCreateur && (
                    <label style={{ marginRight: 6 }}>
                      <input
                        type="checkbox"
                        checked={choix.has(j.id)}
                        onChange={() => basculerChoix(j.id)}
                      />
                      chasseur
                    </label>
                  )}
                  {j.name}
                  {j.id === partie.player_id && ' (toi)'}
                  {j.team && ` · ${NOM_EQUIPE[j.team]}`}
                  {/* Points : les miens et ceux de mes coéquipiers seulement */}
                  {!enLobby && j.points !== null && ` · ${j.points} pts`}
                </li>
              ))}
            </ul>

            {/* Réglages du lobby : résumé pour tous, bouton ⚙ pour le créateur */}
            {enLobby && etat && (
              <Reglages
                partie={partie}
                valeurs={etat}
                estCreateur={jeSuisCreateur}
                onEnregistre={() => setRechargementEtat((n) => n + 1)}
              />
            )}

            {/* Mode test : case du créateur dans le lobby, puis panneau admin */}
            {etat && (
              <ModeTest
                partie={partie}
                joueurs={joueurs}
                statut={etat.status}
                modeTest={etat.test_mode}
                estCreateur={jeSuisCreateur}
                onModifie={() => setRechargementEtat((n) => n + 1)}
              />
            )}

            {/* Périmètre : dessiné par le créateur dans le lobby, visible par tous */}
            <Perimetre
              partie={partie}
              carte={carteChargee}
              enLobby={enLobby}
              estCreateur={jeSuisCreateur}
              onDessin={signalerDessin}
              onVoirCarte={voirCarte}
              onVoirMenu={voirMenu}
            />

            {/* Lancement : bouton pour le créateur, message d'attente pour les autres */}
            {enLobby && jeSuisCreateur && (
              <button
                type="button"
                onClick={lancer}
                disabled={!lancementPossible || lancement}
                style={styles.lancer}
              >
                Lancer la partie{' '}
                {choix.size > 0
                  ? `(${choix.size} chasseur${choix.size > 1 ? 's' : ''} choisi${choix.size > 1 ? 's' : ''})`
                  : `(tirage au sort : ${etat?.hunter_count ?? 1} chasseur)`}
              </button>
            )}
            {enLobby && !jeSuisCreateur && (
              <div style={{ fontStyle: 'italic' }}>En attente du lancement par le créateur…</div>
            )}

            {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
            <div style={{ fontSize: 13, opacity: 0.8 }}>
              {position ? (
                <div>
                  📍 {modeDebug ? '🛠 debug' : `± ${Math.round(position.precision)} m`} ·{' '}
                  {position.heure}
                </div>
              ) : (
                !erreur && (
                  <div>
                    {modeDebug ? 'Clique sur la carte pour te placer' : 'En attente du GPS…'}
                  </div>
                )
              )}
              <div>{envoi}</div>
              {!enLobby && <div>Partie {partie.code}</div>}
            </div>

            {/* Interrupteur du mode debug : seulement en développement
                (import.meta.env.DEV vaut true avec « npm run dev », false dans
                la version publiée, pour qu'un joueur ne puisse pas tricher) */}
            {import.meta.env.DEV && (
              <label style={{ fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={modeDebug}
                  onChange={(e) => basculerDebug(e.target.checked)}
                />{' '}
                Mode debug (clic = déplacement)
              </label>
            )}

            <button type="button" onClick={onQuitter} style={{ alignSelf: 'flex-start' }}>
              Quitter la partie
            </button>
          </div>

          {/* ----- Onglet Capacités ----- */}
          <div style={panneau('capacites')}>
            <Capacites
              partie={partie}
              carte={carteChargee}
              maPosition={position && { lat: position.latitude, lng: position.longitude }}
              joueurs={joueurs}
              statut={statut}
              monEquipe={monEquipe}
              mesPoints={mesPoints}
              tour={etat?.current_round}
              affichee={auMenu && ongletAffiche === 'capacites'}
              onUtilisee={() => setRechargementEtat((n) => n + 1)}
              onDessin={signalerDessin}
              onVoirCarte={voirCarte}
            />
          </div>

          {/* ----- Onglet Messages ----- */}
          <div style={{ ...panneau('messages'), padding: 0 }}>
            <Messagerie
              partie={partie}
              joueurs={joueurs}
              monEquipe={monEquipe}
              statut={statut}
              affichee={auMenu && ongletAffiche === 'messages'}
              onNonLus={setNonLus}
            />
          </div>

          <button type="button" onClick={voirCarte} style={styles.retourCarte}>
            🗺 Voir la carte
          </button>
        </div>

        {/* ---------- Boutons de la carte (cachés pendant un dessin) ---------- */}
        {!auMenu && !dessin && (
          <div style={styles.boutonsCarte}>
            <button
              type="button"
              aria-label="Me recentrer"
              title="Me recentrer"
              onClick={recentrer}
              disabled={!position}
              style={styles.rond}
            >
              ⌖
            </button>
            <div style={{ display: 'flex', gap: 10 }}>
              {/* L'icône n'apparaît que s'il y a un message non lu */}
              {nonLus > 0 && (
                <button
                  type="button"
                  aria-label={`Messages non lus : ${nonLus}`}
                  onClick={() => {
                    setOnglet('messages')
                    voirMenu()
                  }}
                  style={{ ...styles.rond, position: 'relative' }}
                >
                  ✉<span style={styles.badgeRond}>{nonLus}</span>
                </button>
              )}
              {/* ⚠ : un problème (GPS, réseau…) est expliqué dans le menu */}
              <button type="button" onClick={voirMenu} style={styles.boutonMenu}>
                ☰ Menu{erreur && ' ⚠'}
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  )
}

// Un onglet du menu (souligné quand il est actif)
function BoutonOnglet({
  actif,
  onClick,
  children,
}: {
  actif: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={actif}
      onClick={onClick}
      style={{
        ...styles.onglet,
        fontWeight: actif ? 'bold' : 'normal',
        borderBottom: `3px solid ${actif ? '#1e66f5' : 'transparent'}`,
      }}
    >
      {children}
    </button>
  )
}

const OMBRE = '0 2px 6px rgba(0, 0, 0, 0.3)'

const styles: Record<string, CSSProperties> = {
  // Calque transparent au-dessus de la carte. « pointerEvents: none » laisse
  // passer les doigts jusqu'à la carte ; chaque bouton les réactive pour lui.
  calque: {
    position: 'absolute',
    inset: 0,
    zIndex: 5,
    display: 'flex',
    flexDirection: 'column',
    pointerEvents: 'none',
    color: '#111',
    colorScheme: 'light',
    fontFamily: 'var(--sans)',
    textAlign: 'left',
  },
  barre: { display: 'flex', gap: 6, padding: 8 },
  case: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '4px 6px',
    borderRadius: 8,
    background: 'rgba(255, 255, 255, 0.95)',
    boxShadow: OMBRE,
    lineHeight: 1.25,
  },
  legende: { fontSize: 11, whiteSpace: 'nowrap' },
  // tabular-nums : tous les chiffres ont la même largeur, le chrono ne bouge pas
  valeur: { fontSize: 20, fontVariantNumeric: 'tabular-nums' },
  compteur: {
    alignSelf: 'flex-start',
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    marginLeft: 8,
    padding: '2px 10px',
    borderRadius: 14,
    background: 'rgba(255, 255, 255, 0.95)',
    boxShadow: OMBRE,
    fontSize: 13,
    fontVariantNumeric: 'tabular-nums',
  },
  pointBleu: { width: 10, height: 10, borderRadius: '50%', background: BLEU_COEQUIPIER },
  menu: {
    flex: 1,
    minHeight: 0, // autorise les panneaux à défiler au lieu de déborder
    flexDirection: 'column',
    background: 'white',
    pointerEvents: 'auto',
  },
  onglets: { display: 'flex', borderBottom: '1px solid #ddd' },
  onglet: {
    flex: 1,
    padding: '12px 4px',
    fontSize: 15,
    color: '#111',
    background: 'none',
    border: 'none',
    whiteSpace: 'nowrap',
  },
  panneau: {
    flex: 1,
    minHeight: 0,
    overflowY: 'auto',
    flexDirection: 'column',
    gap: 10,
    padding: 12,
    fontSize: 16,
  },
  equipe: { padding: '4px 8px', borderRadius: 6, color: 'white', fontWeight: 'bold' },
  lancer: { fontSize: 16, fontWeight: 'bold', padding: 10, borderRadius: 8 },
  retourCarte: {
    margin: 8,
    padding: 12,
    fontSize: 17,
    fontWeight: 'bold',
    color: 'white',
    background: '#1e66f5',
    border: 'none',
    borderRadius: 10,
  },
  // Au-dessus des mentions « OpenStreetMap » (obligatoires) du bas de la carte
  boutonsCarte: {
    marginTop: 'auto',
    padding: '0 10px 64px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  rond: {
    width: 52,
    height: 52,
    padding: 0,
    fontSize: 24,
    color: '#111',
    background: 'white',
    border: 'none',
    borderRadius: '50%',
    boxShadow: OMBRE,
    pointerEvents: 'auto',
  },
  boutonMenu: {
    height: 52,
    padding: '0 20px',
    fontSize: 18,
    fontWeight: 'bold',
    color: 'white',
    background: '#1e66f5',
    border: 'none',
    borderRadius: 26,
    boxShadow: OMBRE,
    pointerEvents: 'auto',
  },
  badge: {
    marginLeft: 6,
    padding: '0 6px',
    fontSize: 12,
    color: 'white',
    background: '#d32f2f',
    borderRadius: 10,
  },
  badgeRond: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 22,
    boxSizing: 'border-box',
    padding: '0 5px',
    fontSize: 13,
    lineHeight: '22px',
    fontWeight: 'bold',
    color: 'white',
    background: '#d32f2f',
    borderRadius: 11,
  },
}
