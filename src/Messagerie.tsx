import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { supabase, type Partie } from './supabase'
import type { Database, Tables } from './database.types'
import { usePageVisible } from './visibilite'

type Joueur = Pick<Tables<'players'>, 'id' | 'name' | 'team'>
type Message = Database['public']['Functions']['my_messages']['Returns'][number]
type Equipe = Database['public']['Enums']['team']
type Statut = Database['public']['Enums']['game_status']

const LECTURE_MESSAGES_MS = 5_000

type Props = {
  partie: Partie
  joueurs: Joueur[]
  monEquipe: Equipe | null
  statut: Statut | undefined
}

// « Vu jusqu'à quand » pour chaque correspondant, mémorisé dans le
// navigateur pour que le badge ne revienne pas après un rechargement.
type Vus = Record<string, number> // identifiant du correspondant -> heure (ms)

function lireVus(cle: string): Vus {
  try {
    return JSON.parse(localStorage.getItem(cle) ?? '{}') as Vus
  } catch {
    return {}
  }
}

export function Messagerie({ partie, joueurs, monEquipe, statut }: Props) {
  const cleVus = `messages-vus-${partie.game_id}`
  const [ouvert, setOuvert] = useState(false)
  const [avec, setAvec] = useState<string | null>(null) // correspondant affiché
  const [messages, setMessages] = useState<Message[]>([])
  const [texte, setTexte] = useState('')
  const [erreur, setErreur] = useState<string | null>(null)
  const [vus, setVus] = useState<Vus>(() => lireVus(cleVus))
  // Augmenter ce compteur relance la lecture tout de suite (après un envoi)
  const [rechargement, setRechargement] = useState(0)
  const filRef = useRef<HTMLDivElement>(null) // la zone des bulles (pour défiler en bas)
  const visible = usePageVisible()

  // Lecture de mes messages toutes les 5 s (même fenêtre fermée, pour le badge),
  // en pause quand l'écran est éteint ; relue dès qu'il se rallume
  useEffect(() => {
    if (!visible) return
    let actif = true
    async function charger() {
      const { data, error } = await supabase.rpc('my_messages', { p_game_id: partie.game_id })
      if (!actif) return
      if (error) setErreur(error.message)
      else setMessages(data)
    }
    charger()
    const minuterie = setInterval(charger, LECTURE_MESSAGES_MS)
    return () => {
      actif = false
      clearInterval(minuterie)
    }
  }, [partie.game_id, rechargement, visible])

  // Marque la conversation avec ce correspondant comme « vue ».
  // Appelé quand on ouvre ou quitte une conversation. On prend la plus
  // grande des deux heures (téléphone / dernier message du serveur) : si
  // l'horloge du téléphone retarde, le badge ne reste pas bloqué.
  function marquerVu(idCorrespondant: string) {
    const dernierRecu = Math.max(
      0,
      ...messages
        .filter((m) => m.partner_id === idCorrespondant)
        .map((m) => Date.parse(m.created_at)),
    )
    const apres = { ...vus, [idCorrespondant]: Math.max(Date.now(), dernierRecu) }
    setVus(apres)
    try {
      localStorage.setItem(cleVus, JSON.stringify(apres))
    } catch {
      // pas grave : le badge reviendra au rechargement
    }
  }

  function ouvrirConversation(idCorrespondant: string) {
    marquerVu(idCorrespondant)
    setAvec(idCorrespondant)
  }
  function quitterConversation() {
    if (avec) marquerVu(avec)
    setAvec(null)
  }
  function fermer() {
    if (avec) marquerVu(avec)
    setAvec(null)
    setOuvert(false)
  }

  // Défiler tout en bas quand la conversation change
  useEffect(() => {
    const fil = filRef.current
    if (fil) fil.scrollTop = fil.scrollHeight
  }, [avec, messages])

  // Un message reçu est « non lu » s'il est plus récent que la dernière
  // visite de la conversation, et que cette conversation n'est pas ouverte
  function estNonLu(m: Message): boolean {
    if (m.sent) return false
    if (ouvert && avec === m.partner_id) return false
    return Date.parse(m.created_at) > (vus[m.partner_id] ?? 0)
  }
  function nonLus(idCorrespondant: string): number {
    return messages.filter((m) => m.partner_id === idCorrespondant && estNonLu(m)).length
  }
  const totalNonLus = messages.filter(estNonLu).length

  // À qui ai-je le droit d'écrire ? (même règle que le serveur)
  const correspondants = joueurs.filter(
    (j) =>
      j.id !== partie.player_id &&
      (statut === 'lobby' || (statut === 'running' && j.team === monEquipe)),
  )

  async function envoyer() {
    if (!avec || texte.trim() === '') return
    setErreur(null)
    const { error } = await supabase.rpc('send_message', {
      p_game_id: partie.game_id,
      p_recipient_id: avec,
      p_content: texte,
    })
    if (error) {
      setErreur(error.message)
      return
    }
    setTexte('')
    setRechargement((n) => n + 1) // afficher tout de suite mon message
  }

  // ----------------------- Fenêtre fermée : le bouton -----------------------
  if (!ouvert) {
    return (
      <button type="button" onClick={() => setOuvert(true)} style={{ position: 'relative' }}>
        ✉ Messages
        {totalNonLus > 0 && <span style={styles.badge}>{totalNonLus}</span>}
      </button>
    )
  }

  const nomAvec = joueurs.find((j) => j.id === avec)?.name ?? '…'
  const conversation = messages.filter((m) => m.partner_id === avec)

  // ----------------------- Fenêtre ouverte -----------------------
  return (
    <div style={styles.fenetre}>
      <div style={styles.entete}>
        {avec ? (
          <button type="button" onClick={quitterConversation}>
            ← Retour
          </button>
        ) : (
          <span />
        )}
        <strong>{avec ? nomAvec : 'Messages'}</strong>
        <button type="button" onClick={fermer}>
          ✕
        </button>
      </div>

      {!avec ? (
        // Liste des correspondants
        <div style={{ padding: 8, overflowY: 'auto' }}>
          {correspondants.length === 0 && (
            <p style={{ opacity: 0.7 }}>
              {statut === 'finished'
                ? 'La partie est terminée.'
                : 'Personne à qui écrire pour l’instant.'}
            </p>
          )}
          {correspondants.map((j) => (
            <button key={j.id} type="button" style={styles.ligne} onClick={() => ouvrirConversation(j.id)}>
              {j.name}
              {nonLus(j.id) > 0 && <span style={styles.badge}>{nonLus(j.id)}</span>}
            </button>
          ))}
        </div>
      ) : (
        // Conversation : bulles + champ de saisie
        <>
          <div ref={filRef} style={styles.fil}>
            {conversation.length === 0 && <p style={{ opacity: 0.6 }}>Aucun message.</p>}
            {conversation.map((m) => (
              <div key={m.id} style={m.sent ? styles.bulleMoi : styles.bulleLui}>
                {m.content}
                <div style={styles.heure}>{new Date(m.created_at).toLocaleTimeString()}</div>
              </div>
            ))}
          </div>
          {erreur && <div style={{ color: 'crimson', padding: '0 8px' }}>{erreur}</div>}
          {/* <form> : la touche Entrée envoie le message */}
          <form
            style={styles.saisie}
            onSubmit={(e) => {
              e.preventDefault() // empêche le rechargement de la page
              envoyer()
            }}
          >
            <input
              style={{ flex: 1, fontSize: 16, padding: 8 }}
              value={texte}
              maxLength={500}
              placeholder="Ton message…"
              onChange={(e) => setTexte(e.target.value)}
            />
            <button type="submit" disabled={texte.trim() === ''}>
              Envoyer
            </button>
          </form>
        </>
      )}
    </div>
  )
}

