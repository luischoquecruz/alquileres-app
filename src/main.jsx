
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)

// PWA: el service worker solo se registra en producción y fuera de localhost,
// para no interferir con el servidor de desarrollo ni con las pruebas.
const esLocalhost = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
if (import.meta.env.PROD && !esLocalhost && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(err => console.warn('No se pudo registrar el service worker', err))
  })
}
