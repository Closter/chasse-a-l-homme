import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type * as maplibregl from 'maplibre-gl'
import type { Feature, FeatureCollection, Polygon } from 'geojson'
import { supabase, type Partie } from './supabase'
import type { Json } from './database.types'
import { usePageVisible } from './visibilite'
import { chercherChemins } from './chemins'

const LECTURE_PERIMETRE_MS = 5_000
const ROUGE_PERIMETRE = '#d32f2f'
const BLEU_BROUILLON = '#1e66f5'

// Un sommet : [longitude, latitude] (l'ordre GeoJSON, comme MapLibre)
type Point = [number, number]

type Props = {
  partie: Partie
  carte: maplibregl.Map | null // null tant que la carte n'est pas chargée
  enLobby: boolean
  estCreateur: boolean
  // Prévient la carte qu'on dessine (pour que le mode debug ignore les clics)
  onDessin: (actif: boolean) => void
  onVoirCarte: () => void // au début du dessin
  onVoirMenu: () => void // une fois le dessin fini
}

// Transforme les sommets du brouillon en formes à dessiner :
// les points eux-mêmes, plus le polygone (3 points ou plus) ou une ligne (2 points)
function formesBrouillon(points: Point[]): FeatureCollection {
  const formes: Feature[] = points.map((p) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'Point', coordinates: p },
  }))
  if (points.length >= 3) {
    formes.push({
      type: 'Feature',
      properties: {},
      // Un polygone GeoJSON doit se refermer : on répète le 1er point à la fin
      geometry: { type: 'Polygon', coordinates: [[...points, points[0]]] },
    })
  } else if (points.length === 2) {
    formes.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } })
  }
  return { type: 'FeatureCollection', features: formes }
}

const VIDE: FeatureCollection = { type: 'FeatureCollection', features: [] }

