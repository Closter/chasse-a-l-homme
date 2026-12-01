// Petits calculs géographiques partagés par plusieurs écrans.
// Ils servent à l'affichage : le serveur refait ses propres calculs avec PostGIS.

import type { Polygon } from 'geojson'

// Convertit une distance en mètres en degrés. Un degré de latitude fait
// environ 111 320 m ; un degré de longitude est plus court quand on
// s'éloigne de l'équateur (multiplié par le cosinus de la latitude).
export function enDegres(lat: number, metres: number): { dLat: number; dLng: number } {
  return {
    dLat: metres / 111_320,
    dLng: metres / (111_320 * Math.cos((lat * Math.PI) / 180)),
  }
}

// Distance approximative en mètres entre deux points proches
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const unMetre = enDegres(lat1, 1)
  return Math.hypot((lat2 - lat1) / unMetre.dLat, (lng2 - lng1) / unMetre.dLng)
}

// MapLibre ne sait pas dessiner un cercle « en mètres » : on l'approche par
// un polygone de 48 côtés.
export function cercle(lat: number, lng: number, rayonM: number): Polygon {
  const points: [number, number][] = []
  const { dLat, dLng } = enDegres(lat, rayonM)
  for (let i = 0; i <= 48; i++) {
    const angle = (i / 48) * 2 * Math.PI
    points.push([lng + dLng * Math.cos(angle), lat + dLat * Math.sin(angle)])
  }
  return { type: 'Polygon', coordinates: [points] }
}
