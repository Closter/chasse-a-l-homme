import { useEffect, useState, type CSSProperties } from 'react'
import { supabase, type Partie } from './supabase'
import type { Database } from './database.types'
import { usePageVisible } from './visibilite'

type NomCapacite = Database['public']['Enums']['ability']
type Capacite = Database['public']['Functions']['my_abilities']['Returns'][number]
type Equipe = Database['public']['Enums']['team']
type Statut = Database['public']['Enums']['game_status']

// Textes affichés. Les coûts et les recharges, eux, viennent du serveur.
// (Partial : les capacités pas encore codées n'ont pas de texte.)
const TEXTES: Partial<Record<NomCapacite, { titre: string; effet: string }>> = {
  invisibility: {
    titre: '👻 Invisibilité',
    effet: "Ta position n'est pas révélée à la fin de ce tour.",
  },
  blur: {
    titre: '🌫 Position floue',
    effet: 'Aux 3 prochaines révélations, ta position est décalée au hasard, de 80 m au maximum.',
  },
}

type Props = {
  partie: Partie
  statut: Statut | undefined
  monEquipe: Equipe | null
  mesPoints: number
  tour: number | undefined
  onUtilisee: () => void // pour que la carte relise mes points tout de suite
}

export function Capacites({ partie, statut, monEquipe, mesPoints, tour, onUtilisee }: Props) {
  const [capacites, setCapacites] = useState<Capacite[]>([])
  const [ouvert, setOuvert] = useState(false)
  const [erreur, setErreur] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)
  const [rechargement, setRechargement] = useState(0)
  const visible = usePageVisible()
  const enPartie = statut === 'running'

  // Pas de lecture répétée ici (batterie !) : la liste ne change que si le
  // tour ou mon équipe change, ou quand j'utilise une capacité. On la relit
  // aussi à l'ouverture de la fenêtre et quand l'écran se rallume.
  useEffect(() => {
    if (!enPartie || !visible) return
    let actif = true
    async function charger() {
      const { data, error } = await supabase.rpc('my_abilities', { p_game_id: partie.game_id })
      if (!actif) return
      if (error) setErreur(error.message)
      else setCapacites(data)
    }
    charger()
    return () => {
      actif = false
    }
  }, [partie.game_id, enPartie, visible, tour, monEquipe, rechargement])

  function ouvrir() {
    setErreur(null)
    setOuvert(true)
    setRechargement((n) => n + 1)
  }

  async function utiliser(capacite: NomCapacite) {
    setEnCours(true)
    setErreur(null)
    const { error } = await supabase.rpc('use_ability', {
      p_game_id: partie.game_id,
      p_ability: capacite,
    })
    setEnCours(false)
    setRechargement((n) => n + 1)
    onUtilisee()
    if (error) setErreur(error.message) // message en français du serveur
    else setOuvert(false)
  }

  if (!enPartie || !monEquipe) return null

  const actives = capacites.filter((c) => c.active_rounds > 0)

  return (
    <div style={{ marginTop: 4 }}>
      <button type="button" onClick={ouvrir} style={{ fontWeight: 'bold' }}>
        ⚡ Capacités
      </button>

      {/* Rappel des capacités actives, même fenêtre fermée */}
      {actives.map((c) => (
        <div key={c.ability} style={{ fontSize: 12, marginTop: 2, color: '#6a1b9a' }}>
          {TEXTES[c.ability]?.titre ?? c.ability} : active ({c.active_rounds} révélation
          {c.active_rounds > 1 ? 's' : ''})
        </div>
      ))}

      {ouvert && (
        <div style={styles.voile}>
          <div style={styles.boite}>
            <strong>⚡ Capacités · tu as {mesPoints} pts</strong>

            {capacites.map((c) => {
              const texte = TEXTES[c.ability]
              const manque = c.cost - mesPoints
              // Le serveur revérifie tout : griser le bouton n'est qu'une aide
              const bloquee = c.recharge_rounds > 0 || manque > 0
              return (
                <div key={c.ability} style={styles.carte}>
                  <div style={{ fontWeight: 'bold' }}>{texte?.titre ?? c.ability}</div>
                  <div style={{ fontSize: 13 }}>{texte?.effet}</div>
                  <button
                    type="button"
                    style={styles.bouton}
                    disabled={bloquee || enCours}
                    onClick={() => utiliser(c.ability)}
                  >
                    {c.recharge_rounds > 0
                      ? `⏳ Recharge : ${c.recharge_rounds} tour${c.recharge_rounds > 1 ? 's' : ''}`
                      : manque > 0
                        ? `${c.cost} pts (il t'en manque ${manque})`
                        : `Activer pour ${c.cost} pts`}
                  </button>
                </div>
              )
            })}

            {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
            <button type="button" onClick={() => setOuvert(false)}>
              Fermer
            </button>
          </div>
        </div>
      )}
    </div>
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
    maxHeight: '90%', // sur un petit écran, la liste défile
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    fontFamily: 'var(--sans)',
  },
  carte: {
    border: '1px solid #ccc',
    borderRadius: 8,
    padding: 10,
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  bouton: { fontSize: 16, padding: 8, borderRadius: 8 },
}
