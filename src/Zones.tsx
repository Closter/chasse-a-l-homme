import { useEffect, useState } from 'react'
import type * as maplibregl from 'maplibre-gl'
import type { Feature, FeatureCollection, Polygon } from 'geojson'
import { supabase, type Partie } from './supabase'
import type { Database } from './database.types'
import { usePageVisible } from './visibilite'

type Zone = Database['public']['Functions']['active_zones']['Returns'][number]
type Equipe = Database['public']['Enums']['team']
type Statut = Database['public']['Enums']['game_status']

const LECTURE_ZONES_MS = 10_000
const POINTS_PAR_ZONE = 10
const JAUNE_ZONE = '#f9a825'
const VERT_MA_ZONE = '#2e7d32' // la zone où je suis en train de capturer

type Props = {
  partie: Partie
  carte: maplibregl.Map | null
  statut: Statut | undefined
  monEquipe: Equipe | null
}

// MapLibre ne sait pas dessiner un cercle « en mètres » : on l'approche par
// un polygone de 48 côtés. Un degré de latitude fait environ 111 320 m ;
// un degré de longitude est plus court quand on s'éloigne de l'équateur
// (multiplié par le cosinus de la latitude).
function cercle(lat: number, lng: number, rayonM: number): Polygon {
  const points: [number, number][] = []
  const dLat = rayonM / 111_320
  const dLng = rayonM / (111_320 * Math.cos((lat * Math.PI) / 180))
  for (let i = 0; i <= 48; i++) {
    const angle = (i / 48) * 2 * Math.PI
    points.push([lng + dLng * Math.cos(angle), lat + dLat * Math.sin(angle)])
  }
  return { type: 'Polygon', coordinates: [points] }
}

export function Zones({ partie, carte, statut, monEquipe }: Props) {
  const [zones, setZones] = useState<Zone[]>([])
  const [erreur, setErreur] = useState<string | null>(null)
  const [maintenant, setMaintenant] = useState(() => Date.now())
  const visible = usePageVisible()
  const enCours = statut === 'running'

  // 1. Les couches de la carte : un disque jaune par zone (vert si j'y suis)
  useEffect(() => {
    if (!carte) return
    carte.addSource('zones', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    carte.addLayer({
      id: 'zones-fond',
      type: 'fill',
      source: 'zones',
      paint: {
        // ['get', 'moi'] lit la propriété « moi » de chaque forme
        'fill-color': ['case', ['get', 'moi'], VERT_MA_ZONE, JAUNE_ZONE],
        'fill-opacity': 0.35,
      },
    })
    carte.addLayer({
      id: 'zones-contour',
      type: 'line',
      source: 'zones',
      paint: { 'line-color': ['case', ['get', 'moi'], VERT_MA_ZONE, JAUNE_ZONE], 'line-width': 2 },
    })
    return () => {
      try {
        carte.removeLayer('zones-contour')
        carte.removeLayer('zones-fond')
        carte.removeSource('zones')
      } catch {
        // carte déjà détruite
      }
    }
  }, [carte])

  // 2. Lecture des zones toutes les 10 s, seulement pendant la partie
  //    et quand l'écran est allumé
  useEffect(() => {
    if (!enCours || !visible) return
    let actif = true
    async function charger() {
      const { data, error } = await supabase.rpc('active_zones', { p_game_id: partie.game_id })
      if (!actif) return
      if (error) setErreur(error.message)
      else {
        setErreur(null)
        setZones(data)
      }
    }
    charger()
    const minuterie = setInterval(charger, LECTURE_ZONES_MS)
    return () => {
      actif = false
      clearInterval(minuterie)
    }
  }, [partie.game_id, enCours, visible])

  // 3. Dessiner les zones actives (rien hors partie)
  useEffect(() => {
    const source = carte?.getSource<maplibregl.GeoJSONSource>('zones')
    const formes: Feature[] = enCours
      ? zones
          .filter((z) => z.status === 'active')
          .map((z) => ({
            type: 'Feature',
            properties: { moi: z.my_entered_at !== null },
            geometry: cercle(z.lat, z.lng, z.radius_m),
          }))
      : []
    const collection: FeatureCollection = { type: 'FeatureCollection', features: formes }
    source?.setData(collection)
  }, [carte, zones, enCours])

  // Ma capture en cours (au plus une zone à la fois, en pratique)
  const enCapture = zones.find((z) => z.status === 'active' && z.my_entered_at !== null)
  // Mes zones capturées dont les points arrivent à la fin du tour
  const aVerser = zones.filter((z) => z.status === 'captured').length

  // Horloge d'une seconde, seulement pendant une capture (pour le chrono)
  useEffect(() => {
    if (!enCapture) return
    const minuterie = setInterval(() => setMaintenant(Date.now()), 1000)
    return () => clearInterval(minuterie)
  }, [enCapture])

  if (!enCours || monEquipe !== 'survivor') {
    return erreur ? <div style={{ color: 'crimson', fontSize: 12 }}>{erreur}</div> : null
  }

  let texteCapture: string | null = null
  if (enCapture?.my_entered_at) {
    const ecoule = Math.max(0, Math.floor((maintenant - Date.parse(enCapture.my_entered_at)) / 1000))
    texteCapture =
      ecoule >= enCapture.capture_s
        ? `⏱ ${enCapture.capture_s} / ${enCapture.capture_s} s : capture au prochain envoi de position…`
        : `⏱ Capture de zone : ${ecoule} / ${enCapture.capture_s} s, reste dedans !`
  }

  return (
    <div style={{ fontSize: 12, marginTop: 2 }}>
      {texteCapture && <div style={{ color: VERT_MA_ZONE, fontWeight: 'bold' }}>{texteCapture}</div>}
      {aVerser > 0 && (
        <div>
          ✅ {aVerser > 1 ? `${aVerser} zones capturées` : 'Zone capturée'} : +{aVerser * POINTS_PAR_ZONE} pts à la
          fin du tour
        </div>
      )}
      {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
    </div>
  )
}
