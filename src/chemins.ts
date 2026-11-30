// Recherche, dans OpenStreetMap, des endroits où l'on peut marcher à
// l'intérieur du périmètre : trottoirs, chemins, rues piétonnes ou calmes,
// places, parcs. Les grands axes, les voies ferrées et les bâtiments ne
// sont jamais demandés : les zones ne tomberont donc pas dessus.
//
// Overpass est un service gratuit (sans clé) qui interroge OpenStreetMap.
// Il ne reçoit que les coins du périmètre, aucune position de joueur.

import type { Polygon } from 'geojson'

const OVERPASS = 'https://overpass-api.de/api/interpreter'
const ECART_M = 20 // un point candidat tous les 20 m le long des chemins
const MAX_POINTS = 3000 // limite acceptée par le serveur

// La réponse d'Overpass (seulement ce qu'on utilise)
type ReponseOverpass = {
  elements: { type: string; geometry?: { lat: number; lon: number }[] }[]
}

// Distance approximative en mètres entre deux points proches
function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * 111_320
  const dLng = (lng2 - lng1) * 111_320 * Math.cos((lat1 * Math.PI) / 180)
  return Math.hypot(dLat, dLng)
}

// Renvoie une liste de points [longitude, latitude] (au plus 3 000)
export async function chercherChemins(perimetre: Polygon): Promise<[number, number][]> {
  // Overpass veut le polygone sous la forme « lat lon lat lon … »
  const poly = perimetre.coordinates[0].map(([lng, lat]) => `${lat} ${lng}`).join(' ')
  const dans = `(poly:"${poly}")`
  // ["access"!~"private|no"] : on écarte ce qui est privé ou interdit ;
  // ["footway"!="crossing"] : les passages piétons sont SUR la chaussée
  const libre = '["access"!~"^(private|no)$"]["foot"!="no"]'
  const requete = `[out:json][timeout:25];
(
  way["highway"~"^(footway|pedestrian|path|living_street|residential|steps|cycleway|track)$"]["footway"!="crossing"]${libre}${dans};
  way["highway"="service"]["service"!~"^(driveway|parking_aisle)$"]${libre}${dans};
  way["leisure"~"^(park|playground|garden)$"]${libre}${dans};
  way["place"="square"]${dans};
);
out geom;`

  const reponse = await fetch(OVERPASS, {
    method: 'POST',
    body: new URLSearchParams({ data: requete }),
  })
  if (!reponse.ok) throw new Error(`Overpass : erreur ${reponse.status}`)
  const donnees = (await reponse.json()) as ReponseOverpass

  // Découper chaque chemin en points espacés de 20 m.
  // « vus » évite les doublons (deux chemins qui se croisent) : on arrondit
  // chaque point à une grille d'environ 10 m.
  const points: [number, number][] = []
  const vus = new Set<string>()
  function ajouter(lat: number, lng: number) {
    const cle = `${lat.toFixed(4)},${lng.toFixed(4)}`
    if (vus.has(cle)) return
    vus.add(cle)
    points.push([lng, lat])
  }

  for (const element of donnees.elements) {
    const geo = element.geometry
    if (!geo || geo.length === 0) continue
    ajouter(geo[0].lat, geo[0].lon)
    let reste = ECART_M // distance à parcourir avant le prochain point
    for (let i = 1; i < geo.length; i++) {
      const a = geo[i - 1]
      const b = geo[i]
      const longueur = distanceM(a.lat, a.lon, b.lat, b.lon)
      let parcouru = 0
      while (parcouru + reste <= longueur) {
        parcouru += reste
        const t = parcouru / longueur // position sur le segment, entre 0 et 1
        ajouter(a.lat + (b.lat - a.lat) * t, a.lon + (b.lon - a.lon) * t)
        reste = ECART_M
      }
      reste -= longueur - parcouru
    }
  }

  // Trop de points (grand périmètre) : on en garde 3 000 au hasard
  // (mélange de Fisher-Yates, puis on coupe la liste)
  for (let i = points.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[points[i], points[j]] = [points[j], points[i]]
  }
  return points.slice(0, MAX_POINTS)
}
