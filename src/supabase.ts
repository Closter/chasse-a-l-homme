import { createClient, isAuthSessionMissingError } from '@supabase/supabase-js'
import type { Database } from './database.types'

// Vite remplace import.meta.env.VITE_... par les valeurs de .env.local
const url = import.meta.env.VITE_SUPABASE_URL
const cle = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!url || !cle) {
  throw new Error('VITE_SUPABASE_URL ou VITE_SUPABASE_PUBLISHABLE_KEY manquant dans .env.local')
}

// Le client Supabase : un seul pour toute l'application.
// <Database> donne à TypeScript la liste exacte des tables et fonctions :
// l'éditeur signale une faute de frappe dans un nom de colonne.
export const supabase = createClient<Database>(url, cle)

// Ce que renvoient create_game et join_game : la partie où l'on se trouve
export type Partie = {
  game_id: string
  code: string
  player_id: string
}

// La connexion en cours, gardée en mémoire : si on appelle connexionAnonyme()
// deux fois en même temps (React le fait en mode développement), le 2e appel
// réutilise la même promesse au lieu de créer un 2e utilisateur anonyme.
let connexionEnCours: Promise<string> | null = null

// Renvoie l'identifiant de l'utilisateur connecté. S'il n'y a personne,
// crée une session anonyme (aucune donnée demandée). La session est
// gardée dans le navigateur : au prochain lancement, c'est le même joueur.
export function connexionAnonyme(): Promise<string> {
  // En cas d'échec (pas de réseau…), on oublie la promesse : le prochain
  // appel réessaiera au lieu de redonner la même erreur
  connexionEnCours ??= seConnecter().catch((e) => {
    connexionEnCours = null
    throw e
  })
  return connexionEnCours
}

// À appeler quand on change de compte (connexion, déconnexion) : le
// prochain connexionAnonyme() relira la session au lieu de l'ancienne
export function oublierConnexion() {
  connexionEnCours = null
}

async function seConnecter(): Promise<string> {
  const { data: session } = await supabase.auth.getSession()
  if (session.session) {
    // La session vient du navigateur : on demande au serveur si le compte
    // existe encore (il a pu être supprimé depuis un autre appareil)
    const { error } = await supabase.auth.getUser()
    const compteDisparu =
      error !== null && (error.code === 'user_not_found' || isAuthSessionMissingError(error))
    // Toute autre erreur (réseau coupé, serveur en panne) : on garde la
    // session, sinon un joueur anonyme perdrait ses statistiques
    if (!compteDisparu) return session.session.user.id
    await supabase.auth.signOut({ scope: 'local' }) // efface l'ancienne session
  }
  const { data, error } = await supabase.auth.signInAnonymously()
  if (error || !data.user) {
    throw new Error(`Connexion anonyme impossible : ${error?.message ?? 'inconnue'}`)
  }
  return data.user.id
}
