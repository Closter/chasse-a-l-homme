import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { supabase, type Partie } from './supabase'
import type { Database, Tables } from './database.types'
import { usePageVisible } from './visibilite'

type Joueur = Pick<Tables<'players'>, 'id' | 'name' | 'team'>
type Demande = Tables<'capture_claims'>
type Equipe = Database['public']['Enums']['team']
type Statut = Database['public']['Enums']['game_status']

const LECTURE_DEMANDES_MS = 5_000
const DUREE_DEMANDE_S = 60 // une demande expire au bout de 60 s (comme le serveur)
const AFFICHAGE_RESULTAT_S = 20 // durée d'affichage du résultat pour le chasseur

type Props = {
  partie: Partie
  joueurs: Joueur[]
  monEquipe: Equipe | null
  statut: Statut | undefined
}

export function Capture({ partie, joueurs, monEquipe, statut }: Props) {
  const [demandes, setDemandes] = useState<Demande[]>([])
  const [choixOuvert, setChoixOuvert] = useState(false) // liste des survivants
  const [erreur, setErreur] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)
  const [rechargement, setRechargement] = useState(0)
  const [maintenant, setMaintenant] = useState(() => Date.now())
  const visible = usePageVisible()

  // Horloge pour les comptes à rebours (60 s)
  useEffect(() => {
    const minuterie = setInterval(() => setMaintenant(Date.now()), 1000)
    return () => clearInterval(minuterie)
  }, [])

  // Lecture des demandes qui me concernent (la règle RLS filtre côté serveur),
  // en pause quand l'écran est éteint
  useEffect(() => {
    if (!visible) return
    let actif = true
    async function charger() {
      const { data, error } = await supabase
        .from('capture_claims')
        .select('*')
        .eq('game_id', partie.game_id)
        .order('created_at', { ascending: false })
        .limit(20)
      if (!actif) return
      if (error) setErreur(error.message)
      else setDemandes(data)
    }
    charger()
    const minuterie = setInterval(charger, LECTURE_DEMANDES_MS)
    return () => {
      actif = false
      clearInterval(minuterie)
    }
  }, [partie.game_id, rechargement, visible])

  const nom = (idJoueur: string) => joueurs.find((j) => j.id === idJoueur)?.name ?? '?'
  const ageS = (d: Demande) => (maintenant - Date.parse(d.created_at)) / 1000
  const enAttente = (d: Demande) => d.status === 'pending' && ageS(d) < DUREE_DEMANDE_S

  // Survivant : une demande en attente contre moi ?
  const demandeContreMoi = demandes.find((d) => d.survivor_id === partie.player_id && enAttente(d))

  // Chasseur : ma dernière demande (pour afficher son résultat)
  const maDerniere = demandes.find((d) => d.hunter_id === partie.player_id)

  async function declarer(idSurvivant: string) {
    setEnCours(true)
    setErreur(null)
    const { error } = await supabase.rpc('claim_capture', {
      p_game_id: partie.game_id,
      p_survivor_id: idSurvivant,
    })
    setEnCours(false)
    if (error) {
      setErreur(error.message)
      return
    }
    setChoixOuvert(false)
    setRechargement((n) => n + 1)
  }

  async function repondre(accepter: boolean) {
    if (!demandeContreMoi) return
    setEnCours(true)
    setErreur(null)
    const { error } = await supabase.rpc('answer_capture', {
      p_claim_id: demandeContreMoi.id,
      p_accept: accepter,
    })
    setEnCours(false)
    if (error) setErreur(error.message)
    setRechargement((n) => n + 1)
  }

  // Texte du résultat de ma dernière demande (chasseur)
  function resultat(d: Demande): string | null {
    const cible = nom(d.survivor_id)
    if (enAttente(d)) {
      return `⏳ En attente de la confirmation de ${cible}… (${Math.ceil(DUREE_DEMANDE_S - ageS(d))} s)`
    }
    // Les résultats ne restent affichés que 20 s
    const fin = d.answered_at ? Date.parse(d.answered_at) : Date.parse(d.created_at) + DUREE_DEMANDE_S * 1000
    if ((maintenant - fin) / 1000 > AFFICHAGE_RESULTAT_S) return null
    if (d.status === 'confirmed') return `✅ ${cible} capturé ! +20 points`
    if (d.status === 'refused') return `❌ ${cible} conteste la capture`
    return `⌛ ${cible} n'a pas répondu à temps`
  }

  const survivants = joueurs.filter((j) => j.team === 'survivor')
  const texteResultat = maDerniere ? resultat(maDerniere) : null

  return (
    <>
      {/* ---------- Chasseur : bouton + résultat ---------- */}
      {statut === 'running' && monEquipe === 'hunter' && (
        <div style={{ padding: '8px 8px 0' }}>
          <button type="button" onClick={() => setChoixOuvert(true)} style={styles.attrape}>
            🎯 J'ai attrapé…
          </button>
          {texteResultat && <div style={{ fontSize: 14, marginTop: 4 }}>{texteResultat}</div>}
        </div>
      )}
      {erreur && !choixOuvert && !demandeContreMoi && (
        <div style={{ color: 'crimson', fontSize: 14, padding: '4px 8px' }}>{erreur}</div>
      )}

      {/* ---------- Chasseur : choix du survivant attrapé ---------- */}
      {choixOuvert && (
        <div style={styles.voile}>
          <div style={styles.boite}>
            <strong>Qui as-tu attrapé ?</strong>
            {survivants.length === 0 && <p>Plus aucun survivant.</p>}
            {survivants.map((j) => (
              <button
                key={j.id}
                type="button"
                style={styles.grandBouton}
                disabled={enCours}
                onClick={() => declarer(j.id)}
              >
                {j.name}
              </button>
            ))}
            {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
            <button type="button" onClick={() => setChoixOuvert(false)}>
              Annuler
            </button>
          </div>
        </div>
      )}

      {/* ---------- Survivant : alerte « X dit t'avoir attrapé » ----------
          createPortal l'affiche directement dans la page, hors du menu : elle
          apparaît donc aussi quand le joueur regarde la carte (menu caché). */}
      {demandeContreMoi && createPortal(
        <div style={styles.voile}>
          <div style={styles.boite}>
            <div style={{ fontSize: 20, fontWeight: 'bold' }}>
              🎯 {nom(demandeContreMoi.hunter_id)} dit t'avoir attrapé !
            </div>
            <div style={{ opacity: 0.7 }}>
              Réponds dans {Math.ceil(DUREE_DEMANDE_S - ageS(demandeContreMoi))} s
            </div>
            <button
              type="button"
              style={{ ...styles.grandBouton, background: '#c62828', color: 'white' }}
              disabled={enCours}
              onClick={() => repondre(true)}
            >
              Confirmer (je deviens chasseur)
            </button>
            <button
              type="button"
              style={styles.grandBouton}
              disabled={enCours}
              onClick={() => repondre(false)}
            >
              Contester
            </button>
            {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

const styles: Record<string, CSSProperties> = {
  // Voile sombre sur tout l'écran, avec une boîte au milieu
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
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    fontFamily: 'var(--sans)',
    textAlign: 'center',
  },
  attrape: { width: '100%', fontSize: 18, fontWeight: 'bold', padding: 10, borderRadius: 8 },
  grandBouton: { fontSize: 18, padding: 12, borderRadius: 8 },
}
