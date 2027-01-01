import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import jwt from 'jsonwebtoken'
import fs from 'fs/promises'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import Stripe from 'stripe'
import { loadOverrides, saveOverrides, uploadImage, storeEnabled } from './store.js'
import { createSocial, cleanOrigin } from './social.js'
import { signSmoobuRequest } from './smoobuAuth.js'
import { createClipConfirm } from './clipConfirm.js'
import { checkPayment } from './clipPayment.js'
import { createBrokerPortal } from './brokers/portal.js'
import { openPersistence } from './persist.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const dataPath = path.join(__dirname, 'data', 'properties.json')
const photosPath = path.join(__dirname, 'data', 'photos.json')
const feesPath = path.join(__dirname, 'data', 'fees.json')
// En producción debe apuntar a un disco persistente; si no, se borra al reiniciar
const pendingPath = process.env.PENDING_PATH || path.join(__dirname, 'data', 'pending-bookings.json')
const brokersPath = path.join(__dirname, 'data', 'brokers.json')
const brokerRegistryPath = path.join(__dirname, 'data', 'brokers-registry.json')

const app = express()
const PORT = process.env.PORT || 4000
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173'
const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret'
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || ''
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || ''
const SMOOBU_API_KEY = process.env.SMOOBU_API_KEY || ''
const SMOOBU_CUSTOMER_ID = process.env.SMOOBU_CUSTOMER_ID || ''
const SMOOBU_API_SECRET = process.env.SMOOBU_API_SECRET || ''
const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || ''
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || ''

const CLIP_API_KEY = process.env.CLIP_API_KEY || ''
const CLIP_SECRET_KEY = process.env.CLIP_SECRET_KEY || ''
const SITE_URL = (process.env.SITE_URL || 'https://www.arvacaciones.site').replace(/\/$/, '')
const API_PUBLIC_URL = (process.env.API_PUBLIC_URL || 'https://ar-vacaciones-api.onrender.com').replace(/\/$/, '')
const clipEnabled = Boolean(CLIP_API_KEY && CLIP_SECRET_KEY)

const useMock = !SMOOBU_API_KEY || !SMOOBU_CUSTOMER_ID

// Stripe instance (null if not configured)
const stripe = STRIPE_SECRET_KEY ? new Stripe(STRIPE_SECRET_KEY) : null

// ─── CORS & JSON ───────────────────────────────────────────────────────────────
// Stripe webhooks need raw body — mount raw parser BEFORE json middleware
app.use('/api/stripe/webhook', express.raw({ type: 'application/json' }))

app.use(cors({
  origin: (origin, cb) => {
    // Allow same-origin, Netlify previews, and the configured client
    if (!origin || origin === CLIENT_ORIGIN || origin.endsWith('.netlify.app') || origin.endsWith('.arvacaciones.com')) {
      cb(null, true)
    } else {
      cb(null, true) // During development allow all — tighten in production if needed
    }
  },
  credentials: true
}))
app.use(express.json({ limit: '8mb' }))

// ─── HELPERS ───────────────────────────────────────────────────────────────────
const readProperties = async () => {
  try {
    const content = await fs.readFile(dataPath, 'utf-8')
    return JSON.parse(content)
  } catch {
    return []
  }
}

const writeProperties = async (properties) => {
  await fs.writeFile(dataPath, JSON.stringify(properties, null, 2), 'utf-8')
}

const normalizeProperty = (payload, existingId) => ({
  id: existingId || `prop_${Date.now()}`,
  name: payload.name?.trim() || 'Nueva propiedad',
  location: payload.location?.trim() || 'Playa del Carmen',
  price: Number(payload.price || 0),
  rating: Number(payload.rating || 0),
  reviews: Number(payload.reviews || 0),
  guests: Number(payload.guests || 1),
  bedrooms: Number(payload.bedrooms || 1),
  bathrooms: Number(payload.bathrooms || 1),
  image: payload.image?.trim() || 'https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?w=1200&h=900&fit=crop',
  gallery: Array.isArray(payload.gallery)
    ? payload.gallery
    : String(payload.gallery || '').split(',').map((s) => s.trim()).filter(Boolean),
  amenities: Array.isArray(payload.amenities)
    ? payload.amenities
    : String(payload.amenities || '').split(',').map((s) => s.trim()).filter(Boolean),
  summary: payload.summary?.trim() || 'Propiedad administrable desde el panel interno.',
  smoobuApartmentId: String(payload.smoobuApartmentId || '').trim(),
  active: payload.active !== undefined ? Boolean(payload.active) : true,
  featured: Boolean(payload.featured)
})

const requireAuth = (req, res, next) => {
  const token = req.headers.authorization?.replace('Bearer ', '')
  if (!token) return res.status(401).json({ message: 'Autenticación requerida.' })
  try {
    req.user = jwt.verify(token, JWT_SECRET)
  } catch {
    return res.status(401).json({ message: 'Token inválido o expirado.' })
  }
  if (req.user?.role !== 'admin') return res.status(403).json({ message: 'Sin permiso.' })
  return next()
}

// Programa anterior de brokers cerrado: solo queda la consulta histórica
const legacyClosed = (_, res) => res.status(423).json({ message: 'El programa anterior está cerrado. No se crean códigos ni se marcan comisiones pagadas.' })

// ─── SMOOBU API HELPERS ────────────────────────────────────────────────────────
const smoobuHeaders = () => ({
  ...(SMOOBU_API_SECRET ? {} : { 'Api-Key': SMOOBU_API_KEY }),
  'Content-Type': 'application/json',
  'Cache-Control': 'no-cache'
})

// Desde el 31-oct-2026 Smoobu rechaza las solicitudes sin firma HMAC. Con SMOOBU_API_SECRET cada
// llamada se firma; sin él se usa la cabecera Api-Key antigua (que Smoobu ya no acepta).
const smoobuFetch = (url, options = {}) => {
  if (!SMOOBU_API_SECRET) return fetch(url, options)
  const signed = signSmoobuRequest({
    method: options.method,
    url,
    body: options.body,
    apiKey: SMOOBU_API_KEY,
    apiSecret: SMOOBU_API_SECRET
  })
  return fetch(url, { ...options, headers: { ...(options.headers || {}), ...signed } })
}

/**
 * Fetch all apartments from Smoobu API including photos
 */
const fetchSmoobuApartments = async () => {
  const res = await smoobuFetch('https://login.smoobu.com/api/apartments', {
    headers: smoobuHeaders()
  })
  if (!res.ok) throw new Error(`Smoobu apartments error: ${res.status}`)
  const data = await res.json()
  // Smoobu returns { apartments: [...] } or an array directly
  return Array.isArray(data) ? data : (data.apartments || data._embedded?.apartments || [])
}

// ── Live catalogue built from Smoobu (source of truth for price, capacity, rooms) ──
// Apartments that must never be published on the public site.
const EXCLUDED_NAME_PATTERNS = [/piedra del caribe/i, /ceren[\s_-]*106/i, /muyal/i]
const isExcluded = (name = '') => EXCLUDED_NAME_PATTERNS.some((re) => re.test(name))

const fetchSmoobuDetail = async (id) => {
  const res = await smoobuFetch(`https://login.smoobu.com/api/apartments/${id}`, { headers: smoobuHeaders() })
  if (!res.ok) throw new Error(`Smoobu apartment ${id} error: ${res.status}`)
  return res.json()
}

const isoDay = (d) => d.toISOString().slice(0, 10)

const IVA_RATE = 0.16

// Direct-booking discounts on the nightly rate: 10% from 7 nights, 20% from 30 nights.
// They do not apply when any night of the stay falls between 15 Dec and 30 Mar.
const isBlackoutNight = (iso) => {
  const md = iso.slice(5)
  return md >= '12-15' || md <= '03-30'
}
const stayDiscount = (arrivalDate, nights) => {
  if (nights < 7) return { rate: 0, label: '' }
  for (let n = 0; n < nights; n++) {
    if (isBlackoutNight(addDays(arrivalDate, n))) return { rate: 0, label: '' }
  }
  return nights >= 30
    ? { rate: 0.2, label: 'Descuento por estancia de 1 mes (20%)' }
    : { rate: 0.1, label: 'Descuento por estancia de 1 semana (10%)' }
}

