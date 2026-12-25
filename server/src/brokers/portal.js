// Programa de brokers (etapa 2): alta, acceso, atribución y revisión. No paga ni autoriza pagos.
import { Router } from 'express'
import jwt from 'jsonwebtoken'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { writeFile, rename } from 'node:fs/promises'
import { monthlyReport, monthOf, nightsBetween } from './commission.js'

export const BROKER_TERMS = 'BR-2026-12'
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const random = (n) => Array.from({ length: n }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('')
const hashKey = (key, salt) => crypto.scryptSync(String(key), salt, 32).toString('hex')
const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10)
const arrivalInstant = (date) => Date.parse(`${date}T15:00:00-05:00`)

export const createBrokerPortal = ({ enabled, file, jwtSecret, requireAdmin, getBookings, quote, toMxn, siteUrl, now = () => new Date(), log = console }) => {
  let data = { brokers: [], notes: {} }
  let broken = false
  try {
    data = { ...data, ...JSON.parse(readFileSync(file, 'utf-8')) }
  } catch (err) {
    // Un archivo dañado apaga el programa, pero no tumba el cobro ni se sobrescribe
    if (err.code !== 'ENOENT') { broken = true; log.error('[Brokers] archivo ilegible, programa apagado:', err.message) }
  }
  const on = () => enabled && !broken

  let saving = Promise.resolve()
  const save = () => {
    const next = saving.then(async () => {
      await writeFile(`${file}.tmp`, JSON.stringify(data), { encoding: 'utf-8', mode: 0o600 })
      await rename(`${file}.tmp`, file)
    })
    saving = next.catch(() => {})
    return next
  }

  const byCode = (code) => data.brokers.find((b) => b.code === String(code || '').trim().toUpperCase())
  const usable = (b) => Boolean(b && b.active && b.termsAcceptedAt)
  const link = (b) => `${siteUrl}/?b=${b.code}`
  const publicBroker = (b) => ({ id: b.id, code: b.code, name: b.name, role: b.role, active: b.active, email: b.email, phone: b.phone, termsAcceptedAt: b.termsAcceptedAt || null, link: link(b) })
  const report = (month) => monthlyReport({ bookings: getBookings(), brokers: data.brokers, notes: data.notes, month: month || monthOf(now().toISOString()), today: now() })
  const validMonth = (m) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m || '') ? m : undefined)

  const attribute = (code, buyer = {}) => {
    const b = on() ? byCode(code) : null
    if (!usable(b)) return {}
    const selfBooking = Boolean(
      (b.email && String(buyer.email || '').trim().toLowerCase() === b.email) ||
      (digits(b.phone).length === 10 && digits(buyer.phone) === digits(b.phone)))
    return { brokerId: b.id, brokerCode: b.code, selfBooking }
  }

  const router = Router()
  router.use(['/brokers', '/portal', '/admin/program'], (req, res, next) => {
    if (on()) return next()
    if (req.baseUrl.endsWith('/brokers')) return res.json({ valid: false })
    return res.status(404).json({ message: 'El portal de brokers aún no está disponible.' })
  })

  router.get('/brokers/:code', (req, res) => {
    const b = byCode(req.params.code)
    res.json(usable(b) ? { valid: true, code: b.code, name: b.name } : { valid: false })
  })

  // ── Acceso del broker y de Laura ──────────────────────────────────────────
  const fails = new Map()
  router.post('/portal/login', (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase()
    const slot = `${code}|${req.ip}`
    const f = fails.get(slot)
    if (f && f.count >= 8 && now().getTime() - f.at < 15 * 60000) return res.status(429).json({ message: 'Demasiados intentos. Espera 15 minutos.' })
    const b = byCode(code)
    const key = String(req.body?.key || '').trim().toUpperCase()
    const ok = b && b.active && crypto.timingSafeEqual(Buffer.from(hashKey(key, b.salt), 'hex'), Buffer.from(b.keyHash, 'hex'))
    if (!ok) {
      fails.set(slot, { count: f && now().getTime() - f.at < 15 * 60000 ? f.count + 1 : 1, at: now().getTime() })
      return res.status(401).json({ message: 'Código o clave incorrectos.' })
    }
    fails.delete(slot)
    res.json({ token: jwt.sign({ role: b.role, sub: b.id, v: b.keyVersion }, jwtSecret, { expiresIn: '12h' }) })
  })

  const requireBroker = (req, res, next) => {
    try {
      const t = jwt.verify(req.headers.authorization?.replace('Bearer ', '') || '', jwtSecret)
      const b = data.brokers.find((x) => x.id === t.sub)
      // Desactivar o cambiar la clave corta las sesiones abiertas
      if (!b || !b.active || b.keyVersion !== t.v || b.role !== t.role) throw new Error('revoked')
      req.broker = b
      return next()
    } catch {
      return res.status(401).json({ message: 'Sesión inválida. Vuelve a entrar.' })
    }
  }

  router.get('/portal/me', requireBroker, (req, res) => res.json({ ...publicBroker(req.broker), terms: BROKER_TERMS }))
  router.post('/portal/terms', requireBroker, async (req, res) => {
    if (req.body?.accept !== true || req.body?.version !== BROKER_TERMS) return res.status(422).json({ message: 'Debes aceptar las condiciones.' })
    req.broker.termsAcceptedAt = now().toISOString()
    req.broker.termsVersion = BROKER_TERMS
    await save()
    res.json({ ...publicBroker(req.broker), terms: BROKER_TERMS })
  })
  router.get('/portal/report', requireBroker, (req, res) => {
    const r = report(validMonth(req.query.month))
    if (req.broker.role === 'manager') return res.json(r)
    const id = req.broker.id
    res.json({
      month: r.month, closed: r.closed, currency: r.currency, nights: { [id]: r.nights[id] || 0 },
      lines: r.lines.filter((l) => l.brokerId === id).map(({ managerCents, brokerId, broker, reason, ...l }) => l),
      totals: r.totals.filter((t) => t.id === id)
    })
  })

  // ── Administración ────────────────────────────────────────────────────────
  const newKey = (b) => {
    const key = random(12)
    b.salt = crypto.randomBytes(16).toString('hex')
    b.keyHash = hashKey(key, b.salt)
    b.keyVersion = (b.keyVersion || 0) + 1
    return key
  }

  router.get('/admin/program/brokers', requireAdmin, (_, res) => res.json({ brokers: data.brokers.map(publicBroker) }))
  router.post('/admin/program/brokers', requireAdmin, async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 60)
    const role = req.body?.role === 'manager' ? 'manager' : 'broker'
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120)
    const phone = String(req.body?.phone || '').trim().slice(0, 30)
    if (name.length < 2) return res.status(422).json({ message: 'Escribe el nombre.' })
    if (role === 'manager' && data.brokers.some((b) => b.role === 'manager')) return res.status(409).json({ message: 'La cuenta de Laura ya existe.' })
    let code
    do code = `AR${random(6)}`; while (byCode(code))
    const b = { id: crypto.randomUUID(), code, name, role, email, phone, active: true, createdAt: now().toISOString() }
    const key = newKey(b)
    data.brokers.push(b)
    await save()
    res.status(201).json({ ...publicBroker(b), key })
  })
  const find = (req, res) => data.brokers.find((b) => b.id === req.params.id) || (res.status(404).json({ message: 'No existe.' }), null)
  router.post('/admin/program/brokers/:id/key', requireAdmin, async (req, res) => {
    const b = find(req, res)
    if (!b) return
    const key = newKey(b)
    await save()
    res.json({ ...publicBroker(b), key })
  })
  router.post('/admin/program/brokers/:id/active', requireAdmin, async (req, res) => {
    const b = find(req, res)
    if (!b) return
    b.active = req.body?.active === true
    await save()
    res.json(publicBroker(b))
  })

  router.get('/admin/program/report', requireAdmin, (req, res) => res.json(report(validMonth(req.query.month))))

  const booking = (req, res) => getBookings().find((x) => x.bookingRef === req.params.ref && x.paid) || (res.status(404).json({ message: 'No hay una reserva pagada con esa referencia.' }), null)

  router.post('/admin/program/bookings/:ref/status', requireAdmin, async (req, res) => {
    const x = booking(req, res)
    if (!x) return
    const { status, reason, refundedLodgingMxn } = req.body || {}
    if (status === 'pagada') return res.status(423).json({ message: 'Los pagos de comisiones aún no están autorizados.' })
    if (!['pendiente', 'retenida', 'elegible', 'anulada'].includes(status)) return res.status(422).json({ message: 'Estado no válido.' })
    if (status === 'elegible' && !(monthOf(x.paidAt) < monthOf(now().toISOString()))) return res.status(409).json({ message: 'El mes de cobro aún no cierra; el porcentaje puede cambiar.' })
    if (status !== 'elegible' && !String(reason || '').trim()) return res.status(422).json({ message: 'Escribe el motivo.' })
    const refunded = refundedLodgingMxn === undefined ? undefined : Math.round(Number(refundedLodgingMxn) * 100)
    if (refunded !== undefined && !(refunded >= 0)) return res.status(422).json({ message: 'Importe reembolsado no válido.' })
    const note = (data.notes[x.bookingRef] ||= {})
    note.history = [...(note.history || []), { status, reason: String(reason || ''), at: now().toISOString() }]
    note.status = status
    note.reason = String(reason || '').slice(0, 200)
    if (refunded !== undefined) note.refundedLodgingCents = refunded
    await save()
    res.json({ ok: true })
  })

  // Cambio de fechas: aquí solo se evalúa y se registra. Smoobu y el cobro de la diferencia son manuales.
  const evaluate = async (x, arrivalDate, departureDate) => {
    const current = data.notes[x.bookingRef]?.changes?.at(-1)
    const from = current || x
    if (!/^\d{4}-\d{2}-\d{2}$/.test(arrivalDate || '') || !/^\d{4}-\d{2}-\d{2}$/.test(departureDate || '')) return { ok: false, reason: 'Fechas no válidas.' }
    if (arrivalInstant(from.arrivalDate) - now().getTime() < 72 * 3600 * 1000) return { ok: false, reason: 'Faltan menos de 72 horas para la llegada: decide a mano si aplica una excepción legal.' }
    if (arrivalInstant(arrivalDate) <= now().getTime()) return { ok: false, reason: 'La nueva llegada ya pasó.' }
    if (nightsBetween(arrivalDate, departureDate) !== nightsBetween(x.arrivalDate, x.departureDate)) return { ok: false, reason: 'Cambia el número de noches: revisión manual.' }
    if (current) return { ok: false, reason: 'Segundo cambio: revisión manual.' }
    if (x.lodgingUsd === undefined) return { ok: false, reason: 'Reserva anterior sin desglose: revisión manual.' }
    const q = await quote({ smoobuApartmentId: x.smoobuApartmentId, arrivalDate, departureDate })
    if (!q?.ok) return { ok: false, reason: q?.message || 'Sin disponibilidad.' }
    const total = Math.max(0, q.total - x.totalUsd)
    const lodging = Math.min(total, Math.max(0, q.lodging - x.lodgingUsd))
    const mxn = async (v) => (v > 0 ? (await toMxn(v, x.currency)).amountMxn : 0)
    return { ok: true, differenceMxn: await mxn(total), differenceLodgingMxn: await mxn(lodging), cheaper: q.total < x.totalUsd }
  }
  router.post('/admin/program/bookings/:ref/date-check', requireAdmin, async (req, res) => {
    const x = booking(req, res)
    if (!x) return
    try {
      res.json(await evaluate(x, req.body?.arrivalDate, req.body?.departureDate))
    } catch (err) {
      log.error('[Brokers] cambio de fechas:', err.message)
      res.status(502).json({ message: 'No se pudo consultar la disponibilidad.' })
    }
  })
  router.post('/admin/program/bookings/:ref/date-change', requireAdmin, async (req, res) => {
    const x = booking(req, res)
    if (!x) return
    try {
      const { arrivalDate, departureDate, reference } = req.body || {}
      const r = await evaluate(x, arrivalDate, departureDate)
      if (!r.ok) return res.status(409).json({ message: r.reason })
      if (r.differenceMxn > 0 && !String(reference || '').trim()) return res.status(422).json({ message: 'Anota el recibo del cobro de la diferencia.' })
      const note = (data.notes[x.bookingRef] ||= {})
      note.changes = [...(note.changes || []), { arrivalDate, departureDate, reference: String(reference || '').slice(0, 80), differenceCents: Math.round(r.differenceMxn * 100), differenceLodgingCents: Math.round(r.differenceLodgingMxn * 100), at: now().toISOString() }]
      await save()
      res.json({ ok: true })
    } catch (err) {
      log.error('[Brokers] cambio de fechas:', err.message)
      res.status(502).json({ message: 'No se pudo consultar la disponibilidad.' })
    }
  })

  return { router, attribute, enabled: on }
}
