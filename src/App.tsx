import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// « ?url » : Vite ne charge pas le fichier, il nous donne juste son adresse
import urlWorker from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { connexionAnonyme } from './supabase'

// MapLibre calcule les tuiles dans un « worker » (un fil d'exécution séparé).
// Vite déplace la bibliothèque dans son cache, donc MapLibre ne retrouve plus
// ce fichier tout seul : on lui donne son adresse explicitement.
maplibregl.setWorkerUrl(urlWorker)

// Style de carte OpenFreeMap : gratuit, sans clé API
const STYLE_CARTE = 'https://tiles.openfreemap.org/styles/liberty'

// Ce qu'on garde de chaque mesure GPS
type Position = {
  latitude: number
  longitude: number
  precision: number // en mètres (rayon d'incertitude)
  heure: string
}

function App() {
  const [position, setPosition] = useState<Position | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  // État de la connexion à Supabase : 'en cours', l'identifiant, ou un message d'erreur
  const [connexion, setConnexion] = useState<string>('Connexion à Supabase…')

  // Connexion anonyme au démarrage (une seule fois)
  useEffect(() => {
    connexionAnonyme()
      .then((id) => setConnexion(`Connecté (anonyme) : ${id.slice(0, 8)}…`))
      .catch((e: Error) => setConnexion(`❌ ${e.message}`))
  }, [])

  // useRef : une « boîte » qui garde une valeur entre deux affichages,
  // SANS redessiner la page quand elle change (contrairement à useState).
  const conteneurRef = useRef<HTMLDivElement>(null) // le <div> où dessiner la carte
  const carteRef = useRef<maplibregl.Map | null>(null)
  const marqueurRef = useRef<maplibregl.Marker | null>(null)

  useEffect(() => {
    if (!conteneurRef.current) return

    // 1. Créer la carte (centrée sur la France en attendant le GPS)
    const carte = new maplibregl.Map({
      container: conteneurRef.current,
      style: STYLE_CARTE,
      center: [2.35, 46.6], // [longitude, latitude] : attention à l'ordre !
      zoom: 5,
    })
    carte.addControl(new maplibregl.NavigationControl(), 'top-right') // boutons + / − / boussole
    carteRef.current = carte

    // 2. Suivre la position GPS
    let premiereMesure = true
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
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

        // À la première mesure, zoomer sur le joueur
        if (premiereMesure) {
          carte.flyTo({ center: lngLat, zoom: 17 })
          premiereMesure = false
        }
      },
      (err) => setErreur(`Erreur ${err.code} : ${err.message}`),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    )

    // 3. Nettoyage : arrêter le GPS et détruire la carte
    return () => {
      navigator.geolocation.clearWatch(watchId)
      marqueurRef.current = null
      carte.remove()
    }
  }, [])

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
        <div style={{ fontSize: 12, opacity: 0.7 }}>{connexion}</div>
        {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
        {position ? (
          <>
            <div>± {Math.round(position.precision)} m · {position.heure}</div>
            <button type="button" onClick={recentrer} style={{ marginTop: 6 }}>
              Me recentrer
            </button>
          </>
        ) : (
          !erreur && <div>En attente du GPS…</div>
        )}
      </div>
    </>
  )
}

export default App
