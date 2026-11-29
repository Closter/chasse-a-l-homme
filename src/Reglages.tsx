import { useState, type CSSProperties } from 'react'
import { supabase, type Partie } from './supabase'
import type { Tables } from './database.types'

// Les réglages chiffrés de la partie (colonnes de la table games)
export type ValeursReglages = Pick<
  Tables<'games'>,
  'duration_min' | 'round_duration_s' | 'zone_count' | 'hunter_count'
>

type Props = {
  partie: Partie
  valeurs: ValeursReglages
  estCreateur: boolean
  onEnregistre: () => void // pour que la carte relise l'état tout de suite
}

// Résumé lisible : « 60 min · tours de 90 s · 3 zones · 1 chasseur »
function resumeReglages(v: ValeursReglages): string {
  return `${v.duration_min} min · tours de ${v.round_duration_s} s · ${v.zone_count} zone${
    v.zone_count > 1 ? 's' : ''
  } · ${v.hunter_count} chasseur${v.hunter_count > 1 ? 's' : ''} (tirage)`
}

export function Reglages({ partie, valeurs, estCreateur, onEnregistre }: Props) {
  const [ouvert, setOuvert] = useState(false)
  // Copie modifiable des valeurs, le temps de remplir le formulaire
  const [brouillon, setBrouillon] = useState<ValeursReglages>(valeurs)
  const [erreur, setErreur] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)

  function ouvrir() {
    setBrouillon(valeurs) // repartir des valeurs actuelles du serveur
    setErreur(null)
    setOuvert(true)
  }

  // Met à jour un seul champ du brouillon (« champ » = nom de la colonne)
  function changer(champ: keyof ValeursReglages, texte: string) {
    setBrouillon((avant) => ({ ...avant, [champ]: Number(texte) }))
  }

  async function enregistrer() {
    setEnCours(true)
    setErreur(null)
    const { error } = await supabase.rpc('update_game_settings', {
      p_game_id: partie.game_id,
      p_duration_min: brouillon.duration_min,
      p_round_duration_s: brouillon.round_duration_s,
      p_zone_count: brouillon.zone_count,
      p_hunter_count: brouillon.hunter_count,
    })
    setEnCours(false)
    if (error) {
      setErreur(error.message) // le message en français vient du serveur
      return
    }
    setOuvert(false)
    onEnregistre()
  }

  return (
    <>
      <div style={{ fontSize: 12, opacity: 0.8 }}>{resumeReglages(valeurs)}</div>
      {estCreateur && (
        <button type="button" onClick={ouvrir} style={{ marginTop: 2 }}>
          ⚙ Réglages
        </button>
      )}

      {ouvert && (
        <div style={styles.voile}>
          <form
            style={styles.boite}
            onSubmit={(e) => {
              e.preventDefault()
              enregistrer()
            }}
          >
            <strong>Réglages de la partie</strong>

            <label style={styles.ligne}>
              Durée de la partie (min)
              <input
                type="number"
                min={10}
                max={300}
                value={brouillon.duration_min}
                onChange={(e) => changer('duration_min', e.target.value)}
                style={styles.champ}
              />
            </label>
            <label style={styles.ligne}>
              Durée d'un tour (s)
              <input
                type="number"
                min={30}
                max={600}
                value={brouillon.round_duration_s}
                onChange={(e) => changer('round_duration_s', e.target.value)}
                style={styles.champ}
              />
            </label>
            <label style={styles.ligne}>
              Nombre de zones
              <input
                type="number"
                min={1}
                max={20}
                value={brouillon.zone_count}
                onChange={(e) => changer('zone_count', e.target.value)}
                style={styles.champ}
              />
            </label>
            <label style={styles.ligne}>
              Chasseurs (tirage au sort)
              <input
                type="number"
                min={1}
                max={20}
                value={brouillon.hunter_count}
                onChange={(e) => changer('hunter_count', e.target.value)}
                style={styles.champ}
              />
            </label>
            <div style={{ fontSize: 12, opacity: 0.7 }}>
              Les cases « chasseur » de la liste des joueurs remplacent le tirage au sort.
            </div>

            {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setOuvert(false)}>
                Annuler
              </button>
              <button type="submit" disabled={enCours} style={{ fontWeight: 'bold' }}>
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}

const styles: Record<string, CSSProperties> = {
  voile: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0, 0, 0, 0.5)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
    padding: 16,
  },
  boite: {
    background: 'white',
    color: '#111',
    borderRadius: 12,
    padding: 16,
    width: '100%',
    maxWidth: 360,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    fontFamily: 'var(--sans)',
  },
  ligne: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  champ: { width: 80, fontSize: 16, padding: 6 },
}