// Daily rates {price, min_length_of_stay, available} per apartment id for a date range
const fetchSmoobuRatesRange = async (ids, startDate, endDate) => {
  const out = {}
  for (let i = 0; i < ids.length; i += 10) {
    const chunk = ids.slice(i, i + 10)
    const qs = chunk.map((id) => `apartments[]=${id}`).join('&')
    try {
      const res = await smoobuFetch(`https://login.smoobu.com/api/rates?${qs}&start_date=${startDate}&end_date=${endDate}`, { headers: smoobuHeaders() })
      if (!res.ok) throw new Error(`rates ${res.status}`)
      const body = await res.json()
      for (const id of chunk) out[id] = body?.data?.[id] || {}
    } catch (err) {
      console.error('Smoobu rates error:', err.message)
      for (const id of chunk) out[id] = null
    }
  }
  return out
}

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// Summary for the catalogue: lowest nightly rate and shortest minimum stay over the next 60 days
const fetchSmoobuRates = async (ids) => {
  const today = new Date().toISOString().slice(0, 10)
  const range = await fetchSmoobuRatesRange(ids, today, addDays(today, 60))
  const out = {}
  for (const id of ids) {
    const days = Object.values(range[id] || {})
    const prices = days.map((d) => Number(d?.price)).filter((n) => n > 0)
    const stays = days.map((d) => Number(d?.min_length_of_stay)).filter((n) => n > 0)
    if (prices.length) out[id] = { price: Math.min(...prices), minNights: stays.length ? Math.min(...stays) : 1 }
  }
  return out
}

// Real bookings and owner blocks ("Blocked channel") for a date range. The daily rates endpoint
// reports "available" even for blocked dates, so every stay is also checked against these.
const fetchSmoobuBookings = async ({ from, to, apartmentId }) => {
  const all = []
  for (let page = 1; page <= 10; page++) {
    const qs = new URLSearchParams({ from, to, showCancellation: 'false', pageSize: '100', page: String(page) })
    if (apartmentId) qs.set('apartmentId', String(apartmentId))
    const res = await smoobuFetch(`https://login.smoobu.com/api/reservations?${qs}`, { headers: smoobuHeaders() })
    if (!res.ok) throw new Error(`Smoobu reservations error: ${res.status}`)
    const body = await res.json()
    all.push(...(body.bookings || []))
    if (page >= (Number(body.page_count) || 1)) break
  }
  return all.filter((b) => b.type !== 'cancellation')
}

const overlapsStay = (b, arrivalDate, departureDate) => b.arrival < departureDate && b.departure > arrivalDate

const readFees = async () => {
  const base = JSON.parse(await fs.readFile(feesPath, 'utf-8').catch(() => '{}'))
  const edits = await loadOverrides()
  for (const [id, o] of Object.entries(edits)) {
    if (o && o.cleaningFee !== undefined && o.cleaningFee !== null) base[id] = Number(o.cleaningFee) || 0
  }
  return base
}

// Price a stay from Smoobu rates: nightly total + cleaning fee + 16% IVA
const computeQuote = async ({ smoobuApartmentId, arrivalDate, departureDate, bookings }) => {
  const nights = Math.round((new Date(departureDate) - new Date(arrivalDate)) / 86400000)
  if (!(nights >= 1)) return { ok: false, reason: 'dates', message: 'La fecha de salida debe ser posterior a la de llegada.' }
  const id = String(smoobuApartmentId)
  let busy
  try {
    busy = bookings || await fetchSmoobuBookings({ from: arrivalDate, to: departureDate, apartmentId: id })
  } catch (err) {
    console.error('Bookings check failed:', err.message)
    return { ok: false, reason: 'smoobu', message: 'No pudimos confirmar la disponibilidad. Intenta de nuevo.' }
  }
  if (busy.some((b) => overlapsStay(b, arrivalDate, departureDate))) {
    return { ok: false, reason: 'unavailable', message: 'Esas fechas no están disponibles.' }
  }

  const [range, fees] = await Promise.all([
    fetchSmoobuRatesRange([id], arrivalDate, addDays(departureDate, -1)),
    readFees()
  ])
  const days = range[id]
  if (!days) return { ok: false, reason: 'smoobu', message: 'No pudimos consultar Smoobu. Intenta de nuevo.' }

  const nightly = []
  for (let n = 0; n < nights; n++) {
    const day = days[addDays(arrivalDate, n)]
    if (!day || !(Number(day.price) > 0) || day.available === 0 || day.available === false) {
      return { ok: false, reason: 'unavailable', message: 'Esas fechas no están disponibles.' }
    }
    nightly.push(Number(day.price))
  }
  const minNights = Number(days[arrivalDate]?.min_length_of_stay) || 1
  if (nights < minNights) {
    return { ok: false, reason: 'min_stay', minNights, message: `La estancia mínima para esas fechas es de ${minNights} noches.` }
  }
  const lodgingGross = nightly.reduce((a, b) => a + b, 0)
  const disc = stayDiscount(arrivalDate, nights)
  const discountAmount = Math.round(lodgingGross * disc.rate * 100) / 100
  const lodging = Math.round((lodgingGross - discountAmount) * 100) / 100
  const cleaning = Number(fees[id]) || 0
  const subtotal = lodging + cleaning
  const iva = Math.round(subtotal * IVA_RATE * 100) / 100
  const total = Math.round((subtotal + iva) * 100) / 100
  return {
    ok: true,
    nights,
    minNights,
    nightlyAvg: Math.round((lodging / nights) * 100) / 100,
    lodgingGross,
    discountRate: disc.rate,
    discountLabel: disc.label,
    discountAmount,
    lodging,
    cleaning,
    subtotal,
    ivaRate: IVA_RATE,
    iva,
    total
  }
}

// Smoobu amenity names (English) -> label shown on the site, in display priority order
const AMENITY_LABELS = [
  ['Pool', 'Alberca'],
  ['WiFi', 'WiFi'],
  ['Air conditioning', 'Aire acondicionado'],
  ['Kitchen', 'Cocina equipada'],
  ['Free parking on premises', 'Estacionamiento'],
  ['Fitness Center', 'Gimnasio'],
  ['Balcony', 'Balcón'],
  ['Smart TV', 'Smart TV'],
  ['Washing machine', 'Lavadora'],
  ['Work space', 'Espacio de trabajo'],
  ['Coffee maker', 'Cafetera'],
  ['Beach', 'Cerca de la playa']
]

const equipmentLabels = (amenities) => {
  const names = new Set((Array.isArray(amenities) ? amenities : []).map((e) => (typeof e === 'string' ? e : e?.name || e?.label || '')))
  return AMENITY_LABELS.filter(([en]) => names.has(en)).map(([, es]) => es).slice(0, 8)
}

// Photos shown for a property: the list edited in the admin, else the curated set, else Smoobu's own
const effectivePhotos = (curated, edit, smoobuImages = []) => {
  if (Array.isArray(edit?.photos) && edit.photos.length) return edit.photos
  const base = curated ? [curated.image, ...(curated.gallery || [])] : smoobuImages
  return base.filter(Boolean)
}

let liveCache = { at: 0, list: null }
let lastGoodCatalogue = null
const LIVE_TTL_MS = 10 * 60 * 1000

const buildLiveProperties = async () => {
  if (liveCache.list && Date.now() - liveCache.at < LIVE_TTL_MS) return liveCache.list
  try {
    return await rebuildLiveProperties()
  } catch (err) {
    if (lastGoodCatalogue?.length) {
      console.error('Smoobu falló; se sirve el último catálogo bueno:', err.message)
      return lastGoodCatalogue
    }
    throw err
  }
}

