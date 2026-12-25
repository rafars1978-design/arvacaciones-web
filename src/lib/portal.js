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

export const mxn = (cents) => (Number(cents || 0) / 100).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })
export const currentMonth = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 7)
export const STATUS = { pendiente: 'Pendiente de revisar', retenida: 'Retenida', elegible: 'Elegible', anulada: 'Anulada', pagada: 'Pagada' }
