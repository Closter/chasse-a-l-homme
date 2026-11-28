import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // basicSsl() : génère un certificat HTTPS auto-signé (le GPS exige HTTPS hors localhost)
  plugins: [react(), basicSsl()],
  server: {
    // host: true : écoute sur toutes les interfaces réseau, pas seulement localhost,
    // pour que le téléphone (même Wi-Fi) puisse se connecter
    host: true,
  },
})