const rebuildLiveProperties = async () => {

  const [apartments, local] = await Promise.all([fetchSmoobuApartments(), readProperties()])
  const photos = JSON.parse(await fs.readFile(photosPath, 'utf-8').catch(() => '{}'))
  const fees = await readFees()
  const edits = await loadOverrides()
  const wanted = apartments.filter((a) => !isExcluded(a.name || a.title))
  const ids = wanted.map((a) => String(a.id))

  const detailResults = await Promise.allSettled(ids.map((id) => fetchSmoobuDetail(id)))
  const rates = await fetchSmoobuRates(ids)

  const list = []
  wanted.forEach((apt, i) => {
    const id = ids[i]
    const detail = detailResults[i].status === 'fulfilled' ? detailResults[i].value : {}
    const override = local.find((p) => p.smoobuApartmentId === id)
    if (override && override.active === false) return
    const ed = edits[id] || {}
    if (ed.hidden) return

    const rooms = detail.rooms || {}
    const guests = Number(rooms.maxOccupancy) || 2
    const bedrooms = Number(rooms.bedrooms) || 1
    const bathrooms = Number(rooms.bathrooms) || 1
    const price = rates[id]?.price || Number(detail.price?.minimal) || 0
    const minNights = rates[id]?.minNights || 1
    const images = (apt.images || detail.images || []).map((img) => img.url || img).filter(Boolean)
    const hasCustomImage = override?.image && !override.image.includes('unsplash')
    const curated = photos[id]
    const shown = effectivePhotos(curated, ed, images)

    list.push({
      id: `smoobu_${id}`,
      smoobuApartmentId: id,
      name: ed.name || (override?.name && override.name !== 'Nueva propiedad' ? override.name : (apt.name || detail.name || 'Propiedad')),
      location: (detail.location?.city || override?.location || 'Playa del Carmen').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()),
      price,
      currency: detail.currency || 'MXN',
      minNights,
      cleaningFee: Number(fees[id]) || 0,
      ivaRate: IVA_RATE,
      rating: override?.rating || 0,
      reviews: override?.reviews || 0,
      guests,
      bedrooms,
      bathrooms,
      image: shown[0] || (hasCustomImage ? override.image : (override?.image || 'https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?w=1200&h=900&fit=crop')),
      gallery: shown.length ? shown.slice(1) : (override?.gallery?.length ? override.gallery : []),
      amenities: ed.amenities?.length ? ed.amenities : (override?.amenities?.length ? override.amenities : equipmentLabels(detail.amenities || detail.equipments)),
      summary: ed.summary ? ed.summary : override?.summary && !override.summary.startsWith('Propiedad administrable')
        ? override.summary
        : `${bedrooms} recámara${bedrooms === 1 ? '' : 's'}, ${bathrooms} baño${bathrooms === 1 ? '' : 's'}, hasta ${guests} huéspedes.`,
      active: true,
      featured: Boolean(override?.featured)
    })
  })

  // Without a Smoobu rate there is nothing to sell: keep it off the public site
  const sellable = list.filter((p) => p.price > 0)
  // Playa del Carmen first; Tulum and Mahahual go to the end (the sort is stable, so the rest keeps its order)
  const inPlaya = (p) => /playa/i.test(p.location)
  sellable.sort((a, b) => Number(!inPlaya(a)) - Number(!inPlaya(b)))
  liveCache = { at: Date.now(), list: sellable, total: apartments.length }
  if (sellable.length) lastGoodCatalogue = sellable
  return sellable
}

/**
 * Check availability in Smoobu
 */
const fetchSmoobuAvailability = async ({ arrivalDate, departureDate, guests, apartments = [] }) => {
  const response = await smoobuFetch('https://login.smoobu.com/booking/checkApartmentAvailability', {
    method: 'POST',
    headers: smoobuHeaders(),
    body: JSON.stringify({
      arrivalDate,
      departureDate,
      apartments,
      customerId: Number(SMOOBU_CUSTOMER_ID),
      guests: Number(guests || 1)
    })
  })
  const payload = await response.json()
  if (!response.ok) throw new Error(payload?.detail || 'No fue posible consultar disponibilidad en Smoobu.')
  return payload
}

/**
 * Create a reservation in Smoobu after successful payment
 */
const createSmoobuReservation = async ({ apartmentId, arrivalDate, departureDate, firstName, lastName, email, phone, adults, price, currency, note }) => {
  const body = {
    apartmentId: Number(apartmentId),
    arrivalDate,
    departureDate,
    firstName,
    lastName,
    email,
    phone: phone || '',
    adults: Number(adults || 1),
    channelId: 1, // 1 = direct booking
    price: Number(price),
    currency: currency || 'USD',
    notice: note || 'Reserva realizada en arvacaciones.com'
  }

  const response = await smoobuFetch('https://login.smoobu.com/api/reservations', {
    method: 'POST',
    headers: smoobuHeaders(),
    body: JSON.stringify(body)
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data?.detail || JSON.stringify(data))
  return data
}

// ─── CLIP PAYMENTS (MXN) ───────────────────────────────────────────────────────
const clipHeaders = () => ({
  Authorization: `Basic ${Buffer.from(`${CLIP_API_KEY}:${CLIP_SECRET_KEY}`).toString('base64')}`,
  'Content-Type': 'application/json'
})

// USD -> MXN: live rate cached for 6h, env fallback. Clip only charges in MXN.
let fxCache = { at: 0, rate: 0 }
const getUsdMxn = async () => {
  if (fxCache.rate && Date.now() - fxCache.at < 6 * 60 * 60 * 1000) return fxCache.rate
  const margin = Number(process.env.FX_MARGIN || 0) // e.g. 0.02 = +2%
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD')
    const body = await res.json()
    const live = Number(body?.rates?.MXN)
    if (live > 5 && live < 60) {
      fxCache = { at: Date.now(), rate: Math.round(live * (1 + margin) * 10000) / 10000 }
      return fxCache.rate
    }
  } catch (err) {
    console.error('FX error:', err.message)
  }
  const fallback = Number(process.env.USD_MXN_RATE || 0)
  if (fallback > 0) return fallback
  throw new Error('No se pudo obtener el tipo de cambio USD/MXN.')
}

const toMxn = async (amount, currency) => {
  if (String(currency || 'USD').toUpperCase() === 'MXN') return { amountMxn: Math.round(amount * 100) / 100, rate: 1 }
  const rate = await getUsdMxn()
  return { amountMxn: Math.round(amount * rate * 100) / 100, rate }
}

// Pending bookings wait here until Clip confirms the payment (also mirrored to disk, best effort)
const pendingBookings = new Map()
const store = await openPersistence({
  databaseUrl: process.env.DATABASE_URL || '',
  files: {
    'pending-bookings': pendingPath,
    'brokers-v2': path.join(path.dirname(pendingPath), 'brokers-v2.json'),
    social: path.join(path.dirname(pendingPath), 'social.json')
  }
})
const loadPending = async () => {
  // Si el archivo o el documento está dañado no se arranca: seguir lo sobrescribiría
  const saved = await store.get('pending-bookings')
  Object.entries(saved || {}).forEach(([k, v]) => pendingBookings.set(k, v))
  // La referencia y el ID de Clip deben apuntar al mismo registro
  for (const v of [...pendingBookings.values()]) {
    const main = pendingBookings.get(String(v.paymentRequestId))
    if (main) pendingBookings.set(v.bookingRef, main)
  }
}
let saving = Promise.resolve(true)
const savePending = () => {
  saving = saving.then(async () => {
    try {
      await store.set('pending-bookings', Object.fromEntries(pendingBookings))
      return true
    } catch (err) {
      console.error('[Clip] No se pudo guardar la solicitud:', err.message)
      return false
    }
  })
  return saving
}
await loadPending()
const social = await createSocial({ pendingPath, store })

// ─── BROKERS ───────────────────────────────────────────────────────────────────
// Brokers live in data/brokers.json: [{ "code": "MARIA", "name": "Maria Lopez", "rate": 0.10, "active": true }]
// A booking made through ?b=CODE is tagged in the Smoobu reservation notes, which is the source of
// truth for the commission report (so nothing is lost if the server restarts).
// Broker codes are signed, so they validate without any stored list: NAME-PERCENT-SIGNATURE,
// e.g. MARIA_LOPEZ-10-7F3A9C. Re-creating a broker with the same name and percent always gives the same
// code, so nothing breaks if the server's disk is wiped. To switch a code off, add it to the
// BROKER_REVOKED environment variable (comma separated).
const BROKER_SECRET = process.env.BROKER_SECRET || JWT_SECRET
const brokerSlug = (name) => String(name || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24)
const brokerSig = (slug, pct) => crypto.createHmac('sha256', BROKER_SECRET).update(`${slug}|${pct}`).digest('hex').slice(0, 6).toUpperCase()
const makeBrokerCode = (name, pct) => {
  const slug = brokerSlug(name)
  return `${slug}-${pct}-${brokerSig(slug, pct)}`
}
const niceName = (slug) => slug.toLowerCase().split('_').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
const revokedCodes = () => String(process.env.BROKER_REVOKED || '').toUpperCase().split(',').map((x) => x.trim()).filter(Boolean)

