import { api } from './api'

const KEY = 'arv_broker'
const DAYS = 30
const MAX_AGE = DAYS * 86400

const cookieDomain = () => {
  const host = window.location.hostname
  if (host === 'arvacaciones.site' || host.endsWith('.arvacaciones.site')) return '.arvacaciones.site'
  if (host === 'arvacaciones.com' || host.endsWith('.arvacaciones.com')) return '.arvacaciones.com'
  return ''
}

const parse = (raw) => {
  try {
    const saved = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (!saved?.code) return null
    if (Date.now() - saved.at > DAYS * 86400000) return null
    return saved
  } catch {
    return null
  }
}

const readCookie = () => {
  try {
    const hit = document.cookie.split('; ').find((row) => row.startsWith(`${KEY}=`))
    return hit ? parse(decodeURIComponent(hit.slice(KEY.length + 1))) : null
  } catch {
    return null
  }
}

const readLocal = () => {
  try {
    return parse(localStorage.getItem(KEY) || 'null')
  } catch {
    return null
  }
}

const persist = (saved) => {
  const value = JSON.stringify(saved)
  try { localStorage.setItem(KEY, value) } catch { /* private mode */ }
  try {
    const domain = cookieDomain()
    const secure = window.location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${KEY}=${encodeURIComponent(value)}; Path=/; Max-Age=${MAX_AGE}; SameSite=Lax${secure}${domain ? `; Domain=${domain}` : ''}`
  } catch { /* cookies blocked */ }
}

const clear = () => {
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
  try {
    const domain = cookieDomain()
    document.cookie = `${KEY}=; Path=/; Max-Age=0; SameSite=Lax${domain ? `; Domain=${domain}` : ''}`
  } catch { /* ignore */ }
}

const current = () => {
  const local = readLocal()
  const cookie = readCookie()
  const saved = local || cookie
  if (!saved) {
    if (!local && localStorage.getItem(KEY)) clear()
    return null
  }
  persist(saved)
  return saved
}

// Links look like https://www.arvacaciones.site/?b=CODE. First touch within 30 days wins,
// and the cookie keeps that credit across www / apex and later visits.
export const captureBroker = async () => {
  try {
    const existing = current()
    const code = new URLSearchParams(window.location.search).get('b')
    if (!code) return
    if (existing) return
    const result = await api.getBroker(code)
    if (result?.valid) persist({ code: result.code, name: result.name, at: Date.now() })
  } catch {
    /* a bad link or no storage must never break the site */
  }
}

export const getBroker = () => current()
