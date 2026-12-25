import { API_BASE_URL } from './config'
import { getLang } from './i18n'

const TIMEOUT_MS = 65_000 // 65 seconds — enough for Render cold start (~30-60s)

async function request(path, options = {}) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  let response
    try {
          response = await fetch(`${API_BASE_URL}${path}`, {
                  signal: controller.signal,
                  headers: {
                            'Content-Type': 'application/json',
                            'X-Lang': getLang(),
                            ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
                            ...(options.headers || {})
                  },
                  ...options
          })
    } catch (err) {
          if (err.name === 'AbortError') {
                  throw new Error('El servidor tardó demasiado en responder. Por favor intenta de nuevo en unos segundos.')
          }
          throw new Error('No se pudo conectar con el servidor. Verifica tu conexión e intenta de nuevo.')
    } finally {
          clearTimeout(timer)
    }

  const contentType = response.headers.get('content-type') || ''
    const payload = contentType.includes('application/json') ? await response.json() : await response.text()

  if (!response.ok) {
        const message = payload?.message || payload?.detail || 'Ocurrió un error al procesar la solicitud.'
        throw new Error(message)
  }

  return payload
}

let propertiesRequest = null

export const api = {
    // One request per visit: the property list and the counters share it
    getProperties: () => (propertiesRequest ||= request('/properties').catch((err) => { propertiesRequest = null; throw err })),
    getAdminProperties: (token) => request('/properties/admin', { token }),
    searchAvailability: (body) => request('/search/availability', { method: 'POST', body: JSON.stringify(body) }),
    submitContact: (body) => request('/contact', { method: 'POST', body: JSON.stringify(body) }),
    getSmoobuStatus: () => request('/integration/smoobu/status'),
    login: (body) => request('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
    createProperty: (body, token) => request('/properties', { method: 'POST', body: JSON.stringify(body), token }),
    updateProperty: (id, body, token) => request(`/properties/${id}`, { method: 'PUT', body: JSON.stringify(body), token }),
    deleteProperty: (id, token) => request(`/properties/${id}`, { method: 'DELETE', token }),
    // Booking & Stripe
    getSocial: (token) => request('/admin/social', { token }),
    getPayments: (token) => request('/admin/pagos', { headers: { Authorization: `Bearer ${token}` } }),
    reviewPayment: (token, id) => request(`/admin/pagos/${id}/revisar`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }),
    getBroker: (code) => request(`/brokers/${encodeURIComponent(code)}`),
    getAdminProperty: (id, token) => request(`/admin/property/${id}`, { token }),
    saveAdminProperty: (id, body, token) => request(`/admin/property/${id}`, { method: 'POST', body: JSON.stringify(body), token }),
    uploadPropertyPhoto: (id, body, token) => request(`/admin/property/${id}/photo`, { method: 'POST', body: JSON.stringify(body), token }),
    getCatalog: (token, refresh) => request(`/admin/catalog${refresh ? '?refresh=1' : ''}`, { token }),
    getBrokers: (token) => request('/admin/brokers', { token }),
    createBroker: (body, token) => request('/admin/brokers', { method: 'POST', body: JSON.stringify(body), token }),
    getBrokerReport: (token) => request('/admin/brokers/report', { token }),
    payBroker: (body, token) => request('/admin/brokers/pay', { method: 'POST', body: JSON.stringify(body), token }),
    getQuote: (body) => request('/quote', { method: 'POST', body: JSON.stringify(body) }),
    createCheckout: (body) => request('/bookings/checkout', { method: 'POST', body: JSON.stringify(body) }),
    // Admin: Smoobu
    getSmoobuApartments: (token) => request('/smoobu/apartments', { token }),
    syncSmoobu: (token) => request('/smoobu/sync', { method: 'POST', token }),
}
