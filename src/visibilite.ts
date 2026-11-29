import { useSyncExternalStore } from 'react'

// Le navigateur sait si la page est affichée à l'écran : document.visibilityState
// vaut 'hidden' quand l'écran est éteint, ou quand on est passé à une autre
// application ou à un autre onglet. Il prévient alors avec l'événement
// « visibilitychange ».
function abonner(prevenir: () => void) {
  document.addEventListener('visibilitychange', prevenir)
  return () => document.removeEventListener('visibilitychange', prevenir)
}

function lire() {
  return document.visibilityState === 'visible'
}

// Hook React : renvoie true si la page est visible, et redessine le composant
// quand ça change. On s'en sert pour mettre les lectures du serveur en pause
// quand personne ne regarde l'écran (économie de batterie et de 4G).
// useSyncExternalStore : la façon prévue par React de suivre une valeur qui
// vient de l'extérieur (ici, le navigateur).
export function usePageVisible(): boolean {
  return useSyncExternalStore(abonner, lire)
}