const parseBrokerCode = (code) => {
  const wanted = String(code || '').trim().toUpperCase()
  const m = /^([A-Z0-9_]{1,24})-(\d{1,2})-([A-F0-9]{6})$/.exec(wanted)
  if (!m || revokedCodes().includes(wanted)) return null
  const [, slug, pct, sig] = m
  if (Number(pct) < 1 || brokerSig(slug, Number(pct)) !== sig) return null
  return { code: wanted, slug, rate: Number(pct) / 100, name: niceName(slug) }
}

// Best-effort list of brokers created from the admin (names with accents, creation date).
// The disk may be wiped by a restart; that only loses the display list, never a broker's link.
const readRegistry = async () => JSON.parse(await fs.readFile(brokerRegistryPath, 'utf-8').catch(() => '[]'))
const saveRegistry = async (list) => { try { await fs.writeFile(brokerRegistryPath, JSON.stringify(list, null, 1), 'utf-8') } catch { /* ephemeral disk */ } }

const readBrokers = async () => JSON.parse(await fs.readFile(brokersPath, 'utf-8').catch(() => '[]'))
const findBroker = async (code) => {
  const signed = parseBrokerCode(code)
  if (signed) {
    const saved = (await readRegistry()).find((b) => b.code === signed.code)
    return { ...signed, name: saved?.name || signed.name }
  }
  const wanted = String(code || '').trim().toUpperCase()
  if (!wanted || revokedCodes().includes(wanted)) return null
  const legacy = (await readBrokers()).find((b) => b.active !== false && String(b.code).toUpperCase() === wanted)
  return legacy ? { code: wanted, name: legacy.name, rate: legacy.rate ?? 0.1 } : null
}
const round2 = (n) => Math.round(n * 100) / 100

// Reads every Smoobu booking tagged with a broker (notes are part of the booking list)
const fetchBrokerBookings = async () => {
  const from = '2026-01-01'
  const to = addDays(new Date().toISOString().slice(0, 10), 540)
  const rows = []
  for (let page = 1; page <= 40; page++) {
    const qs = new URLSearchParams({ from, to, showCancellation: 'false', pageSize: '100', page: String(page) })
    const res = await smoobuFetch(`https://login.smoobu.com/api/reservations?${qs}`, { headers: smoobuHeaders() })
    if (!res.ok) throw new Error(`Smoobu reservations error: ${res.status}`)
    const body = await res.json()
    for (const b of body.bookings || []) {
      if (b.type === 'cancellation') continue
      const notice = String(b.notice || '')
      const tag = notice.match(/BROKER:([A-Za-z0-9_-]+)/)
      if (!tag) continue
      rows.push({
        id: b.id,
        ref: (notice.match(/ARV-[A-Z0-9]+/) || [''])[0],
        broker: tag[1].toUpperCase(),
        property: b.apartment?.name || '',
        guest: b['guest-name'] || [b.firstname, b.lastname].filter(Boolean).join(' '),
        arrival: b.arrival,
        departure: b.departure,
        price: Number(b.price) || 0,
        commissionUsd: Number((notice.match(/COMISION_USD:([\d.]+)/) || [])[1]) || 0,
        paidOn: (notice.match(/COMISION_PAGADA:([\d-]+)/) || [])[1] || ''
      })
    }
    if (page >= (Number(body.page_count) || 1)) break
  }
  return rows
}

// ─── MESSAGES SHOWN TO GUESTS (es/en/fr/de) ────────────────────────────────────
const MESSAGES = {
  'Debes aceptar la tarifa no reembolsable para continuar.': { en: 'You must accept the non-refundable rate to continue.', fr: 'Vous devez accepter le tarif non remboursable pour continuer.', de: 'Sie müssen den nicht erstattbaren Tarif akzeptieren, um fortzufahren.' },
  'Esas fechas no están disponibles.': { en: 'Those dates are not available.', fr: 'Ces dates ne sont pas disponibles.', de: 'Diese Daten sind nicht verfügbar.' },
  'La fecha de salida debe ser posterior a la de llegada.': { en: 'The check-out date must be after the check-in date.', fr: "La date de départ doit être postérieure à la date d'arrivée.", de: 'Das Abreisedatum muss nach dem Anreisedatum liegen.' },
  'No pudimos confirmar la disponibilidad. Intenta de nuevo.': { en: "We couldn't confirm availability. Please try again.", fr: "Nous n'avons pas pu confirmer la disponibilité. Veuillez réessayer.", de: 'Wir konnten die Verfügbarkeit nicht bestätigen. Bitte versuchen Sie es erneut.' },
  'No pudimos guardar el mensaje. Escríbenos por WhatsApp.': { en: "We couldn't save your message. Please write to us on WhatsApp.", fr: "Impossible d'enregistrer votre message. Écrivez-nous sur WhatsApp.", de: 'Ihre Nachricht konnte nicht gespeichert werden. Bitte schreiben Sie uns per WhatsApp.' },
  'No pudimos iniciar el pago con Clip. Intenta de nuevo.': { en: "We couldn't start the payment. Please try again.", fr: 'Impossible de lancer le paiement. Veuillez réessayer.', de: 'Die Zahlung konnte nicht gestartet werden. Bitte versuchen Sie es erneut.' },
  'Faltan campos requeridos para la reserva.': { en: 'Some required booking fields are missing.', fr: 'Des champs obligatoires de la réservation sont manquants.', de: 'Erforderliche Buchungsfelder fehlen.' },
  'arrivalDate y departureDate son obligatorios.': { en: 'Check-in and check-out dates are required.', fr: "Les dates d'arrivée et de départ sont obligatoires.", de: 'An- und Abreisedatum sind erforderlich.' },
  'No pudimos calcular la cotización.': { en: "We couldn't calculate the quote.", fr: 'Impossible de calculer le devis.', de: 'Das Angebot konnte nicht berechnet werden.' },
  'Faltan datos para cotizar.': { en: 'Some details are missing to quote.', fr: 'Des informations manquent pour établir le devis.', de: 'Für das Angebot fehlen Angaben.' }
}
const langOf = (req) => {
  const l = String(req.headers['x-lang'] || '').toLowerCase()
  return ['en', 'fr', 'de'].includes(l) ? l : 'es'
}
const tr = (req, text) => {
  const l = langOf(req)
  if (l === 'es') return text
  const min = /^La estancia mínima para esas fechas es de (\d+) noches\.$/.exec(text)
  if (min) {
    return { en: `The minimum stay for those dates is ${min[1]} nights.`, fr: `Le séjour minimum pour ces dates est de ${min[1]} nuits.`, de: `Der Mindestaufenthalt für diese Daten beträgt ${min[1]} Nächte.` }[l]
  }
  return MESSAGES[text]?.[l] || text
}

// ─── ROUTES ────────────────────────────────────────────────────────────────────

app.get('/api/health', (_, res) => {
  res.json({
    ok: true,
    service: 'AR Vacaciones API',
    smoobu: useMock ? 'mock' : 'live',
    clip: clipEnabled ? 'configured' : 'not configured',
    pendingStorage: store.kind === 'postgres' ? 'postgres' : (process.env.PENDING_PATH ? 'persistent' : 'temporary'),
    brokerPortal: brokerPortal.enabled() ? 'on' : 'off',
    stripe: stripe ? 'configured' : 'not configured'
  })
})

// Auth
app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body || {}
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD || email !== ADMIN_EMAIL || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ message: 'Credenciales inválidas.' })
  }
  const token = jwt.sign({ email, role: 'admin' }, JWT_SECRET, { expiresIn: '12h' })
  res.json({ token })
})

