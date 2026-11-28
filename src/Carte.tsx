import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// « ?url » : Vite ne charge pas le fichier, il nous donne juste son adresse
import urlWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { supabase, type Partie } from './supabase'
import type { Tables } from './database.types'

// MapLibre calcule les tuiles dans un « worker » (un fil d'exécution séparé).
// Vite déplace la bibliothèque dans son cache, donc MapLibre ne retrouve plus
// ce fichier tout seul : on lui donne son adresse explicitement.
maplibregl.setWorkerUrl(urlWorker)

// Style de carte OpenFreeMap : gratuit, sans clé API
const STYLE_CARTE = 'https://tiles.openfreemap.org/styles/liberty'

const ENVOI_POSITION_MS = 15_000 // envoi de ma position au serveur
const LECTURE_AUTRES_MS = 5_000 // lecture des positions des autres joueurs
const LECTURE_JOUEURS_MS = 5_000 // lecture de la liste des joueurs

// Ce qu'on garde de chaque mesure GPS
type Position = {
  latitude: number
  longitude: number
  precision: number // en mètres (rayon d'incertitude)
  heure: string
}

// Un joueur tel qu'on l'affiche : 3 colonnes de la table players
type Joueur = Pick<Tables<'players'>, 'id' | 'name' | 'team'>

type Props = {
  partie: Partie
  onQuitter: () => void
}

// Fabrique le marqueur d'un autre joueur : son pseudo au-dessus d'un point bleu.
// textContent (et pas innerHTML) : un pseudo comme « <script> » reste du texte,
// il ne peut pas injecter de code dans la page.
function creerEtiquette(pseudo: string): HTMLElement {
  const conteneur = document.createElement('div')
  conteneur.style.cssText =
    'display:flex;flex-direction:column;align-items:center;pointer-events:none'

  const texte = document.createElement('div')
  texte.textContent = pseudo
  texte.style.cssText =
    'background:#1e66f5;color:white;font:12px sans-serif;padding:1px 6px;border-radius:4px;margin-bottom:2px;white-space:nowrap'

  const point = document.createElement('div')
  point.style.cssText =
    'width:14px;height:14px;border-radius:50%;background:#1e66f5;border:2px solid white;box-shadow:0 0 3px rgba(0,0,0,.5)'

  conteneur.append(texte, point)
  return conteneur
}

