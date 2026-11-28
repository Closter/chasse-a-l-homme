import { useState } from 'react'
import { Accueil } from './Accueil'
import { Carte } from './Carte'
import type { Partie } from './supabase'

// La partie en cours est mémorisée dans le navigateur : si on recharge la
// page (ou si le téléphone coupe l'appli), on revient directement dedans.
const CLE_PARTIE = 'partie'

function lirePartie(): Partie | null {
  try {
    const texte = localStorage.getItem(CLE_PARTIE)
    return texte ? (JSON.parse(texte) as Partie) : null
  } catch {
    return null
  }
}

function App() {
  // useState(lirePartie) : la fonction n'est appelée qu'au premier affichage
  const [partie, setPartie] = useState<Partie | null>(lirePartie)

  function entrer(nouvelle: Partie) {
    setPartie(nouvelle)
    try {
      localStorage.setItem(CLE_PARTIE, JSON.stringify(nouvelle))
    } catch {
      // stockage indisponible : on oubliera la partie au rechargement
    }
  }

  function quitter() {
    setPartie(null)
    try {
      localStorage.removeItem(CLE_PARTIE)
    } catch {
      // rien à faire
    }
  }

  // Pas de partie : écran d'accueil. Sinon : la carte.
  return partie ? <Carte partie={partie} onQuitter={quitter} /> : <Accueil onEntrer={entrer} />
}

export default App