// ── Public: list active properties (merged with Smoobu data if available) ──────
app.get('/api/properties', async (_, res) => {
  try {
    const local = await readProperties()
    const active = local.filter((p) => p.active)

    if (useMock) {
      return res.json({ properties: active, source: 'local' })
    }

    try {
      const properties = await buildLiveProperties()
      return res.json({ properties, source: 'smoobu', total: liveCache.total || properties.length })
    } catch (smoobuErr) {
      console.error('Smoobu fetch error, falling back to local:', smoobuErr.message)
      const fallback = active.filter((p) => p.smoobuApartmentId && p.price > 0 && !isExcluded(p.name))
      return res.json({ properties: fallback, source: 'local_fallback' })
    }
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Error al cargar propiedades.' })
  }
})

// Admin: all properties
app.get('/api/properties/admin', requireAuth, async (_, res) => {
  const properties = await readProperties()
  res.json({ properties })
})

// Admin: sync Smoobu apartments (import / update from Smoobu)
app.post('/api/smoobu/sync', requireAuth, async (_, res) => {
  if (useMock) return res.json({ ok: true, message: 'Modo demo — no hay Smoobu configurado.', added: 0, updated: 0 })

  try {
    const smoobuApts = await fetchSmoobuApartments()
    const local = await readProperties()

    let added = 0
    let updated = 0

    for (const apt of smoobuApts) {
      if (isExcluded(apt.name || apt.title)) continue
      const smoobuId = String(apt.id)
      const existing = local.find((p) => p.smoobuApartmentId === smoobuId)

      const smoobuImages = (apt.images || []).map((img) => img.url || img).filter(Boolean)

      if (existing) {
        // Update Smoobu-sourced fields only (don't overwrite admin overrides)
        if (!existing.image || existing.image.includes('unsplash')) {
          existing.image = smoobuImages[0] || existing.image
        }
        if (!existing.gallery?.length) {
          existing.gallery = smoobuImages.slice(1)
        }
        updated++
      } else {
        // Create new property from Smoobu
        local.push({
          id: `smoobu_${smoobuId}`,
          smoobuApartmentId: smoobuId,
          name: apt.name || apt.title || 'Propiedad',
          location: apt.location || apt.city || 'Playa del Carmen',
          price: apt.price || apt.defaultPrice || 0,
          rating: 0,
          reviews: 0,
          guests: apt.maxPersons || apt.persons || 1,
          bedrooms: apt.bedrooms || 1,
          bathrooms: apt.bathrooms || 1,
          image: smoobuImages[0] || 'https://images.unsplash.com/photo-1505693416388-ac5ce068fe85?w=1200&h=900&fit=crop',
          gallery: smoobuImages.slice(1),
          amenities: [],
          summary: apt.description || '',
          active: true,
          featured: false
        })
        added++
      }
    }

    await writeProperties(local)
    res.json({ ok: true, added, updated, total: smoobuApts.length })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: err.message })
  }
})

// Admin: list Smoobu apartments (for mapping in admin panel)
app.get('/api/smoobu/apartments', requireAuth, async (_, res) => {
  if (useMock) {
    return res.json({ apartments: [{ id: '999001', name: 'Demo Apartment (Smoobu Mock)' }] })
  }
  try {
    const apts = await fetchSmoobuApartments()
    res.json({ apartments: apts.filter((a) => !isExcluded(a.name || a.title)).map((a) => ({ id: String(a.id), name: a.name || a.title || String(a.id) })) })
  } catch (err) {
    res.status(500).json({ message: err.message })
  }
})

// Programa de brokers nuevo: apagado salvo BROKER_PORTAL=on
const brokerPortal = await createBrokerPortal({
  enabled: process.env.BROKER_PORTAL === 'on',
  load: () => store.get('brokers-v2'),
  save: (value) => store.set('brokers-v2', value),
  jwtSecret: JWT_SECRET,
  requireAdmin: requireAuth,
  getBookings: () => [...pendingBookings.entries()].filter(([key, v]) => key === String(v.paymentRequestId)).map(([, v]) => v),
  quote: (args) => computeQuote(args),
  toMxn: (amount, currency) => toMxn(amount, currency),
  siteUrl: SITE_URL,
  mail: { apiKey: process.env.RESEND_API_KEY || '', from: process.env.MAIL_FROM || '' }
})
app.use('/api', brokerPortal.router)

// Admin: what the public site shows today (live from Smoobu) and why anything is hidden
app.get('/api/admin/catalog', requireAuth, async (req, res) => {
  try {
    if (req.query.refresh) liveCache = { at: 0, list: null }
    const [apartments, live, photos, fees, edits] = await Promise.all([
      fetchSmoobuApartments(),
      buildLiveProperties(),
      fs.readFile(photosPath, 'utf-8').then(JSON.parse).catch(() => ({})),
      readFees(),
      loadOverrides()
    ])
    const items = apartments.map((a) => {
      const id = String(a.id)
      const name = a.name || a.title || id
      const p = live.find((x) => x.smoobuApartmentId === id)
      let reason = ''
      if (!p) reason = edits[id]?.hidden ? 'Oculta desde el admin' : isExcluded(name) ? 'Excluida a propósito (no se publica)' : 'Sin tarifa cargada en Smoobu'
      const shown = effectivePhotos(photos[id], edits[id])
      return {
        id,
        name: edits[id]?.name || name,
        published: Boolean(p),
        reason,
        price: p?.price || 0,
        currency: p?.currency || '',
        minNights: p?.minNights || 0,
        cleaningFee: p ? Number(fees[id]) || 0 : Number(fees[id]) || 0,
        guests: p?.guests || 0,
        bedrooms: p?.bedrooms || 0,
        photos: shown.length,
        image: shown[0] || ''
      }
    })
    items.sort((x, y) => Number(y.published) - Number(x.published) || x.name.localeCompare(y.name))
    res.json({ items, published: items.filter((i) => i.published).length })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: err.message })
  }
})

// ── Admin: edit one property (photos, text, cleaning fee, visibility) ─────────
const needsStore = (err, res) => {
  if (err.message === 'NO_TOKEN') {
    res.status(503).json({ message: 'Falta conectar el guardado: agrega GITHUB_TOKEN en las variables de Render (te explico cómo).' })
    return true
  }
  return false
}

const propertyForEdit = async (id) => {
  const [detail, photos, edits, fees, local] = await Promise.all([
    fetchSmoobuDetail(id),
    fs.readFile(photosPath, 'utf-8').then(JSON.parse).catch(() => ({})),
    loadOverrides(),
    readFees(),
    readProperties()
  ])
  const ed = edits[id] || {}
  const rooms = detail.rooms || {}
  const bedrooms = Number(rooms.bedrooms) || 1
  const bathrooms = Number(rooms.bathrooms) || 1
  const guests = Number(rooms.maxOccupancy) || 2
  const legacy = local.find((p) => p.smoobuApartmentId === id)
  const defaultSummary = `${bedrooms} recámara${bedrooms === 1 ? '' : 's'}, ${bathrooms} baño${bathrooms === 1 ? '' : 's'}, hasta ${guests} huéspedes.`
  return {
    id,
    smoobuName: detail.name || '',
    name: ed.name || detail.name || '',
    summary: ed.summary || (legacy?.summary && !legacy.summary.startsWith('Propiedad administrable') ? legacy.summary : defaultSummary),
    amenities: ed.amenities?.length ? ed.amenities : equipmentLabels(detail.amenities || detail.equipments),
    cleaningFee: Number(fees[id]) || 0,
    hidden: Boolean(ed.hidden),
    photos: effectivePhotos(photos[id], ed),
    storeReady: storeEnabled()
  }
}

app.get('/api/admin/property/:id', requireAuth, async (req, res) => {
  try {
    res.json(await propertyForEdit(String(req.params.id)))
  } catch (err) {
    res.status(500).json({ message: err.message })
  }
})

