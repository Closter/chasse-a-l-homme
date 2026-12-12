import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { supabase, type Partie } from './supabase'
import type { Database } from './database.types'

type Equipe = Database['public']['Enums']['team']
type Statut = Database['public']['Enums']['game_status']
type Resultat = Database['public']['Functions']['final_results']['Returns'][number]
type Infiltre = Database['public']['Functions']['infiltrated_messages']['Returns'][number]

const NOM_EQUIPES: Record<Equipe, string> = { hunter: 'chasseurs', survivor: 'survivants' }

type Props = {
  partie: Partie
  statut: Statut | undefined
  gagnant: Equipe | null | undefined
  onQuitter: () => void
}

// Écran de fin : vainqueur, classement, vrais auteurs des messages infiltrés.
// Le serveur ne donne ces informations qu'une fois la partie terminée.
export function FinDePartie({ partie, statut, gagnant, onQuitter }: Props) {
  const [resultats, setResultats] = useState<Resultat[] | null>(null)
  const [infiltres, setInfiltres] = useState<Infiltre[]>([])
  const [erreur, setErreur] = useState<string | null>(null)
  const [ouvert, setOuvert] = useState(true)
  const terminee = statut === 'finished'

  // Une seule lecture : après la fin, plus rien ne change
  useEffect(() => {
    if (!terminee) return
    let actif = true
    async function charger() {
      const [classement, messages] = await Promise.all([
        supabase.rpc('final_results', { p_game_id: partie.game_id }),
        supabase.rpc('infiltrated_messages', { p_game_id: partie.game_id }),
      ])
      if (!actif) return
      if (classement.error) setErreur(classement.error.message)
      else setResultats(classement.data)
      if (messages.error) setErreur(messages.error.message)
      else setInfiltres(messages.data)
    }
    charger()
    return () => {
      actif = false
    }
  }, [partie.game_id, terminee])

  if (!terminee) return null

  const titre = gagnant ? `🏆 Victoire des ${NOM_EQUIPES[gagnant]}` : 'Partie terminée'

  // Fenêtre fermée : un rappel en haut de l'écran, pour la rouvrir
  if (!ouvert) {
    return (
      <div style={styles.rappel}>
        {titre}{' '}
        <button type="button" onClick={() => setOuvert(true)}>
          Résultats
        </button>
      </div>
    )
  }

  const moi = resultats?.find((r) => r.id === partie.player_id)
  const jaiGagne = moi && gagnant && moi.team === gagnant

  // createPortal : par-dessus tout le reste, carte comme menu
  return createPortal(
    <div style={styles.voile}>
      <div style={styles.boite}>
        <strong style={{ fontSize: 20 }}>{titre}</strong>
        {moi && <div>{jaiGagne ? '🎉 Bravo, ton équipe a gagné !' : 'Ton équipe a perdu.'}</div>}

        <strong>Classement</strong>
        {!resultats && !erreur && <div>Chargement…</div>}
        <ol style={{ margin: 0, paddingLeft: 22, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {resultats?.map((r) => (
            <li key={r.id} style={r.id === partie.player_id ? { fontWeight: 'bold' } : undefined}>
              {r.team === 'hunter' ? '🔴' : '🟢'} {r.name}
              {r.id === partie.player_id && ' (toi)'} : {r.points} pts
              <div style={styles.detail}>
                {r.captures > 0 && `🎯 ${r.captures} capture${r.captures > 1 ? 's' : ''} · `}
                {r.zones > 0 && `🟡 ${r.zones} zone${r.zones > 1 ? 's' : ''} · `}
                {r.captured_at ? 'attrapé en cours de partie' : r.team === 'survivor' ? 'jamais attrapé' : 'chasseur dès le départ'}
              </div>
            </li>
          ))}
        </ol>

        <strong>🕵 Messages infiltrés</strong>
        {infiltres.length === 0 && <div style={styles.detail}>Aucun message infiltré.</div>}
        {infiltres.map((m, i) => (
          <div key={i} style={styles.message}>
            <div>« {m.content} »</div>
            <div style={styles.detail}>
              Reçu par {m.recipient_name}, signé {m.display_name}… mais écrit par{' '}
              <strong>{m.sender_name}</strong>
            </div>
          </div>
        ))}

        <div style={styles.detail}>Les positions GPS de la partie ont été effacées.</div>
        {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}

        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" style={styles.bouton} onClick={() => setOuvert(false)}>
            Voir la carte
          </button>
          <button type="button" style={styles.bouton} onClick={onQuitter}>
            Quitter la partie
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

const styles: Record<string, CSSProperties> = {
  rappel: {
    margin: 8,
    padding: 8,
    borderRadius: 8,
    background: 'white',
    boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)',
    textAlign: 'center',
    fontWeight: 'bold',
    pointerEvents: 'auto',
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
    colorScheme: 'light', // boutons clairs même si le téléphone est en mode sombre
    borderRadius: 12,
    padding: 16,
    width: '100%',
    maxWidth: 360,
    maxHeight: '90%', // sur un petit écran, la liste défile
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    fontFamily: 'var(--sans)',
  },
  detail: { fontSize: 12, opacity: 0.75, fontWeight: 'normal' },
  message: { borderLeft: '3px solid #6a1b9a', paddingLeft: 8 },
  bouton: { fontSize: 16, padding: 8, borderRadius: 8 },
}
