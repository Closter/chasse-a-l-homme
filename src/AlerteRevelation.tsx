import { useEffect, useState, type CSSProperties } from 'react'
import { supabase, type Partie } from './supabase'
import type { Database } from './database.types'
import { usePageVisible } from './visibilite'

type Equipe = Database['public']['Enums']['team']
type Statut = Database['public']['Enums']['game_status']

const LECTURE_ALERTE_MS = 5_000

type Props = {
  partie: Partie
  statut: Statut | undefined
  monEquipe: Equipe | null
  heureConnue: string | null // heure lue par la carte (toutes les 10 s)
  maintenant: number // horloge de la carte (mise à jour chaque seconde)
}

// Compte à rebours de la révélation générale, visible par les deux équipes
// (il ne dit pas qui l'a activée). Les survivants ont peu de temps pour
// réagir : eux seuls lisent l'heure toutes les 5 s. Les chasseurs se
// contentent de celle que la carte lit toutes les 10 s.
export function AlerteRevelation({ partie, statut, monEquipe, heureConnue, maintenant }: Props) {
  const [heureLue, setHeureLue] = useState<string | null>(null)
  const visible = usePageVisible()
  const lectureRapide = statut === 'running' && monEquipe === 'survivor' && visible

  useEffect(() => {
    if (!lectureRapide) return
    let actif = true
    async function charger() {
      const { data } = await supabase
        .from('games')
        .select('general_reveal_at')
        .eq('id', partie.game_id)
        .single()
      // En cas d'erreur réseau, on garde la dernière heure connue : la
      // lecture suivante réessaie 5 s plus tard
      if (actif && data) setHeureLue(data.general_reveal_at)
    }
    charger()
    const minuterie = setInterval(charger, LECTURE_ALERTE_MS)
    return () => {
      actif = false
      clearInterval(minuterie)
    }
  }, [partie.game_id, lectureRapide])

  if (statut !== 'running' || !monEquipe) return null

  // On garde l'heure la plus tardive des deux lectures (0 si aucune). Une
  // heure dépassée ne s'affiche plus, sauf pendant les 5 s où le serveur
  // peut encore être en train de faire la révélation.
  const heure = Math.max(
    heureConnue ? Date.parse(heureConnue) : 0,
    monEquipe === 'survivor' && heureLue ? Date.parse(heureLue) : 0,
  )
  const reste = Math.ceil((heure - maintenant) / 1000)
  if (heure === 0 || reste < -5) return null

  const survivant = monEquipe === 'survivor'
  return (
    <div style={{ ...styles.alerte, background: survivant ? '#c62828' : '#ef6c00' }}>
      <div style={{ fontSize: 18, fontWeight: 'bold' }}>
        📡 Révélation générale {reste > 0 ? `dans ${reste} s` : 'en cours…'}
      </div>
      {survivant && reste > 0 && <div>Fuis ou active une capacité !</div>}
    </div>
  )
}

const styles: Record<string, CSSProperties> = {
  // Bandeau sous la barre du haut, sur la carte comme dans le menu
  alerte: {
    margin: '0 8px 8px',
    padding: 8,
    borderRadius: 8,
    color: 'white',
    fontFamily: 'var(--sans)',
    textAlign: 'center',
  },
}