app.post('/api/admin/property/:id', requireAuth, async (req, res) => {
  const id = String(req.params.id)
  const body = req.body || {}
  const clean = {}
  if (typeof body.name === 'string') clean.name = body.name.trim().slice(0, 120)
  if (typeof body.summary === 'string') clean.summary = body.summary.trim().slice(0, 1500)
  if (Array.isArray(body.amenities)) clean.amenities = body.amenities.map((x) => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 30)
  if (body.cleaningFee !== undefined && body.cleaningFee !== '') clean.cleaningFee = Math.max(0, Math.min(5000, Number(body.cleaningFee) || 0))
  if (body.hidden !== undefined) clean.hidden = Boolean(body.hidden)
  if (Array.isArray(body.photos)) {
    clean.photos = body.photos.map((u) => String(u)).filter((u) => /^https:\/\/.{5,480}$/.test(u)).slice(0, 60)
  }
  try {
    await saveOverrides((all) => {
      const cur = all[id] || {}
      const next = { ...cur, ...clean }
      // empty text falls back to the default instead of storing blanks
      if (clean.name === '') delete next.name
      if (clean.summary === '') delete next.summary
      if (clean.amenities && !clean.amenities.length) delete next.amenities
      all[id] = next
      return all
    }, `admin: editar propiedad ${id}`)
    liveCache = { at: 0, list: null }
    res.json({ ok: true, property: await propertyForEdit(id) })
  } catch (err) {
    if (needsStore(err, res)) return
    console.error(err)
    res.status(500).json({ message: err.message })
  }
})

app.post('/api/admin/property/:id/photo', requireAuth, async (req, res) => {
  const id = String(req.params.id)
  try {
    const raw = String(req.body?.data || '').replace(/^data:image\/\w+;base64,/, '')
    const buffer = Buffer.from(raw, 'base64')
    if (buffer.length < 1000) return res.status(400).json({ message: 'La imagen está vacía o dañada.' })
    if (buffer.length > 6 * 1024 * 1024) return res.status(400).json({ message: 'La imagen pesa más de 6 MB.' })
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8
    const isPng = buffer[0] === 0x89 && buffer[1] === 0x50
    if (!isJpeg && !isPng) return res.status(400).json({ message: 'Solo se aceptan fotos JPG o PNG.' })

    const filePath = `fotos/${id}/${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}.${isPng ? 'png' : 'jpg'}`
    const url = await uploadImage(filePath, buffer, `admin: foto de propiedad ${id}`)

    const current = (await propertyForEdit(id)).photos
    await saveOverrides((all) => {
      const cur = all[id] || {}
      all[id] = { ...cur, photos: [...(cur.photos?.length ? cur.photos : current), url] }
      return all
    }, `admin: agregar foto a ${id}`)
    liveCache = { at: 0, list: null }
    res.json({ ok: true, url, photos: (await propertyForEdit(id)).photos })
  } catch (err) {
    if (needsStore(err, res)) return
    console.error(err)
    res.status(500).json({ message: err.message })
  }
})

// Admin: brokers + their commission report built from Smoobu
app.get('/api/admin/brokers', requireAuth, async (_, res) => {
  const registry = await readRegistry()
  const legacy = (await readBrokers()).map((b) => ({ code: String(b.code).toUpperCase(), name: b.name, rate: b.rate ?? 0.1 }))
  const brokers = [...registry, ...legacy.filter((l) => !registry.some((r) => r.code === l.code))]
  res.json({ brokers: brokers.map((b) => ({ code: b.code, name: b.name, rate: b.rate, active: !revokedCodes().includes(b.code) })), siteUrl: SITE_URL })
})

app.post('/api/admin/brokers', requireAuth, legacyClosed)

app.get('/api/admin/brokers/report', requireAuth, async (_, res) => {
  try {
    const today = new Date().toISOString().slice(0, 10)
    const rows = (await fetchBrokerBookings()).map((r) => ({
      ...r,
      status: r.paidOn ? 'pagada' : r.departure <= today ? 'por_pagar' : 'pendiente'
    }))
    rows.sort((a, b) => (b.arrival || '').localeCompare(a.arrival || ''))
    const totals = {}
    for (const r of rows) {
      const t = totals[r.broker] || (totals[r.broker] = { porPagar: 0, pendiente: 0, pagada: 0 })
      if (r.status === 'por_pagar') t.porPagar = round2(t.porPagar + r.commissionUsd)
      else if (r.status === 'pendiente') t.pendiente = round2(t.pendiente + r.commissionUsd)
      else t.pagada = round2(t.pagada + r.commissionUsd)
    }
    const seen = [...new Set(rows.map((r) => r.broker))]
    const brokers = seen.map((code) => {
      const parsed = parseBrokerCode(code)
      return { code, name: parsed?.name || code, rate: parsed?.rate ?? 0.1 }
    })
    res.json({ rows, totals, brokers })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: err.message })
  }
})

app.post('/api/admin/brokers/pay', requireAuth, legacyClosed)

// CRUD properties
app.post('/api/properties', requireAuth, async (req, res) => {
  const properties = await readProperties()
  const newProperty = normalizeProperty(req.body)
  properties.unshift(newProperty)
  await writeProperties(properties)
  res.status(201).json({ property: newProperty })
})

app.put('/api/properties/:id', requireAuth, async (req, res) => {
  const properties = await readProperties()
  const index = properties.findIndex((item) => item.id === req.params.id)
  if (index === -1) return res.status(404).json({ message: 'Propiedad no encontrada.' })
  const updated = normalizeProperty(req.body, properties[index].id)
  properties[index] = updated
  await writeProperties(properties)
  res.json({ property: updated })
})

app.delete('/api/properties/:id', requireAuth, async (req, res) => {
  const properties = await readProperties()
  const next = properties.filter((item) => item.id !== req.params.id)
  if (next.length === properties.length) return res.status(404).json({ message: 'Propiedad no encontrada.' })
  await writeProperties(next)
  res.json({ ok: true })
})

// Integration status
app.get('/api/integration/smoobu/status', (_, res) => {
  res.json({
    connected: !useMock,
    mode: useMock ? 'mock' : 'live',
    message: useMock
      ? 'Modo demo. El sitio funciona y la integración queda lista para activar credenciales.'
      : 'Conexión activa con Smoobu.'
  })
})

// Availability search (Smoobu daily rates: availability + minimum stay per season)
app.post('/api/search/availability', async (req, res) => {
  try {
    const { arrivalDate, departureDate, guests } = req.body || {}
    if (!arrivalDate || !departureDate) {
      return res.status(400).json({ message: tr(req, 'arrivalDate y departureDate son obligatorios.') })
    }

    if (useMock) {
      const properties = (await readProperties()).filter((p) => p.active)
      const availableProperties = properties
        .filter((_, index) => index % 4 !== 3)
        .map((p) => ({ id: p.id, price: p.price + Number(guests || 1) * 10 }))
      return res.json({ source: 'demo', availableProperties })
    }

    const properties = (await buildLiveProperties()).filter((p) => p.guests >= Number(guests || 1))
    let allBookings
    try {
      allBookings = await fetchSmoobuBookings({ from: arrivalDate, to: departureDate })
    } catch (err) {
      console.error('Bookings check failed:', err.message)
      return res.status(502).json({ message: tr(req, 'No pudimos confirmar la disponibilidad. Intenta de nuevo.') })
    }
    const quotes = await Promise.all(properties.map(async (p) => {
      const mine = allBookings.filter((b) => String(b.apartment?.id) === p.smoobuApartmentId)
      try { return [p, await computeQuote({ smoobuApartmentId: p.smoobuApartmentId, arrivalDate, departureDate, bookings: mine })] } catch { return [p, { ok: false }] }
    }))
    const availableProperties = quotes
      .filter(([, q]) => q.ok)
      .map(([p, q]) => ({
        id: p.id,
        smoobuApartmentId: p.smoobuApartmentId,
        price: q.nightlyAvg,
        currency: p.currency,
        minNights: q.minNights,
        total: q.total,
        discountRate: q.discountRate
      }))
    res.json({ source: 'smoobu', availableProperties })
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: err.message })
  }
})

