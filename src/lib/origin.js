import { API_BASE_URL, WHATSAPP_NUMBER } from './config'

const KEY = 'arv_origin'
const DAYS = 30
const ORIGIN = /^(fb|ig)(-\d{4})?$/

export const getOrigin = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null')
    return saved && Date.now() - saved.at < DAYS * 86400000 ? saved.r : ''
  } catch {
    return ''
  }
}

export const track = (event) => {
  const r = getOrigin()
  if (!r) return
  fetch(`${API_BASE_URL}/track`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ r, e: event }), keepalive: true }).catch(() => {})
}

let listening = false
// Los enlaces de redes llegan como /?r=fb-1228 o /?r=ig
export const captureOrigin = () => {
  try {
    const r = new URLSearchParams(window.location.search).get('r')
    if (r && ORIGIN.test(r)) {
      localStorage.setItem(KEY, JSON.stringify({ r, at: Date.now() }))
      if (!sessionStorage.getItem(`${KEY}_${r}`)) {
        sessionStorage.setItem(`${KEY}_${r}`, '1')
        track('visita')
      }
    }
    if (!listening) {
      listening = true
      document.addEventListener('click', (e) => {
        if (e.target.closest?.(`a[href*="wa.me/${WHATSAPP_NUMBER}"]`)) track('whatsapp')
      }, true)
    }
  } catch {
    /* sin almacenamiento el sitio sigue igual */
  }
}