const styles: Record<string, CSSProperties> = {
  badge: {
    marginLeft: 6,
    background: '#d32f2f',
    color: 'white',
    borderRadius: 10,
    padding: '0 6px',
    fontSize: 12,
  },
  fenetre: {
    position: 'fixed',
    inset: 0,
    maxWidth: 480,
    margin: '0 auto',
    background: 'white',
    color: '#111',
    display: 'flex',
    flexDirection: 'column',
    zIndex: 10,
    fontFamily: 'var(--sans)',
  },
  entete: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 8,
    borderBottom: '1px solid #ddd',
  },
  ligne: {
    display: 'block',
    width: '100%',
    textAlign: 'left',
    padding: 12,
    marginBottom: 6,
    fontSize: 16,
  },
  fil: {
    flex: 1,
    overflowY: 'auto',
    padding: 8,
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  bulleMoi: {
    alignSelf: 'flex-end',
    background: '#1e66f5',
    color: 'white',
    padding: '6px 10px',
    borderRadius: 12,
    maxWidth: '80%',
    overflowWrap: 'anywhere',
  },
  bulleLui: {
    alignSelf: 'flex-start',
    background: '#eee',
    padding: '6px 10px',
    borderRadius: 12,
    maxWidth: '80%',
    overflowWrap: 'anywhere',
  },
  heure: { fontSize: 10, opacity: 0.7, marginTop: 2 },
  saisie: { display: 'flex', gap: 6, padding: 8, borderTop: '1px solid #ddd' },
}