// Price quote for one stay (nightly rates + cleaning + 16% IVA)
app.post('/api/quote', async (req, res) => {
  try {
    const { smoobuApartmentId, arrivalDate, departureDate } = req.body || {}
    if (!smoobuApartmentId || !arrivalDate || !departureDate) {
      return res.status(400).json({ ok: false, message: tr(req, 'Faltan datos para cotizar.') })
    }
    const known = (await buildLiveProperties()).find((p) => p.smoobuApartmentId === String(smoobuApartmentId))
    if (!known) return res.status(404).json({ ok: false, message: 'Propiedad no encontrada.' })
    const quote = await computeQuote({ smoobuApartmentId, arrivalDate, departureDate })
    const out = { ...quote, currency: known.currency }
    if (out.message) out.message = tr(req, out.message)
    if (quote.ok && clipEnabled) {
      try {
        const { amountMxn, rate } = await toMxn(quote.total, known.currency)
        out.totalMxn = amountMxn
        out.fxRate = rate
      } catch { /* quote still valid without the MXN preview */ }
    }
    res.json(out)
  } catch (err) {
    console.error(err)
    res.status(500).json({ ok: false, message: tr(req, 'No pudimos calcular la cotización.') })
  }
})

// Admin: raw Smoobu data for one apartment (rates + bookings) to compare against the Smoobu calendar
app.get('/api/smoobu/debug/:id', requireAuth, async (req, res) => {
  try {
    const id = String(req.params.id)
    const today = new Date().toISOString().slice(0, 10)
    const from = String(req.query.from || today)
    const to = String(req.query.to || addDays(from, 5))
    const [detail, range, resv] = await Promise.all([
      fetchSmoobuDetail(id),
      fetchSmoobuRatesRange([id], from, to),
      smoobuFetch(`https://login.smoobu.com/api/reservations?apartmentId=${id}&from=${from}&to=${to}&showCancellation=false&pageSize=100`, { headers: smoobuHeaders() }).then((r) => r.json()).catch((e) => ({ error: e.message }))
    ])
    const bookings = (resv.bookings || []).map((b) => ({ id: b.id, type: b.type, arrival: b.arrival, departure: b.departure, channel: b.channel?.name, apt: b.apartment?.id, hasNotice: 'notice' in b, notice: String(b.notice || '').slice(0, 120), guest: b['guest-name'] }))
    res.json({ detailName: detail.name, rates: range[id], bookings, bookingsRaw: resv.error ? resv : undefined })
  } catch (err) {
    res.status(500).json({ message: err.message })
  }
})

// ── Stripe: create checkout session ───────────────────────────────────────────
app.post('/api/bookings/checkout', async (req, res) => {
  try {
    const {
      propertyId,
      smoobuApartmentId,
      arrivalDate,
      departureDate,
      guests,
      firstName,
      lastName,
      email,
      phone,
      totalPrice,
      currency,
      propertyName,
      brokerCode,
      acceptNonRefundable,
      origin
    } = req.body || {}

    if (!propertyId || !arrivalDate || !departureDate || !email) {
      return res.status(400).json({ message: tr(req, 'Faltan campos requeridos para la reserva.') })
    }

    if (acceptNonRefundable !== true) {
      return res.status(400).json({ message: tr(req, 'Debes aceptar la tarifa no reembolsable para continuar.') })
    }

    // Never trust the browser's total: re-price the stay from Smoobu rates
    const known = !useMock && smoobuApartmentId
      ? await computeQuote({ smoobuApartmentId, arrivalDate, departureDate })
      : null
    if (known && !known.ok) return res.status(409).json({ message: tr(req, known.message) })
    const chargeTotal = known?.ok ? known.total : totalPrice

    // Clip: redirected checkout in MXN, booking is confirmed by the webhook
    if (clipEnabled) {
      const bookingRef = `ARV-${crypto.randomBytes(8).toString('hex').toUpperCase()}` // corta y sin datos
      const currencyCode = (known?.ok ? (await buildLiveProperties()).find((p) => p.smoobuApartmentId === String(smoobuApartmentId))?.currency : null) || currency || 'USD'
      const { amountMxn, rate } = await toMxn(chargeTotal, currencyCode)
      const successParams = new URLSearchParams({ ref: bookingRef, property: propertyName || '', arrival: arrivalDate, departure: departureDate })

      const clipResp = await fetch('https://api.payclip.com/v2/checkout', {
        method: 'POST',
        headers: clipHeaders(),
        body: JSON.stringify({
          amount: amountMxn,
          currency: 'MXN',
          purchase_description: `${propertyName || 'Reserva'} · ${arrivalDate} a ${departureDate}`.slice(0, 250),
          redirection_url: {
            success: `${SITE_URL}/#/booking/success?${successParams.toString()}`,
            error: `${SITE_URL}/#/?pago=error`,
            default: `${SITE_URL}/#/`
          },
          webhook_url: `${API_PUBLIC_URL}/api/clip/webhook`,
          metadata: { me_reference_id: bookingRef, external_reference: bookingRef }
        })
      })
      const clipData = await clipResp.json().catch(() => ({}))
      if (!clipResp.ok || !clipData.payment_request_url) {
        console.error('[Clip] checkout error:', clipResp.status, JSON.stringify(clipData).slice(0, 400))
        return res.status(502).json({ message: tr(req, 'No pudimos iniciar el pago con Clip. Intenta de nuevo.') })
      }

      const pending = {
        bookingRef,
        paymentRequestId: clipData.payment_request_id,
        smoobuApartmentId: String(smoobuApartmentId || ''),
        propertyName,
        arrivalDate,
        departureDate,
        guests,
        firstName,
        lastName,
        email,
        phone,
        totalUsd: chargeTotal,
        currency: currencyCode,
        amountMxn,
        fxRate: rate,
        // Condiciones aceptadas y base de comisión (hospedaje, sin limpieza ni IVA), congeladas aquí
        terms: { version: 'NR-72H-2026-12', acceptedAt: new Date().toISOString() },
        ...(known?.ok ? { lodgingUsd: known.lodging, lodgingMxnCents: Math.round(known.lodging * rate * 100) } : {}),
        ...(brokerCode ? { brokerCodeRaw: String(brokerCode).slice(0, 40) } : {}),
        ...(known?.ok ? brokerPortal.attribute(brokerCode, { email, phone }) : {}),
        ...(cleanOrigin(origin) ? { origin } : {}),
        paid: false,
        createdAt: new Date().toISOString()
      }
      pendingBookings.set(bookingRef, pending)
      if (clipData.payment_request_id) pendingBookings.set(String(clipData.payment_request_id), pending)
      // Sin solicitud guardada no se envía al huésped a pagar
      if (!(await savePending())) return res.status(502).json({ message: tr(req, 'No pudimos iniciar el pago con Clip. Intenta de nuevo.') })
      social.count(origin, 'reserva_iniciada')
      console.log(`[Clip] Pago creado ${bookingRef} — ${propertyName} ${arrivalDate}→${departureDate} $${amountMxn} MXN`)
      return res.json({ url: clipData.payment_request_url, bookingRef, mode: 'clip' })
    }

    // Mock mode: return a fake session URL for testing
    if (!stripe) {
      const mockUrl = `${CLIENT_ORIGIN}/#/booking/success?mock=1&property=${encodeURIComponent(propertyName || propertyId)}&arrival=${arrivalDate}&departure=${departureDate}&email=${encodeURIComponent(email)}`
      return res.json({ url: mockUrl, mode: 'mock' })
    }

    const nights = Math.round((new Date(departureDate) - new Date(arrivalDate)) / (1000 * 60 * 60 * 24))
    const pricePerNight = Math.round((totalPrice || 100) * 100) // cents
    const totalCents = pricePerNight * nights || pricePerNight // if totalPrice is total already

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      customer_email: email,
      line_items: [
        {
          price_data: {
            currency: (currency || 'usd').toLowerCase(),
            product_data: {
              name: `${propertyName || 'Propiedad'} — ${nights} noche${nights !== 1 ? 's' : ''}`,
              description: `Llegada: ${arrivalDate} | Salida: ${departureDate} | Huéspedes: ${guests || 1}`
            },
            unit_amount: Math.round((chargeTotal || 100) * 100) // total in dollars incl. cleaning and IVA
          },
          quantity: 1
        }
      ],
      success_url: `${CLIENT_ORIGIN}/#/booking/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${CLIENT_ORIGIN}/#/`,
      metadata: {
        propertyId,
        smoobuApartmentId: String(smoobuApartmentId || ''),
        arrivalDate,
        departureDate,
        firstName: firstName || '',
        lastName: lastName || '',
        email,
        phone: phone || '',
        adults: String(guests || 1),
        totalPrice: String(chargeTotal || 0),
        currency: currency || 'USD'
      }
    })

    res.json({ url: session.url, sessionId: session.id })
  } catch (err) {
    console.error('Stripe checkout error:', err)
    res.status(500).json({ message: err.message })
  }
})

