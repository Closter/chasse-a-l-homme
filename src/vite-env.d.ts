/// <reference types="vite/client" />

// Déclare les variables de .env.local pour que TypeScript les connaisse
// (sinon import.meta.env.VITE_SUPABASE_URL serait de type « any »).
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
