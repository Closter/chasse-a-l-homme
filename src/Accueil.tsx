import { useState, type CSSProperties } from 'react'
import { connexionAnonyme, supabase, type Partie } from './supabase'
import { Compte } from './Compte'

// Le pseudo est mémorisé dans le navigateur pour ne pas le retaper.
// try/catch : le stockage peut être bloqué (navigation privée stricte…).
const CLE_PSEUDO = 'pseudo'
function lirePseudo(): string {
  try {
    return localStorage.getItem(CLE_PSEUDO) ?? ''
  } catch {
    return ''
  }
}
function memoriserPseudo(pseudo: string) {
  try {
    localStorage.setItem(CLE_PSEUDO, pseudo)
  } catch {
    // pas grave : il faudra juste le retaper
  }
}

// « Props » : les paramètres que le composant parent (App) lui donne.
// Ici, une fonction à appeler quand on est entré dans une partie.
type Props = {
  onEntrer: (partie: Partie) => void
}

export function Accueil({ onEntrer }: Props) {
  const [pseudo, setPseudo] = useState(lirePseudo)
  const [code, setCode] = useState('')
  const [erreur, setErreur] = useState<string | null>(null)
  const [enCours, setEnCours] = useState(false)

  const pseudoValide = pseudo.trim().length >= 1 && pseudo.trim().length <= 20
  const codeValide = code.trim().length === 6

  // Appelle create_game ou join_game sur le serveur
  async function entrer(action: 'creer' | 'rejoindre') {
    setErreur(null)
    setEnCours(true)
    try {
      await connexionAnonyme()
      memoriserPseudo(pseudo.trim())
      const { data, error } =
        action === 'creer'
          ? await supabase.rpc('create_game', { p_name: pseudo })
          : await supabase.rpc('join_game', { p_code: code, p_name: pseudo })
      // error.message contient nos messages en français (« Aucune partie avec ce code »…)
      if (error) throw new Error(error.message)
      onEntrer(data as unknown as Partie)
    } catch (e) {
      setErreur((e as Error).message)
    } finally {
      setEnCours(false)
    }
  }

  return (
    <main style={styles.page}>
      <h1 style={styles.titre}>Chasse à l'homme</h1>

      <label style={styles.label}>
        Ton pseudo
        <input
          style={styles.champ}
          value={pseudo}
          maxLength={20}
          placeholder="ex. Renard"
          onChange={(e) => setPseudo(e.target.value)}
        />
      </label>

      <button
        type="button"
        style={styles.bouton}
        disabled={!pseudoValide || enCours}
        onClick={() => entrer('creer')}
      >
        Créer une partie
      </button>

      <div style={styles.separateur}>ou</div>

      <label style={styles.label}>
        Code de la partie
        <input
          style={{ ...styles.champ, textTransform: 'uppercase', letterSpacing: 4 }}
          value={code}
          maxLength={6}
          placeholder="K7P2QX"
          // On met en majuscules et on retire les espaces en direct
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ''))}
        />
      </label>

      <button
        type="button"
        style={styles.bouton}
        disabled={!pseudoValide || !codeValide || enCours}
        onClick={() => entrer('rejoindre')}
      >
        Rejoindre
      </button>

      {enCours && <p>Connexion…</p>}
      {erreur && <p style={{ color: 'crimson' }}>{erreur}</p>}

      {/* Compte facultatif + statistiques */}
      <Compte />
    </main>
  )
}

// Styles regroupés ici pour alléger le JSX (des objets JavaScript, en camelCase)
const styles: Record<string, CSSProperties> = {
  page: {
    maxWidth: 360,
    margin: '0 auto',
    padding: 16,
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    fontFamily: 'var(--sans)',
  },
  titre: { fontSize: 28, textAlign: 'center', margin: '24px 0' },
  label: { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14 },
  champ: { fontSize: 18, padding: '10px 12px', borderRadius: 8, border: '1px solid #888' },
  bouton: { fontSize: 18, padding: '12px', borderRadius: 8, cursor: 'pointer' },
  separateur: { textAlign: 'center', opacity: 0.6 },
}
