import { useState, type CSSProperties } from 'react'
import { supabase, type Partie } from './supabase'
import type { Database } from './database.types'

type Joueur = Database['public']['Functions']['game_players']['Returns'][number]
type Statut = Database['public']['Enums']['game_status']

const POINTS_MAX = 1000 // même limite que le serveur

type Props = {
  partie: Partie
  joueurs: Joueur[]
  statut: Statut
  modeTest: boolean
  estCreateur: boolean
  onModifie: () => void // pour que la carte relise la partie tout de suite
}

// Mode test : une case dans le lobby, puis un panneau pour changer les points.
// Cacher le panneau n'est qu'un confort : c'est le serveur qui refuse tout
// changement si la partie n'est pas une partie de test ou si l'appel ne vient
// pas du créateur.
export function ModeTest({ partie, joueurs, statut, modeTest, estCreateur, onModifie }: Props) {
  const [ouvert, setOuvert] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)
  // Nombres en cours de saisie, rangés par identifiant de joueur
  const [saisies, setSaisies] = useState<Record<string, string>>({})

  async function basculer(actif: boolean) {
    setEnCours(true)
    setErreur(null)
    const { error } = await supabase.rpc('set_test_mode', {
      p_game_id: partie.game_id,
      p_active: actif,
    })
    setEnCours(false)
    if (error) setErreur(error.message)
    onModifie()
  }

  // Remplace les points d'un joueur par un nombre précis
  async function fixer(idJoueur: string, points: number) {
    setEnCours(true)
    setErreur(null)
    const { error } = await supabase.rpc('admin_set_points', {
      p_game_id: partie.game_id,
      p_player_id: idJoueur,
      p_points: points,
    })
    setEnCours(false)
    if (error) setErreur(error.message)
    else setSaisies((avant) => ({ ...avant, [idJoueur]: '' }))
    onModifie()
  }

  // +10 / +50 : on relit d'abord le vrai solde, car celui affiché peut
  // dater de 10 s (une zone ou une capacité a pu le changer entre-temps)
  async function ajouter(idJoueur: string, ajout: number) {
    setEnCours(true)
    setErreur(null)
    // (game_players : le créateur d'une partie de test voit tous les points)
    const { data, error } = await supabase.rpc('game_players', { p_game_id: partie.game_id })
    const actuels = data?.find((j) => j.id === idJoueur)?.points
    if (error || actuels == null) {
      setEnCours(false)
      setErreur(error?.message ?? 'Points introuvables')
      return
    }
    await fixer(idJoueur, Math.min(POINTS_MAX, actuels + ajout))
  }

  const enLobby = statut === 'lobby'
  const admin = modeTest && estCreateur && statut === 'running'

  return (
    <>
      {/* Lobby : la case du créateur */}
      {enLobby && estCreateur && (
        <label style={{ display: 'block', margin: '4px 0', fontSize: 12 }}>
          <input
            type="checkbox"
            checked={modeTest}
            disabled={enCours}
            onChange={(e) => basculer(e.target.checked)}
          />{' '}
          🧪 Mode test (points modifiables pendant la partie)
        </label>
      )}

      {/* Tous les joueurs sont prévenus */}
      {modeTest && <div style={styles.etiquette}>🧪 Partie de test</div>}

      {admin && (
        <button type="button" onClick={() => setOuvert(true)}>
          🧪 Admin
        </button>
      )}
      {erreur && !(admin && ouvert) && (
        <div style={{ color: 'crimson', fontSize: 12 }}>{erreur}</div>
      )}

      {admin && ouvert && (
        <div style={styles.voile}>
          <div style={styles.boite}>
            <strong>🧪 Admin : points des joueurs</strong>

            {joueurs.map((j) => {
              const saisie = saisies[j.id] ?? ''
              const nombre = Number(saisie)
              const valide =
                saisie !== '' && Number.isInteger(nombre) && nombre >= 0 && nombre <= POINTS_MAX
              return (
                <div key={j.id} style={styles.joueur}>
                  <div>
                    {j.team === 'hunter' ? '🔴' : '🟢'} <strong>{j.name}</strong> : {j.points ?? '?'} pts
                  </div>
                  <div style={styles.boutons}>
                    <button type="button" disabled={enCours} onClick={() => ajouter(j.id, 10)}>
                      +10
                    </button>
                    <button type="button" disabled={enCours} onClick={() => ajouter(j.id, 50)}>
                      +50
                    </button>
                    <button type="button" disabled={enCours} onClick={() => fixer(j.id, 0)}>
                      Remettre à 0
                    </button>
                  </div>
                  {/* Un formulaire : la touche Entrée valide aussi le nombre */}
                  <form
                    style={styles.boutons}
                    onSubmit={(e) => {
                      e.preventDefault()
                      if (valide && !enCours) fixer(j.id, nombre)
                    }}
                  >
                    <input
                      type="number"
                      min={0}
                      max={POINTS_MAX}
                      step={1}
                      placeholder="Nombre"
                      aria-label={`Points de ${j.name}`}
                      value={saisie}
                      onChange={(e) => {
                        const texte = e.target.value
                        setSaisies((avant) => ({ ...avant, [j.id]: texte }))
                      }}
                      style={styles.champ}
                    />
                    <button type="submit" disabled={!valide || enCours}>
                      Appliquer
                    </button>
                  </form>
                </div>
              )
            })}

            <div style={{ fontSize: 12, opacity: 0.7 }}>De 0 à {POINTS_MAX} points.</div>
            {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
            <button type="button" onClick={() => setOuvert(false)}>
              Fermer
            </button>
          </div>
        </div>
      )}
    </>
  )
}

const styles: Record<string, CSSProperties> = {
  etiquette: {
    margin: '4px 0',
    padding: '2px 6px',
    borderRadius: 4,
    background: '#fff3cd',
    color: '#664d03',
    fontSize: 12,
    fontWeight: 'bold',
  },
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
    maxHeight: '90%',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    fontFamily: 'var(--sans)',
  },
  joueur: {
    border: '1px solid #ccc',
    borderRadius: 8,
    padding: 10,
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  boutons: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  champ: { width: 90, fontSize: 16, padding: 4 },
}