export function Perimetre({
  partie,
  carte,
  enLobby,
  estCreateur,
  onDessin,
  onVoirCarte,
  onVoirMenu,
}: Props) {
  const [perimetre, setPerimetre] = useState<Polygon | null>(null) // celui du serveur
  const [dessin, setDessin] = useState(false) // mode dessin actif ?
  const [points, setPoints] = useState<Point[]>([])
  const [erreur, setErreur] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)
  // Résultat de la recherche des chemins (affiché au créateur)
  const [infoChemins, setInfoChemins] = useState<string | null>(null)
  const [rechargement, setRechargement] = useState(0)
  const visible = usePageVisible()

  // 1. Créer une fois les « sources » (les données) et les « couches »
  //    (leur apparence) sur la carte. Elles restent vides au départ.
  useEffect(() => {
    if (!carte) return
    carte.addSource('perimetre', { type: 'geojson', data: VIDE })
    carte.addLayer({
      id: 'perimetre-fond',
      type: 'fill',
      source: 'perimetre',
      paint: { 'fill-color': ROUGE_PERIMETRE, 'fill-opacity': 0.06 },
    })
    carte.addLayer({
      id: 'perimetre-contour',
      type: 'line',
      source: 'perimetre',
      paint: { 'line-color': ROUGE_PERIMETRE, 'line-width': 3 },
    })

    carte.addSource('brouillon', { type: 'geojson', data: VIDE })
    carte.addLayer({
      id: 'brouillon-fond',
      type: 'fill',
      source: 'brouillon',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': BLEU_BROUILLON, 'fill-opacity': 0.15 },
    })
    carte.addLayer({
      id: 'brouillon-contour',
      type: 'line',
      source: 'brouillon',
      filter: ['!=', ['geometry-type'], 'Point'],
      paint: { 'line-color': BLEU_BROUILLON, 'line-width': 2, 'line-dasharray': [2, 1] },
    })
    carte.addLayer({
      id: 'brouillon-sommets',
      type: 'circle',
      source: 'brouillon',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': 6,
        'circle-color': BLEU_BROUILLON,
        'circle-stroke-color': 'white',
        'circle-stroke-width': 2,
      },
    })

    return () => {
      // try/catch : la carte a pu être détruite avant nous (quand on quitte
      // l'écran), et dans ce cas il n'y a plus rien à retirer
      try {
        for (const id of ['brouillon-sommets', 'brouillon-contour', 'brouillon-fond', 'perimetre-contour', 'perimetre-fond']) {
          carte.removeLayer(id)
        }
        carte.removeSource('brouillon')
        carte.removeSource('perimetre')
      } catch {
        // rien à faire
      }
    }
  }, [carte])

  // 2. Lire le périmètre enregistré, pour tous les joueurs :
  //    - dans le lobby, toutes les 5 s (le créateur peut encore le changer) ;
  //    - en partie, une seule fois (il ne peut plus changer).
  //    En pause quand l'écran est éteint.
  useEffect(() => {
    if (!visible) return
    let actif = true
    async function charger() {
      const { data, error } = await supabase.rpc('get_perimeter', { p_game_id: partie.game_id })
      if (!actif) return
      if (error) setErreur(error.message)
      // Le serveur renvoie du GeoJSON (ou null s'il n'y a pas encore de périmètre)
      else setPerimetre(data as unknown as Polygon | null)
    }
    charger()
    const minuterie = enLobby ? setInterval(charger, LECTURE_PERIMETRE_MS) : undefined
    return () => {
      actif = false
      clearInterval(minuterie)
    }
  }, [partie.game_id, rechargement, visible, enLobby])

  // 3. Afficher le périmètre et le brouillon dès qu'ils changent
  useEffect(() => {
    const source = carte?.getSource<maplibregl.GeoJSONSource>('perimetre')
    source?.setData(perimetre ? { type: 'Feature', properties: {}, geometry: perimetre } : VIDE)
  }, [carte, perimetre])

  useEffect(() => {
    const source = carte?.getSource<maplibregl.GeoJSONSource>('brouillon')
    source?.setData(formesBrouillon(points))
  }, [carte, points])

  // 4. En mode dessin : chaque clic sur la carte ajoute un sommet
  useEffect(() => {
    if (!carte || !dessin) return
    function ajouter(e: maplibregl.MapMouseEvent) {
      setPoints((avant) => [...avant, [e.lngLat.lng, e.lngLat.lat]])
    }
    carte.on('click', ajouter)
    carte.getCanvas().style.cursor = 'crosshair'
    return () => {
      carte.off('click', ajouter)
      carte.getCanvas().style.cursor = ''
    }
  }, [carte, dessin])

  function commencer() {
    setPoints([])
    setErreur(null)
    setDessin(true)
    onDessin(true)
    onVoirCarte()
  }

  function arreter() {
    setPoints([])
    setDessin(false)
    onDessin(false)
    onVoirMenu()
  }

  async function valider() {
    setEnCours(true)
    setErreur(null)
    const polygone: Polygon = { type: 'Polygon', coordinates: [[...points, points[0]]] }
    const { error } = await supabase.rpc('set_perimeter', {
      p_game_id: partie.game_id,
      p_geojson: polygone as unknown as Json,
    })
    setEnCours(false)
    if (error) {
      setErreur(error.message) // ex. « le périmètre se croise lui-même »
      return
    }
    setPerimetre(polygone) // affichage immédiat, sans attendre la lecture suivante
    setRechargement((n) => n + 1)
    arreter()
    preparerChemins(polygone)
  }

  // Cherche les chemins praticables dans OpenStreetMap et les envoie au
  // serveur, qui y placera les zones. En cas d'échec, on envoie une liste
  // vide : le serveur placera alors les zones au hasard dans le périmètre.
  async function preparerChemins(polygone: Polygon) {
    setInfoChemins('🔎 Recherche des chemins praticables…')
    let liste: [number, number][] = []
    let echec = false
    try {
      liste = await chercherChemins(polygone)
    } catch {
      echec = true
    }
    const { data, error } = await supabase.rpc('set_zone_candidates', {
      p_game_id: partie.game_id,
      p_points: liste as unknown as Json,
    })
    if (error) {
      setInfoChemins(`⚠ ${error.message} : zones placées au hasard`)
    } else if (echec || !data) {
      setInfoChemins('⚠ Chemins introuvables : zones placées au hasard dans le périmètre')
    } else {
      setInfoChemins(`✅ ${data} points de passage : les zones seront placées sur les chemins`)
    }
  }

  // Pendant la partie : rien à afficher dans le panneau (le contour reste sur la carte)
  if (!enLobby) return null

  return (
    <div style={{ margin: '4px 0' }}>
      <div style={{ fontSize: 12 }}>
        Périmètre : {perimetre ? '✅ défini' : '❌ pas encore dessiné'}
      </div>
      {estCreateur && infoChemins && <div style={{ fontSize: 12 }}>{infoChemins}</div>}

      {estCreateur && !dessin && (
        <button type="button" onClick={commencer} style={{ marginTop: 2 }}>
          ✏ {perimetre ? 'Redessiner' : 'Dessiner'} le périmètre
        </button>
      )}

      {/* Barre de dessin, en bas de la carte. createPortal l'affiche hors du
          menu, qui est caché à ce moment-là. */}
      {dessin &&
        createPortal(
          <div style={styles.barre}>
            <div>
              Touche la carte pour placer les coins du périmètre ({points.length} point
              {points.length > 1 ? 's' : ''}, 3 minimum).
            </div>
            {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                style={styles.bouton}
                onClick={() => setPoints((p) => p.slice(0, -1))}
                disabled={points.length === 0}
              >
                ↶ Annuler le point
              </button>
              <button
                type="button"
                style={styles.bouton}
                onClick={() => setPoints([])}
                disabled={points.length === 0}
              >
                Effacer
              </button>
              <button type="button" style={styles.bouton} onClick={arreter}>
                Fermer
              </button>
              <button
                type="button"
                onClick={valider}
                disabled={points.length < 3 || enCours}
                style={{ ...styles.bouton, fontWeight: 'bold' }}
              >
                ✓ Valider
              </button>
            </div>
          </div>,
          document.body,
        )}

      {erreur && <div style={{ color: 'crimson', fontSize: 12 }}>{erreur}</div>}
    </div>
  )
}

const styles: Record<string, CSSProperties> = {
  barre: {
    position: 'fixed',
    left: 10,
    right: 10,
    bottom: 30,
    maxWidth: 420,
    margin: '0 auto',
    zIndex: 10,
    padding: 12,
    border: `2px dashed ${BLEU_BROUILLON}`,
    borderRadius: 12,
    background: 'white',
    color: '#111',
    colorScheme: 'light',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    fontFamily: 'var(--sans)',
    fontSize: 14,
  },
  bouton: { flex: '1 1 40%', fontSize: 15, padding: 8, borderRadius: 8 },
}
