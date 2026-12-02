import { useEffect, useState, type CSSProperties } from 'react'
import type * as maplibregl from 'maplibre-gl'
import { supabase, type Partie } from './supabase'
import type { Database, Tables } from './database.types'
import { usePageVisible } from './visibilite'
import { ChoixPoint, type PointCarte } from './ChoixPoint'
import { enDegres } from './geo'

type NomCapacite = Database['public']['Enums']['ability']
type Capacite = Database['public']['Functions']['my_abilities']['Returns'][number]
type Equipe = Database['public']['Enums']['team']
type Statut = Database['public']['Enums']['game_status']
type Joueur = Pick<Tables<'players'>, 'id' | 'name' | 'team'>

// Message infiltré en cours d'écriture
type Infiltre = { destinataire: string; affiche: string; texte: string }
const LONGUEUR_MAX = 500 // même limite que le serveur

// Distance maximale de la fausse position (le serveur la revérifie)
const RAYON_FAUSSE_POSITION_M = 175

// Rappel affiché pour les capacités qui ne durent pas « N révélations »
const RAPPELS: Partial<Record<NomCapacite, string>> = {
  extend_round: '+30 s sur ce tour',
  general_reveal: 'utilisée pendant ce tour',
}

// Textes affichés. Les coûts et les recharges, eux, viennent du serveur.
// (Partial : les capacités pas encore codées n'ont pas de texte.)
const TEXTES: Partial<Record<NomCapacite, { titre: string; effet: string }>> = {
  invisibility: {
    titre: '👻 Invisibilité',
    effet: "Ta position n'est pas révélée à la fin de ce tour.",
  },
  extend_round: {
    titre: '⏰ Tour prolongé',
    effet: 'Le tour en cours dure 30 s de plus, pour tout le monde. Une seule fois par tour pour toute ton équipe.',
  },
  general_reveal: {
    titre: '📡 Révélation générale',
    effet:
      'Après 15 s, les survivants sont révélés, sauf si leurs capacités les protègent. Ils voient un compte à rebours. Une seule fois par tour pour toute ton équipe.',
  },
  fake_position: {
    titre: '🎭 Fausse position',
    effet: `Choisis un point à ${RAYON_FAUSSE_POSITION_M} m maximum : il est révélé à ta place à la fin de ce tour.`,
  },
  infiltrated_message: {
    titre: '🕵 Message infiltré',
    effet:
      "Écris à un adversaire : il croira que le message vient d'un de ses coéquipiers. Ton vrai nom ne sera dévoilé qu'en fin de partie.",
  },
  blur: {
    titre: '🌫 Position floue',
    effet: 'Aux 3 prochaines révélations, ta position est décalée au hasard, de 80 m au maximum.',
  },
}

// Prévient quand deux capacités se gênent. Ordre appliqué par le serveur :
// invisibilité, puis fausse position, puis position floue.
function avertir(capacite: NomCapacite, actives: Capacite[]): string | null {
  const active = (nom: NomCapacite) => actives.some((c) => c.ability === nom)
  if (capacite === 'fake_position') {
    if (active('invisibility')) return '⚠ Tu es déjà invisible ce tour-ci : elle ne servira à rien.'
    if (active('blur')) return '⚠ Elle remplace ta position floue pour cette révélation.'
  }
  if (capacite === 'invisibility') {
    if (active('fake_position')) return '⚠ Ta fausse position ne sera pas révélée.'
    if (active('blur')) return '⚠ Ta position floue ne servira pas à cette révélation.'
  }
  if (capacite === 'blur' && (active('invisibility') || active('fake_position'))) {
    return '⚠ Elle ne servira pas à cette révélation, seulement aux 2 suivantes.'
  }
  return null
}

type Props = {
  partie: Partie
  carte: maplibregl.Map | null
  maPosition: PointCarte | null
  joueurs: Joueur[]
  statut: Statut | undefined
  monEquipe: Equipe | null
  mesPoints: number
  tour: number | undefined
  onUtilisee: () => void // pour que la carte relise mes points tout de suite
  onDessin: (actif: boolean) => void // vrai pendant le choix d'un point
}