// ── Clip: webhook (payment confirmed → create Smoobu reservation) ─────────────
const clipConfirm = createClipConfirm({
  getStatus: async (id) => {
    const res = await fetch(`https://api.payclip.com/v2/checkout/${id}`, { headers: clipHeaders() })
    if (!res.ok) throw new Error(`Clip status ${res.status}`)
    return res.json()
  },
  getPending: (id, ref) => pendingBookings.get(id) || (ref ? pendingBookings.get(ref) : null),
  save: savePending,
  findReservation: async (pending) => {
    if (useMock) return null
    for (let page = 1; page <= 20; page++) {
      const qs = new URLSearchParams({ apartmentId: pending.smoobuApartmentId, from: pending.arrivalDate, to: pending.departureDate, showCancellation: 'true', pageSize: '100', page: String(page) })
      const res = await smoobuFetch(`https://login.smoobu.com/api/reservations?${qs}`, { headers: smoobuHeaders() })
      if (!res.ok) throw new Error(`Smoobu reservations error: ${res.status}`)
      const data = await res.json()
      const found = (data.bookings || []).find((r) => String(r.notice || '').includes(pending.bookingRef))
      if (found) return found
      if (page >= (Number(data.page_count) || 1)) break
    }
    return null
  },
  isAvailable: async (pending) => {
    if (useMock) return true
    if (!pending.smoobuApartmentId) return false
    const busy = await fetchSmoobuBookings({ from: pending.arrivalDate, to: pending.departureDate, apartmentId: pending.smoobuApartmentId })
    return !busy.some((b) => overlapsStay(b, pending.arrivalDate, pending.departureDate))
  },
  createReservation: async (pending) => {
    if (useMock) return { id: 'demo' }
    return createSmoobuReservation({
      apartmentId: pending.smoobuApartmentId,
      arrivalDate: pending.arrivalDate,
      departureDate: pending.departureDate,
      firstName: pending.firstName || 'Guest',
      lastName: pending.lastName || '',
      email: pending.email,
      phone: pending.phone,
      adults: pending.guests,
      price: pending.totalUsd,
      currency: pending.currency,
      note: `Reserva web arvacaciones.site · Pago Clip ${pending.bookingRef} · $${pending.amountMxn} MXN (TC ${pending.fxRate})${pending.receipt ? ` · Recibo ${pending.receipt}` : ''}`
    })
  }
})

// Conciliación: cobros web y su estado (sin datos de contacto en la lista salvo el nombre)
app.get('/api/admin/pagos', requireAuth, (_, res) => {
  const rows = [...pendingBookings.entries()]
    .filter(([key, v]) => key === String(v.paymentRequestId))
    .map(([, v]) => ({
      id: v.paymentRequestId, ref: v.bookingRef, property: v.propertyName, arrival: v.arrivalDate, departure: v.departureDate,
      guest: `${v.firstName || ''} ${v.lastName || ''}`.trim(), amountMxn: v.amountMxn, createdAt: v.createdAt, receipt: v.receipt || '', broker: v.brokerCode || '',
      state: v.paid ? 'reservada' : v.review ? 'revisar' : 'sin_pago', reason: v.review || ''
    }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  res.json({ storage: process.env.PENDING_PATH ? 'persistent' : 'temporary', rows })
})

// Vuelve a preguntar a Clip por un cobro (por si el aviso no llegó)
app.post('/api/admin/pagos/:id/revisar', requireAuth, async (req, res) => {
  if (!clipEnabled) return res.status(409).json({ message: 'Clip no está configurado.' })
  const id = req.params.id
  const pending = pendingBookings.get(id)
  if (!pending) return res.status(404).json({ message: 'Cobro no encontrado.' })
  // Comprueba, aun sin pago, que Clip devuelva los datos con los que se verificará
  let check = null
  try {
    const answer = await fetch(`https://api.payclip.com/v2/checkout/${encodeURIComponent(id)}`, { headers: clipHeaders() })
    if (!answer.ok) throw new Error(`Clip status ${answer.status}`)
    const status = await answer.json()
    check = { estado: status.status || '', problemas: checkPayment({ ...status, status: 'CHECKOUT_COMPLETED' }, pending).problems }
  } catch (err) {
    console.error('[Clip] revisión:', err.message)
    return res.status(502).json({ message: 'No se pudo consultar Clip.' })
  }
  const code = await clipConfirm({ id })
  return res.status(code === 200 ? 200 : 502).json({ ok: code === 200, ...check })
})

app.post('/api/clip/webhook', async (req, res) => {
  if (!clipEnabled) return res.json({ received: true })
  const code = await clipConfirm(req.body)
  return res.status(code).json({ received: code === 200 })
})

// ── Stripe: webhook (payment confirmed → create Smoobu reservation) ────────────
app.post('/api/stripe/webhook', async (req, res) => {
  let event

  if (STRIPE_WEBHOOK_SECRET && stripe) {
    const sig = req.headers['stripe-signature']
    try {
      event = stripe.webhooks.constructEvent(req.body, sig, STRIPE_WEBHOOK_SECRET)
    } catch (err) {
      console.error('Webhook signature error:', err.message)
      return res.status(400).send(`Webhook Error: ${err.message}`)
    }
  } else {
    // No webhook secret configured — parse body directly (development only)
    try {
      event = JSON.parse(req.body)
    } catch {
      return res.status(400).send('Invalid JSON')
    }
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object
    const meta = session.metadata || {}

    console.log(`[Stripe] Payment confirmed — session ${session.id}`)

    if (!useMock && meta.smoobuApartmentId && meta.arrivalDate) {
      try {
        const reservation = await createSmoobuReservation({
          apartmentId: meta.smoobuApartmentId,
          arrivalDate: meta.arrivalDate,
          departureDate: meta.departureDate,
          firstName: meta.firstName || 'Guest',
          lastName: meta.lastName || '',
          email: meta.email,
          phone: meta.phone,
          adults: meta.adults,
          price: meta.totalPrice,
          currency: meta.currency
        })
        console.log(`[Stripe] Smoobu reservation created: ${reservation.id}`)
      } catch (err) {
        console.error('[Stripe] Failed to create Smoobu reservation:', err.message)
      }
    }
  }

  res.json({ received: true })
})

// Contact
app.post('/api/contact', async (req, res) => {
  try {
    await social.addLead(req.body || {})
    res.status(201).json({ ok: true })
  } catch (err) {
    console.error('[Contacto]', err.message) // nunca se registra el contenido del mensaje
    res.status(err.status || 500).json({ message: tr(req, 'No pudimos guardar el mensaje. Escríbenos por WhatsApp.') })
  }
})

app.post('/api/track', (req, res) => {
  social.count(req.body?.r, req.body?.e)
  res.status(204).end()
})

app.get('/api/admin/social', requireAuth, (_, res) => {
  res.json(social.report([...pendingBookings.entries()].filter(([key, v]) => key === String(v.paymentRequestId)).map(([, v]) => v)))
})

// Global error handler
app.use((error, _req, res, _next) => {
  console.error(error)
  res.status(500).json({ message: error.message || 'Error interno del servidor.' })
})

app.listen(PORT, () => {
  console.log(`AR Vacaciones API corriendo en http://localhost:${PORT}`)
  console.log(`  Smoobu: ${useMock ? 'MODO DEMO' : 'LIVE'}`)
  console.log(`  Stripe: ${stripe ? 'CONFIGURADO' : 'NO CONFIGURADO (modo demo)'}`)
})
