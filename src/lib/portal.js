import { API_BASE_URL } from './config'

export const call = async (path, token, body) => {
  let res
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined
    })
  } catch {
    throw new Error('No se pudo conectar con el servidor.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.message || 'No se pudo completar.'), { status: res.status })
  return data
}

export const download = async (path, token, filename) => {
  const res = await fetch(`${API_BASE_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(data.message || 'No se pudo descargar.')
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export const mxn = (cents) => (Number(cents || 0) / 100).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })
export const currentMonth = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 7)
export const STATUS = { pendiente: 'Pendiente de revisar', retenida: 'Retenida', elegible: 'Elegible', anulada: 'Anulada', pagada: 'Pagada', cobro_pendiente: 'Cobro incompleto' }
export const TIERS = [
  { nights: '1–5 noches', rate: '5%' },
  { nights: '6–11 noches', rate: '6%' },
  { nights: '12–20 noches', rate: '7%' },
  { nights: 'Más de 20', rate: '8%' }
]
export const waShare = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`