export function Capacites({
  partie,
  carte,
  maPosition,
  joueurs,
  statut,
  monEquipe,
  mesPoints,
  tour,
  onUtilisee,
  onDessin,
}: Props) {
  const [capacites, setCapacites] = useState<Capacite[]>([])
  const [ouvert, setOuvert] = useState(false)
  // Choix d'un point en cours : on retient pour quelle équipe, afin que le
  // choix s'arrête tout seul si je suis attrapé entre-temps
  const [choixPour, setChoixPour] = useState<Equipe | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)
  const [rechargement, setRechargement] = useState(0)
  const [infiltre, setInfiltre] = useState<Infiltre | null>(null)
  const [envoye, setEnvoye] = useState<string | null>(null) // confirmation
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
    setEnvoye(null)
    setOuvert(true)
    setRechargement((n) => n + 1)
  }

  // Fausse position : fermer la fenêtre, cadrer la carte sur le cercle,
  // puis laisser le joueur toucher un point
  function commencerChoix() {
    if (!carte || !maPosition) return
    const { lat, lng } = maPosition
    const { dLat, dLng } = enDegres(lat, RAYON_FAUSSE_POSITION_M)
    carte.fitBounds(
      [
        [lng - dLng, lat - dLat],
        [lng + dLng, lat + dLat],
      ],
      { padding: 40 },
    )
    setErreur(null)
    setOuvert(false)
    setChoixPour(monEquipe)
  }

  // « point » n'est fourni que pour la fausse position
  async function utiliser(capacite: NomCapacite, point?: PointCarte) {
    setEnCours(true)
    setErreur(null)
    const { error } = await supabase.rpc('use_ability', {
      p_game_id: partie.game_id,
      p_ability: capacite,
      p_lat: point?.lat,
      p_lng: point?.lng,
    })
    setEnCours(false)
    setRechargement((n) => n + 1)
    onUtilisee()
    if (error) setErreur(error.message) // message en français du serveur
    else {
      setOuvert(false)
      setChoixPour(null)
    }
  }

  // Message infiltré : vérifié aussi par le serveur, qui ne fait rien
  // payer si le destinataire ou le nom affiché ne conviennent pas
  async function envoyerInfiltre(m: Infiltre) {
    setEnCours(true)
    setErreur(null)
    const { error } = await supabase.rpc('send_infiltrated_message', {
      p_game_id: partie.game_id,
      p_recipient_id: m.destinataire,
      p_display_id: m.affiche,
      p_content: m.texte,
    })
    setEnCours(false)
    setRechargement((n) => n + 1)
    onUtilisee()
    if (error) setErreur(error.message)
    else {
      const nom = (id: string) => joueurs.find((j) => j.id === id)?.name ?? '?'
      setEnvoye(`✓ Message envoyé à ${nom(m.destinataire)}, sous le nom de ${nom(m.affiche)}.`)
      setInfiltre(null)
    }
  }

  if (!enPartie || !monEquipe) return null

  const actives = capacites.filter((c) => c.active_rounds > 0)
  const fausse = capacites.find((c) => c.ability === 'fake_position')
  // L'équipe adverse : il en faut 2 (un destinataire + un nom à emprunter)
  const adversaires = joueurs.filter((j) => j.team && j.team !== monEquipe)

  return (
    <div style={{ marginTop: 4 }}>
      <button type="button" onClick={ouvrir} style={{ fontWeight: 'bold' }}>
        ⚡ Capacités
      </button>

      {/* Rappel des capacités actives, même fenêtre fermée */}
      {actives.map((c) => (
        <div key={c.ability} style={{ fontSize: 12, marginTop: 2, color: '#6a1b9a' }}>
          {TEXTES[c.ability]?.titre ?? c.ability} :{' '}
          {RAPPELS[c.ability] ??
            `active (${c.active_rounds} révélation${c.active_rounds > 1 ? 's' : ''})`}
        </div>
      ))}

      {choixPour === monEquipe && carte && maPosition && fausse && (
        <ChoixPoint
          carte={carte}
          centre={maPosition}
          rayonM={RAYON_FAUSSE_POSITION_M}
          cout={fausse.cost}
          avertissement={avertir('fake_position', actives)}
          erreur={erreur}
          enCours={enCours}
          onDessin={onDessin}
          onValider={(point) => utiliser('fake_position', point)}
          onAnnuler={() => setChoixPour(null)}
        />
      )}

      {ouvert && (
        <div style={styles.voile}>
          <div style={styles.boite}>
            <strong>⚡ Capacités · tu as {mesPoints} pts</strong>

            {capacites.map((c) => {
              const texte = TEXTES[c.ability]
              const manque = c.cost - mesPoints
              // Le serveur revérifie tout : griser le bouton n'est qu'une aide
              const choisirPoint = c.ability === 'fake_position'
              const sansGps = choisirPoint && (!carte || !maPosition)
              const ecrire = c.ability === 'infiltrated_message'
              const tropPeu = ecrire && adversaires.length < 2
              const bloquee = c.recharge_rounds > 0 || manque > 0 || sansGps || tropPeu
              const avertissement = bloquee ? null : avertir(c.ability, actives)
              return (
                <div key={c.ability} style={styles.carte}>
                  <div style={{ fontWeight: 'bold' }}>{texte?.titre ?? c.ability}</div>
                  <div style={{ fontSize: 13 }}>{texte?.effet}</div>
                  {avertissement && (
                    <div style={{ fontSize: 13, color: '#b25000' }}>{avertissement}</div>
                  )}
                  {ecrire && infiltre && !bloquee ? (
                    <FormulaireInfiltre
                      message={infiltre}
                      adversaires={adversaires}
                      cout={c.cost}
                      enCours={enCours}
                      onChange={setInfiltre}
                      onEnvoyer={() => envoyerInfiltre(infiltre)}
                      onAnnuler={() => setInfiltre(null)}
                    />
                  ) : (
                    <button
                      type="button"
                      style={styles.bouton}
                      disabled={bloquee || enCours}
                      onClick={() => {
                        if (choisirPoint) commencerChoix()
                        else if (ecrire) {
                          setEnvoye(null)
                          setInfiltre({ destinataire: '', affiche: '', texte: '' })
                        } else utiliser(c.ability)
                      }}
                    >
                      {c.recharge_rounds > 0
                        ? `⏳ Recharge : ${c.recharge_rounds} tour${c.recharge_rounds > 1 ? 's' : ''}`
                        : manque > 0
                          ? `${c.cost} pts (il t'en manque ${manque})`
                          : sansGps
                            ? 'En attente de ta position…'
                            : tropPeu
                              ? "Impossible : l'équipe adverse a moins de 2 joueurs"
                              : choisirPoint
                                ? `Choisir un point (${c.cost} pts)`
                                : ecrire
                                  ? `Écrire le message (${c.cost} pts)`
                                  : `Activer pour ${c.cost} pts`}
                    </button>
                  )}
                </div>
              )
            })}

            {envoye && <div style={{ color: '#1b5e20' }}>{envoye}</div>}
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

// Formulaire du message infiltré : destinataire, nom affiché, texte
function FormulaireInfiltre({
  message,
  adversaires,
  cout,
  enCours,
  onChange,
  onEnvoyer,
  onAnnuler,
}: {
  message: Infiltre
  adversaires: Joueur[]
  cout: number
  enCours: boolean
  onChange: (m: Infiltre) => void
  onEnvoyer: () => void
  onAnnuler: () => void
}) {
  // Le nom affiché : un coéquipier du destinataire, autre que lui
  const noms = adversaires.filter((j) => j.id !== message.destinataire)
  const texte = message.texte.trim()
  const valide =
    message.destinataire !== '' &&
    noms.some((j) => j.id === message.affiche) &&
    texte.length >= 1 &&
    texte.length <= LONGUEUR_MAX

  return (
    <form
      style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
      onSubmit={(e) => {
        e.preventDefault()
        if (valide && !enCours) onEnvoyer()
      }}
    >
      <label style={styles.etiquette}>
        À qui ?
        <select
          style={styles.champ}
          value={message.destinataire}
          onChange={(e) => {
            const destinataire = e.target.value
            // Le nom choisi ne peut pas être celui du destinataire
            const affiche = message.affiche === destinataire ? '' : message.affiche
            onChange({ ...message, destinataire, affiche })
          }}
        >
          <option value="">Choisir…</option>
          {adversaires.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
        </select>
      </label>
      <label style={styles.etiquette}>
        Sous le nom de
        <select
          style={styles.champ}
          value={message.affiche}
          disabled={message.destinataire === ''}
          onChange={(e) => onChange({ ...message, affiche: e.target.value })}
        >
          <option value="">Choisir…</option>
          {noms.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
        </select>
      </label>
      <textarea
        style={{ ...styles.champ, minHeight: 70, resize: 'vertical' }}
        placeholder="Ton message"
        maxLength={LONGUEUR_MAX}
        value={message.texte}
        onChange={(e) => onChange({ ...message, texte: e.target.value })}
      />
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="submit" style={styles.bouton} disabled={!valide || enCours}>
          Envoyer ({cout} pts)
        </button>
        <button type="button" style={styles.bouton} onClick={onAnnuler}>
          Annuler
        </button>
      </div>
    </form>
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
  // fontSize 16 : en dessous, le téléphone zoome en touchant le champ
  champ: { fontSize: 16, padding: 6, width: '100%', boxSizing: 'border-box' },
  etiquette: { display: 'flex', flexDirection: 'column', gap: 2, fontSize: 13 },
}
