import { useEffect, useState, type CSSProperties } from 'react'
import type * as maplibregl from 'maplibre-gl'
import type { Feature, FeatureCollection } from 'geojson'
import { cercle, distanceM } from './geo'

const VIOLET = '#6a1b9a'

export type PointCarte = { lat: number; lng: number }

type Props = {
  carte: maplibregl.Map
  centre: PointCarte // ma position : le centre du cercle autorisé
  rayonM: number
  cout: number
  avertissement: string | null
  erreur: string | null
  enCours: boolean
  onDessin: (actif: boolean) => void // pour que le mode debug ignore les clics
  onValider: (point: PointCarte) => void
  onAnnuler: () => void
}

// Choix d'un point sur la carte, dans un cercle autour de ma position.
// Ce composant n'existe à l'écran que pendant le choix : quand il disparaît,
// ses nettoyages (« return » des effets) retirent le cercle et le point.
export function ChoixPoint({
  carte,
  centre,
  rayonM,
  cout,
  avertissement,
  erreur,
  enCours,
  onDessin,
  onValider,
  onAnnuler,
}: Props) {
  const [point, setPoint] = useState<PointCarte | null>(null)
  const { lat, lng } = centre

  // 1. Les couches : le cercle autorisé et le point choisi
  useEffect(() => {
    carte.addSource('choix-point', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    })
    carte.addLayer({
      id: 'choix-point-fond',
      type: 'fill',
      source: 'choix-point',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': VIOLET, 'fill-opacity': 0.12 },
    })
    carte.addLayer({
      id: 'choix-point-contour',
      type: 'line',
      source: 'choix-point',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'line-color': VIOLET, 'line-width': 2, 'line-dasharray': [2, 1] },
    })
    carte.addLayer({
      id: 'choix-point-repere',
      type: 'circle',
      source: 'choix-point',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': 9,
        'circle-color': VIOLET,
        'circle-stroke-color': 'white',
        'circle-stroke-width': 3,
      },
    })
    return () => {
      try {
        for (const id of ['choix-point-repere', 'choix-point-contour', 'choix-point-fond']) {
          carte.removeLayer(id)
        }
        carte.removeSource('choix-point')
      } catch {
        // carte déjà détruite
      }
    }
  }, [carte])

  // 2. Redessiner quand je bouge (le cercle me suit) ou change de point
  useEffect(() => {
    const formes: Feature[] = [
      { type: 'Feature', properties: {}, geometry: cercle(lat, lng, rayonM) },
    ]
    if (point) {
      formes.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Point', coordinates: [point.lng, point.lat] },
      })
    }
    const collection: FeatureCollection = { type: 'FeatureCollection', features: formes }
    carte.getSource<maplibregl.GeoJSONSource>('choix-point')?.setData(collection)
  }, [carte, lat, lng, rayonM, point])

  // 3. Chaque clic place (ou déplace) le point
  useEffect(() => {
    function placer(e: maplibregl.MapMouseEvent) {
      setPoint({ lat: e.lngLat.lat, lng: e.lngLat.lng })
    }
    const canvas = carte.getCanvas()
    const curseurAvant = canvas.style.cursor
    onDessin(true)
    carte.on('click', placer)
    canvas.style.cursor = 'crosshair'
    return () => {
      onDessin(false)
      carte.off('click', placer)
      canvas.style.cursor = curseurAvant
    }
  }, [carte, onDessin])

  const distance = point ? distanceM(lat, lng, point.lat, point.lng) : null
  const tropLoin = distance !== null && distance > rayonM

  return (
    <div style={styles.barre}>
      <strong>🎭 Touche un point dans le cercle violet</strong>
      {distance === null ? (
        <div>Il sera révélé à la place de ta position.</div>
      ) : (
        <div style={{ color: tropLoin ? 'crimson' : undefined }}>
          À {Math.round(distance)} m de toi
          {tropLoin ? ` : trop loin (maximum ${rayonM} m)` : ' · touche ailleurs pour le déplacer'}
        </div>
      )}
      {avertissement && <div style={{ color: '#b25000' }}>{avertissement}</div>}
      {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={styles.bouton} disabled={enCours} onClick={onAnnuler}>
          Annuler
        </button>
        <button
          type="button"
          style={{ ...styles.bouton, fontWeight: 'bold' }}
          disabled={!point || tropLoin || enCours}
          onClick={() => point && onValider(point)}
        >
          Valider ({cout} pts)
        </button>
      </div>
    </div>
  )
}

const styles: Record<string, CSSProperties> = {
  // Barre en bas de l'écran : la carte reste visible et utilisable au-dessus
  barre: {
    position: 'fixed',
    left: 10,
    right: 10,
    bottom: 30,
    maxWidth: 420,
    margin: '0 auto',
    zIndex: 10,
    padding: 12,
    borderRadius: 12,
    background: 'white',
    color: '#111',
    colorScheme: 'light', // boutons clairs même si le téléphone est en mode sombre
    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.4)',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    fontFamily: 'var(--sans)',
    fontSize: 14,
  },
  bouton: { flex: 1, fontSize: 16, padding: 10, borderRadius: 8 },
}