export function Carte({ partie, onQuitter }: Props) {
  const [position, setPosition] = useState<Position | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [envoi, setEnvoi] = useState('Position pas encore envoyée')
  const [joueurs, setJoueurs] = useState<Joueur[]>([])

  // useRef : une « boîte » qui garde une valeur entre deux affichages,
  // SANS redessiner la page quand elle change (contrairement à useState).
  const conteneurRef = useRef<HTMLDivElement>(null) // le <div> où dessiner la carte
  const carteRef = useRef<maplibregl.Map | null>(null)
  const marqueurRef = useRef<maplibregl.Marker | null>(null)
  // Marqueurs des autres joueurs, rangés par identifiant de joueur
  const autresRef = useRef(new Map<string, maplibregl.Marker>())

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

    // 2. Envoyer la dernière position connue au serveur
    let derniere: GeolocationPosition | null = null
    async function envoyer() {
      if (!derniere) return
      const { error } = await supabase.rpc('send_position', {
        p_game_id: partie.game_id,
        p_lat: derniere.coords.latitude,
        p_lng: derniere.coords.longitude,
        p_accuracy_m: derniere.coords.accuracy,
      })
      if (!actif) return
      setEnvoi(error ? `❌ Envoi : ${error.message}` : `Envoyée à ${new Date().toLocaleTimeString()}`)
    }
    // Toutes les 15 s, même si on ne bouge pas (sinon on « disparaît »
    // au bout de 5 min pour les autres)
    const minuterieEnvoi = setInterval(envoyer, ENVOI_POSITION_MS)

    // 3. Suivre la position GPS
    let premiereMesure = true
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        derniere = pos
        const lngLat: [number, number] = [pos.coords.longitude, pos.coords.latitude]
        setPosition({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          precision: pos.coords.accuracy,
          heure: new Date(pos.timestamp).toLocaleTimeString(),
        })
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
      },
      (err) => setErreur(`Erreur ${err.code} : ${err.message}`),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    )

    // 4. Nettoyage : arrêter le GPS, l'envoi, et détruire la carte
    return () => {
      actif = false
      navigator.geolocation.clearWatch(watchId)
      clearInterval(minuterieEnvoi)
      marqueurRef.current = null
      carteRef.current = null
      carte.remove()
    }
  }, [partie.game_id])

  // ---------------------------------------------------------------------
  // Positions des autres joueurs que j'ai le droit de voir (toutes les 5 s)
  // ---------------------------------------------------------------------
  useEffect(() => {
    let actif = true
    const marqueurs = autresRef.current

    async function charger() {
      const { data, error } = await supabase.rpc('visible_positions', {
        p_game_id: partie.game_id,
      })
      const carte = carteRef.current
      if (!actif || !carte) return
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
          const marqueur = new maplibregl.Marker({ element: creerEtiquette(j.name), anchor: 'bottom' })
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
      for (const marqueur of marqueurs.values()) marqueur.remove()
      marqueurs.clear()
    }
  }, [partie.game_id])

  // ---------------------------------------------------------------------
  // Liste des joueurs de la partie (toutes les 5 s)
  // (Plus tard, le temps réel de Supabase remplacera ces rechargements.)
  // ---------------------------------------------------------------------
  useEffect(() => {
    let actif = true
    async function charger() {
      const { data, error } = await supabase
        .from('players')
        .select('id, name, team')
        .eq('game_id', partie.game_id)
        .order('joined_at')
      if (!actif) return
      if (error) setErreur(error.message)
      else setJoueurs(data)
    }
    charger()
    const minuterie = setInterval(charger, LECTURE_JOUEURS_MS)
    return () => {
      actif = false
      clearInterval(minuterie)
    }
  }, [partie.game_id])

  // Bouton « Me recentrer »
  function recentrer() {
    if (position && carteRef.current) {
      carteRef.current.flyTo({ center: [position.longitude, position.latitude], zoom: 17 })
    }
  }

  return (
    <>
      {/* La carte occupe tout l'écran */}
      <div ref={conteneurRef} style={{ position: 'absolute', inset: 0 }} />

      {/* Petit panneau d'informations par-dessus la carte */}
      <div
        style={{
          position: 'absolute',
          top: 10,
          left: 10,
          maxWidth: 'calc(100% - 80px)', // laisse la place aux boutons + / − à droite
          padding: '8px 12px',
          background: 'rgba(255, 255, 255, 0.9)',
          color: '#111',
          borderRadius: 8,
          fontFamily: 'var(--mono)',
          fontSize: 14,
          textAlign: 'left',
          boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)',
        }}
      >
        <div>
          Partie <strong style={{ fontSize: 18, letterSpacing: 2 }}>{partie.code}</strong>
        </div>

        {/* Liste des joueurs ; « (toi) » à côté de son propre pseudo */}
        <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
          {joueurs.map((j) => (
            <li key={j.id}>
              {j.name}
              {j.id === partie.player_id && ' (toi)'}
            </li>
          ))}
        </ul>

        {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
        {position ? (
          <div>± {Math.round(position.precision)} m · {position.heure}</div>
        ) : (
          !erreur && <div>En attente du GPS…</div>
        )}
        <div style={{ fontSize: 12, opacity: 0.7 }}>{envoi}</div>

        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          <button type="button" onClick={recentrer} disabled={!position}>
            Me recentrer
          </button>
          <button type="button" onClick={onQuitter}>
            Quitter
          </button>
        </div>
      </div>
    </>
  )
}
