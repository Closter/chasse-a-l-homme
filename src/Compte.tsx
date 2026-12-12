import { useEffect, useState, type CSSProperties } from 'react'
import { connexionAnonyme, oublierConnexion, supabase } from './supabase'
import type { Tables } from './database.types'

type Stats = Tables<'player_stats'>
type Mode = 'creer' | 'connecter' | 'supprimer' | null

// Les messages de Supabase sont en anglais : on traduit les plus courants
function traduire(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'E-mail ou mot de passe incorrect.'
  if (/already (been )?registered|already exists/i.test(message))
    return 'Cette adresse a déjà un compte : utilise « Se connecter ».'
  if (/password should be at least/i.test(message))
    return 'Mot de passe trop court (6 caractères minimum).'
  if (/invalid.*email|email.*invalid|unable to validate email/i.test(message))
    return 'Adresse e-mail invalide.'
  if (/rate limit|too many/i.test(message)) return 'Trop d’essais : attends un peu et réessaie.'
  return message
}

// Le compte et les statistiques, sur l'écran d'accueil.
// Tout joueur est d'abord anonyme (lié à ce téléphone). « Créer un compte »
// ajoute un e-mail et un mot de passe AU MÊME compte : le user_id ne change
// pas, donc les statistiques sont gardées.
export function Compte() {
  const [email, setEmail] = useState<string | null>(null) // null : anonyme
  const [stats, setStats] = useState<Stats | null>(null)
  const [charge, setCharge] = useState(false)
  const [mode, setMode] = useState<Mode>(null)
  const [saisieEmail, setSaisieEmail] = useState('')
  const [motDePasse, setMotDePasse] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [erreur, setErreur] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)
  const [rechargement, setRechargement] = useState(0)

  // Qui suis-je, et mes statistiques (une lecture, puis après chaque action)
  useEffect(() => {
    let actif = true
    async function charger() {
      try {
        const idUtilisateur = await connexionAnonyme()
        const { data: utilisateur } = await supabase.auth.getUser()
        const { data, error } = await supabase
          .from('player_stats')
          .select('*')
          .eq('user_id', idUtilisateur)
          .maybeSingle() // 0 ou 1 ligne : pas encore de partie comptée
        if (!actif) return
        setEmail(utilisateur.user?.email ?? null)
        if (error) setErreur(error.message)
        else setStats(data)
      } catch (e) {
        if (actif) setErreur((e as Error).message)
      } finally {
        if (actif) setCharge(true)
      }
    }
    charger()
    return () => {
      actif = false
    }
  }, [rechargement])

  function ouvrir(nouveau: Mode) {
    setMode(nouveau)
    setErreur(null)
    setInfo(null)
    setMotDePasse('')
    setConfirmation('')
  }

  function apres(message: string) {
    oublierConnexion()
    setMode(null)
    setMotDePasse('')
    setConfirmation('')
    setInfo(message)
    setRechargement((n) => n + 1)
  }

  // Créer un compte = ajouter e-mail puis mot de passe au compte anonyme
  async function creer() {
    setEnCours(true)
    setErreur(null)
    const adresse = saisieEmail.trim()
    const etape1 = await supabase.auth.updateUser({ email: adresse })
    const etape2 = etape1.error ? etape1 : await supabase.auth.updateUser({ password: motDePasse })
    setEnCours(false)
    if (etape2.error) setErreur(traduire(etape2.error.message))
    else apres('✓ Compte créé : tes statistiques sont gardées.')
  }

  // Se connecter = quitter ce joueur anonyme pour retrouver son compte
  async function connecter() {
    setEnCours(true)
    setErreur(null)
    const { error } = await supabase.auth.signInWithPassword({
      email: saisieEmail.trim(),
      password: motDePasse,
    })
    setEnCours(false)
    if (error) setErreur(traduire(error.message))
    else apres('✓ Connecté.')
  }

  // Se déconnecter : on redevient un nouveau joueur anonyme
  async function deconnecter() {
    setEnCours(true)
    setErreur(null)
    await supabase.auth.signOut()
    setEnCours(false)
    apres('Déconnecté : tu joues maintenant en anonyme.')
  }

  // Supprimer mon compte : le serveur refuse si je suis dans une partie en
  // cours, ou si des joueurs attendent dans une partie que j'ai créée
  async function supprimer() {
    setEnCours(true)
    setErreur(null)
    const { error } = await supabase.rpc('delete_my_account')
    if (error) {
      setEnCours(false)
      setErreur(error.message) // message en français du serveur
      return
    }
    // Le compte n'existe plus : on oublie aussi la session de ce téléphone
    await supabase.auth.signOut({ scope: 'local' })
    setEnCours(false)
    apres('✓ Compte supprimé : tu joues maintenant en anonyme.')
  }

  if (!charge) return null

  const emailValide = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(saisieEmail.trim())
  const formulaireValide =
    emailValide &&
    motDePasse.length >= 6 &&
    (mode === 'connecter' || motDePasse === confirmation)

  return (
    <section style={styles.cadre}>
      {/* Qui suis-je */}
      <div>
        {email ? (
          <>
            👤 Compte : <strong>{email}</strong>
          </>
        ) : (
          <>👤 Joueur anonyme (lié à ce téléphone)</>
        )}
      </div>

      {/* Statistiques */}
      <div>
        <strong>📊 Mes statistiques</strong>
        {stats ? (
          <ul style={styles.liste}>
            <li>
              Parties jouées : {stats.games_played} · victoires : {stats.wins}
            </li>
            <li>
              🎯 Survivants attrapés : {stats.captures} · fois attrapé : {stats.times_captured}
            </li>
            <li>
              🟡 Zones capturées : {stats.zones} · points : {stats.points}
            </li>
          </ul>
        ) : (
          <div style={styles.detail}>
            Aucune partie comptée pour l’instant. Les parties de test ne comptent pas.
          </div>
        )}
      </div>

      {/* Boutons du compte */}
      {mode === null && (
        <div style={styles.boutons}>
          {email ? (
            <>
              <button type="button" disabled={enCours} onClick={deconnecter}>
                Se déconnecter
              </button>
              <button type="button" disabled={enCours} onClick={() => ouvrir('supprimer')}>
                Supprimer mon compte
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => ouvrir('creer')}>
                Créer un compte
              </button>
              <button type="button" onClick={() => ouvrir('connecter')}>
                Se connecter
              </button>
            </>
          )}
        </div>
      )}
      {mode === null && !email && (
        <div style={styles.detail}>
          Un compte garde tes statistiques si tu changes de téléphone. Facultatif.
        </div>
      )}

      {/* Suppression : on demande confirmation avant d'effacer */}
      {mode === 'supprimer' && (
        <div style={styles.formulaire}>
          <strong>Supprimer ton compte ?</strong>
          <div style={styles.avertissement}>
            ⚠ Ton e-mail, ton mot de passe, tes statistiques et tes parties récentes seront
            effacés. C’est définitif.
          </div>
          <div style={styles.boutons}>
            <button
              type="button"
              style={{ color: 'crimson' }}
              disabled={enCours}
              onClick={supprimer}
            >
              Oui, supprimer
            </button>
            <button type="button" disabled={enCours} onClick={() => ouvrir(null)}>
              Annuler
            </button>
          </div>
        </div>
      )}

      {/* Formulaire : créer un compte ou se connecter */}
      {(mode === 'creer' || mode === 'connecter') && (
        <form
          style={styles.formulaire}
          onSubmit={(e) => {
            e.preventDefault()
            if (!formulaireValide || enCours) return
            if (mode === 'creer') creer()
            else connecter()
          }}
        >
          <strong>{mode === 'creer' ? 'Créer un compte' : 'Se connecter'}</strong>
          {mode === 'connecter' && (
            <div style={styles.avertissement}>
              ⚠ Les statistiques de ce joueur anonyme seront perdues : tu retrouveras celles
              de ton compte.
            </div>
          )}
          <input
            style={styles.champ}
            type="email"
            autoComplete="email"
            placeholder="E-mail"
            value={saisieEmail}
            onChange={(e) => setSaisieEmail(e.target.value)}
          />
          <input
            style={styles.champ}
            type="password"
            autoComplete={mode === 'creer' ? 'new-password' : 'current-password'}
            placeholder="Mot de passe (6 caractères minimum)"
            value={motDePasse}
            onChange={(e) => setMotDePasse(e.target.value)}
          />
          {mode === 'creer' && (
            <>
              <input
                style={styles.champ}
                type="password"
                autoComplete="new-password"
                placeholder="Mot de passe, encore une fois"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
              {confirmation !== '' && confirmation !== motDePasse && (
                <div style={{ color: 'crimson', fontSize: 13 }}>
                  Les deux mots de passe sont différents.
                </div>
              )}
              <div style={styles.detail}>
                Sans confirmation par e-mail : vérifie bien ton adresse. Il n’y a pas de
                « mot de passe oublié ».
              </div>
            </>
          )}
          <div style={styles.boutons}>
            <button type="submit" disabled={!formulaireValide || enCours}>
              {mode === 'creer' ? 'Créer' : 'Se connecter'}
            </button>
            <button type="button" onClick={() => ouvrir(null)}>
              Annuler
            </button>
          </div>
        </form>
      )}

      {enCours && <div>Un instant…</div>}
      {info && <div style={{ color: '#1b5e20' }}>{info}</div>}
      {erreur && <div style={{ color: 'crimson' }}>{erreur}</div>}
    </section>
  )
}

const styles: Record<string, CSSProperties> = {
  cadre: {
    marginTop: 12,
    padding: 12,
    border: '1px solid #888',
    borderRadius: 8,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    fontSize: 14,
  },
  liste: { margin: '4px 0 0', paddingLeft: 18 },
  detail: { fontSize: 12, opacity: 0.75 },
  avertissement: { fontSize: 13, color: '#b25000' },
  boutons: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  formulaire: { display: 'flex', flexDirection: 'column', gap: 6 },
  // fontSize 16 : en dessous, le téléphone zoome en touchant le champ
  champ: { fontSize: 16, padding: '8px 10px', borderRadius: 8, border: '1px solid #888' },
}
