import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// « command » vaut 'serve' avec npm run dev, et 'build' avec npm run build
export default defineConfig(({ command }) => ({
  // basicSsl() : génère un certificat HTTPS auto-signé (le GPS exige HTTPS hors localhost)
  plugins: [react(), basicSsl()],
  // Sur GitHub Pages, le site est dans un sous-dossier :
  // https://closter.github.io/chasse-a-l-homme/ (en local, il reste à la racine)
  base: command === 'build' ? '/chasse-a-l-homme/' : '/',
  server: {
    // host: true : écoute sur toutes les interfaces réseau, pas seulement localhost,
    // pour que le téléphone (même Wi-Fi) puisse se connecter
    host: true,
  },
}))
