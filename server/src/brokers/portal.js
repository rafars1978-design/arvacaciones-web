// Programa de brokers: alta por invitación, acceso, atribución, revisión y pagos de comisión.
import { Router } from 'express'
import jwt from 'jsonwebtoken'
import crypto from 'node:crypto'
import { monthlyReport, monthOf, nightsBetween, reportCsv } from './commission.js'

export const BROKER_TERMS = 'BR-2026-12'
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const INVITE_MS = 7 * 86400000
const random = (n) => Array.from({ length: n }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('')
const hashKey = (key, salt) => crypto.scryptSync(String(key), salt, 32).toString('hex')
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex')
const digits = (s) => String(s || '').replace(/\D/g, '').slice(-10)
const arrivalInstant = (date) => Date.parse(`${date}T15:00:00-05:00`)
const safeEqual = (a, b) => {
  const left = Buffer.from(String(a || ''), 'hex')
  const right = Buffer.from(String(b || ''), 'hex')
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right)
}

export const createBrokerPortal = async ({ enabled, load, save: persist, jwtSecret, requireAdmin, getBookings, quote, toMxn, siteUrl, mail, now = () => new Date(), log = console }) => {
  let data = { brokers: [], notes: {}, invites: [], audit: [], payouts: [], payoutsEnabled: false }
  let broken = false
  try {
    data = { brokers: [], notes: {}, invites: [], audit: [], payouts: [], payoutsEnabled: false, ...(await load()) }
    data.invites ||= []
    data.audit ||= []
    data.payouts ||= []
    data.notes ||= {}
    data.brokers ||= []
  } catch (err) {
    // Un archivo dañado apaga el programa, pero no tumba el cobro ni se sobrescribe
    broken = true
    log.error('[Brokers] archivo ilegible, programa apagado:', err.message)
  }
  const on = () => enabled && !broken

  let saving = Promise.resolve()
  const save = () => {
    const next = saving.then(async () => {
      await persist(data)
    })
    saving = next.catch(() => {})
    return next
  }

  const byCode = (code) => data.brokers.find((b) => b.code === String(code || '').trim().toUpperCase())
  const usable = (b) => Boolean(b && b.active && b.termsAcceptedAt)
  const link = (b) => `${siteUrl}/?b=${b.code}`
  const inviteUrl = (token) => `${siteUrl}/#/portal/invitar/${token}`
  const versionOf = (b) => b.authVersion ?? b.keyVersion ?? 0
  const publicBroker = (b) => ({
    id: b.id, code: b.code, name: b.name, role: b.role, active: b.active, email: b.email, phone: b.phone,
    termsAcceptedAt: b.termsAcceptedAt || null, link: link(b),
    hasPassword: Boolean(b.passwordHash), invitePending: Boolean(b.active && !b.passwordHash && !b.keyHash)
  })
  const report = (month) => monthlyReport({ bookings: getBookings(), brokers: data.brokers, notes: data.notes, month: month || monthOf(now().toISOString()), today: now() })
  const validMonth = (m) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m || '') ? m : undefined)
  const audit = (actor, action, detail) => {
    data.audit = [...data.audit, { at: now().toISOString(), actor, action, detail }].slice(-400)
  }

  const sendMail = async ({ to, subject, text }) => {
    if (!mail?.apiKey || !to) return false
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${mail.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: mail.from || 'AR Vacaciones <reservas@arvacaciones.site>', to: [to], subject, text })
      })
      return res.ok
    } catch (err) {
      log.error('[Brokers] correo:', err.message)
      return false
    }
  }

  const issueInvite = async (broker, purpose, actor) => {
    const token = crypto.randomBytes(24).toString('base64url')
    data.invites = data.invites.filter((i) => !(i.brokerId === broker.id && i.purpose === purpose && !i.usedAt))
    data.invites.push({
      id: crypto.randomUUID(), brokerId: broker.id, purpose, tokenHash: hashToken(token),
      expiresAt: new Date(now().getTime() + INVITE_MS).toISOString(), usedAt: null, createdAt: now().toISOString(), createdBy: actor
    })
    const url = inviteUrl(token)
    const emailed = await sendMail({
      to: broker.email,
      subject: purpose === 'reset' ? 'Restablece tu contraseña de broker · AR Vacaciones' : 'Tu invitación al programa de brokers · AR Vacaciones',
      text: purpose === 'reset'
        ? `Hola ${broker.name},\n\nUsa este enlace para elegir una nueva contraseña. Caduca en 7 días y solo se puede usar una vez:\n${url}\n\nSi no lo pediste, ignora este mensaje.\n`
        : `Hola ${broker.name},\n\nLaura te dio de alta en el programa de brokers de AR Vacaciones. Crea tu contraseña aquí (el enlace caduca en 7 días y solo se usa una vez):\n${url}\n\nTu código de acceso es ${broker.code}.\n`
    })
    audit(actor, purpose === 'reset' ? 'password_reset_issued' : 'invite_issued', { brokerId: broker.id, emailed })
    return { inviteUrl: url, emailed, expiresAt: data.invites.at(-1).expiresAt }
  }

  const findInvite = (token) => {
    const hash = hashToken(token)
    return data.invites.find((i) => i.tokenHash === hash)
  }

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

  // ── Invitación y contraseña ───────────────────────────────────────────────
  router.get('/portal/invite/:token', (req, res) => {
    const invite = findInvite(req.params.token)
    const broker = invite && data.brokers.find((b) => b.id === invite.brokerId)
    if (!invite || !broker || invite.usedAt || Date.parse(invite.expiresAt) <= now().getTime() || !broker.active) {
      return res.status(410).json({ valid: false, message: 'Este enlace ya no es válido. Pide uno nuevo a Laura.' })
    }
    res.json({ valid: true, name: broker.name, code: broker.code, purpose: invite.purpose, expiresAt: invite.expiresAt })
  })

  router.post('/portal/invite/:token', async (req, res) => {
    const invite = findInvite(req.params.token)
    const broker = invite && data.brokers.find((b) => b.id === invite.brokerId)
    const password = String(req.body?.password || '')
    if (!invite || !broker || invite.usedAt || Date.parse(invite.expiresAt) <= now().getTime() || !broker.active) {
      return res.status(410).json({ message: 'Este enlace ya no es válido. Pide uno nuevo a Laura.' })
    }
    if (password.length < 8) return res.status(422).json({ message: 'La contraseña debe tener al menos 8 caracteres.' })
    broker.passwordSalt = crypto.randomBytes(16).toString('hex')
    broker.passwordHash = hashKey(password, broker.passwordSalt)
    broker.authVersion = versionOf(broker) + 1
    invite.usedAt = now().toISOString()
    audit(broker.id, invite.purpose === 'reset' ? 'password_reset' : 'invite_accepted', { brokerId: broker.id })
    await save()
    res.json({ token: jwt.sign({ role: broker.role, sub: broker.id, v: broker.authVersion }, jwtSecret, { expiresIn: '12h' }), code: broker.code })
  })

  router.post('/portal/forgot', async (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase()
    const email = String(req.body?.email || '').trim().toLowerCase()
    const broker = data.brokers.find((b) => b.active && ((code && b.code === code) || (email && b.email === email)))
    if (broker) {
      const issued = await issueInvite(broker, 'reset', 'self')
      await save()
      if (!issued.emailed) {
        return res.json({ ok: true, message: 'Si la cuenta existe, pide a Laura el enlace para restablecer tu contraseña.' })
      }
    }
    res.json({ ok: true, message: 'Si la cuenta existe, te enviamos un enlace para restablecer la contraseña.' })
  })

  // ── Acceso del broker y de Laura ──────────────────────────────────────────
  const fails = new Map()
  router.post('/portal/login', (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase()
    const slot = `${code}|${req.ip}`
    const f = fails.get(slot)
    if (f && f.count >= 8 && now().getTime() - f.at < 15 * 60000) return res.status(429).json({ message: 'Demasiados intentos. Espera 15 minutos.' })
    const b = byCode(code)
    const password = String(req.body?.password ?? req.body?.key ?? '')
    let ok = false
    if (b && b.active && b.passwordHash) ok = safeEqual(hashKey(password, b.passwordSalt), b.passwordHash)
    else if (b && b.active && b.keyHash) ok = safeEqual(hashKey(password.trim().toUpperCase(), b.salt), b.keyHash)
    if (!ok) {
      fails.set(slot, { count: f && now().getTime() - f.at < 15 * 60000 ? f.count + 1 : 1, at: now().getTime() })
      return res.status(401).json({ message: 'Código o contraseña incorrectos.' })
    }
    fails.delete(slot)
    res.json({ token: jwt.sign({ role: b.role, sub: b.id, v: versionOf(b) }, jwtSecret, { expiresIn: '12h' }) })
  })

  const requireBroker = (req, res, next) => {
    try {
      const t = jwt.verify(req.headers.authorization?.replace('Bearer ', '') || '', jwtSecret)
      const b = data.brokers.find((x) => x.id === t.sub)
      // Desactivar o cambiar la clave corta las sesiones abiertas
      if (!b || !b.active || versionOf(b) !== t.v || b.role !== t.role) throw new Error('revoked')
      req.broker = b
      return next()
    } catch {
      return res.status(401).json({ message: 'Sesión inválida. Vuelve a entrar.' })
    }
  }
  const requireManager = (req, res, next) => {
    if (req.broker?.role !== 'manager') return res.status(403).json({ message: 'Sin permiso.' })
    return next()
  }

  router.get('/portal/me', requireBroker, (req, res) => res.json({ ...publicBroker(req.broker), terms: BROKER_TERMS, payoutsEnabled: Boolean(data.payoutsEnabled) }))
  router.post('/portal/terms', requireBroker, async (req, res) => {
    if (req.body?.accept !== true || req.body?.version !== BROKER_TERMS) return res.status(422).json({ message: 'Debes aceptar las condiciones.' })
    req.broker.termsAcceptedAt = now().toISOString()
    req.broker.termsVersion = BROKER_TERMS
    await save()
    res.json({ ...publicBroker(req.broker), terms: BROKER_TERMS, payoutsEnabled: Boolean(data.payoutsEnabled) })
  })

  const scopedReport = (req, month) => {
    const r = report(validMonth(month))
    r.payoutsEnabled = Boolean(data.payoutsEnabled)
    r.payouts = data.payouts.filter((p) => p.month === r.month)
    if (req.broker.role === 'manager') return r
    const id = req.broker.id
    const mine = (l) => {
      const { managerCents, brokerId, broker, reason, ...rest } = l
      return { ...rest, status: rest.status === 'elegible' && rest.brokerPaid ? 'pagada' : rest.status }
    }
    return {
      month: r.month, closed: r.closed, currency: r.currency, nights: { [id]: r.nights[id] || 0 },
      rates: { [id]: r.rates[id] || 0 }, payoutsEnabled: r.payoutsEnabled,
      lines: r.lines.filter((l) => l.brokerId === id).map(mine),
      attributed: r.attributed.filter((l) => l.brokerId === id).map(mine),
      reversals: r.reversals.filter((l) => l.brokerId === id).map(mine),
      settlements: r.settlements.filter((s) => s.id === id),
      totals: r.totals.filter((t) => t.id === id),
      payouts: r.payouts.filter((p) => p.brokerId === id)
    }
  }

  router.get('/portal/report', requireBroker, (req, res) => res.json(scopedReport(req, req.query.month)))
  router.get('/portal/report.csv', requireBroker, (req, res) => {
    const r = scopedReport(req, req.query.month)
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="comisiones-${r.month}.csv"`)
    res.send(reportCsv(r, { manager: req.broker.role === 'manager' }))
  })

  const createBroker = async ({ name, role, email, phone, actor }) => {
    if (name.length < 2) return { error: 422, message: 'Escribe el nombre.' }
    if (role === 'manager' && data.brokers.some((b) => b.role === 'manager')) return { error: 409, message: 'La cuenta de Laura ya existe.' }
    if (email && data.brokers.some((b) => b.email && b.email === email)) return { error: 409, message: 'Ese correo ya está dado de alta.' }
    let code
    do code = `AR${random(6)}`; while (byCode(code))
    const b = { id: crypto.randomUUID(), code, name, role, email, phone, active: true, createdAt: now().toISOString(), authVersion: 0 }
    data.brokers.push(b)
    const invite = await issueInvite(b, 'invite', actor)
    audit(actor, 'broker_created', { brokerId: b.id, role })
    await save()
    return { broker: publicBroker(b), ...invite }
  }

  router.get('/portal/brokers', requireBroker, requireManager, (_, res) => res.json({ brokers: data.brokers.map(publicBroker) }))
  router.post('/portal/brokers', requireBroker, requireManager, async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 60)
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120)
    const phone = String(req.body?.phone || '').trim().slice(0, 30)
    const made = await createBroker({ name, role: 'broker', email, phone, actor: req.broker.id })
    if (made.error) return res.status(made.error).json({ message: made.message })
    res.status(201).json({ ...made.broker, inviteUrl: made.inviteUrl, emailed: made.emailed, expiresAt: made.expiresAt })
  })
  router.post('/portal/brokers/:id/invite', requireBroker, requireManager, async (req, res) => {
    const b = data.brokers.find((x) => x.id === req.params.id && x.role === 'broker')
    if (!b) return res.status(404).json({ message: 'No existe.' })
    const purpose = b.passwordHash || b.keyHash ? 'reset' : 'invite'
    const invite = await issueInvite(b, purpose, req.broker.id)
    await save()
    res.json({ ...publicBroker(b), inviteUrl: invite.inviteUrl, emailed: invite.emailed, expiresAt: invite.expiresAt, purpose })
  })

  const markPaid = async (req, res, actor) => {
    if (!data.payoutsEnabled) return res.status(423).json({ message: 'Los pagos de comisiones aún no están autorizados.' })
    const month = validMonth(req.body?.month)
    const brokerId = String(req.body?.brokerId || '')
    const paidAt = String(req.body?.paidAt || '').slice(0, 10)
    const reference = String(req.body?.reference || '').trim().slice(0, 80)
    if (!month) return res.status(422).json({ message: 'Elige el mes.' })
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidAt)) return res.status(422).json({ message: 'Anota la fecha de pago.' })
    if (!reference) return res.status(422).json({ message: 'Anota la referencia del pago.' })
    const broker = data.brokers.find((b) => b.id === brokerId)
    if (!broker) return res.status(404).json({ message: 'No existe.' })
    const r = report(month)
    const lines = r.lines.filter((l) => {
      if (l.status !== 'elegible') return false
      if (broker.role === 'manager') return l.managerCents > 0 && !l.managerPaid
      return l.brokerId === brokerId && l.brokerCents > 0 && !l.brokerPaid
    })
    if (!lines.length) return res.status(409).json({ message: 'No hay comisiones elegibles para pagar en ese mes.' })
    let amount = 0
    for (const l of lines) {
      const note = (data.notes[l.ref] ||= {})
      note.history = [...(note.history || []), { status: 'pagada', reason: reference, at: now().toISOString(), party: broker.role === 'manager' ? 'manager' : 'broker' }]
      if (broker.role === 'manager') note.managerPaidAt = paidAt
      else note.brokerPaidAt = paidAt
      note.paymentRef = reference
      amount += broker.role === 'manager' ? l.managerCents : l.brokerCents
    }
    const payout = { id: crypto.randomUUID(), brokerId, month, amountCents: amount, paidAt, reference, actor, at: now().toISOString() }
    data.payouts.push(payout)
    audit(actor, 'commission_paid', payout)
    await save()
    res.json({ ok: true, payout })
  }
  router.post('/portal/payouts', requireBroker, requireManager, (req, res) => markPaid(req, res, req.broker.id))
  router.get('/portal/audit', requireBroker, requireManager, (_, res) => res.json({ audit: data.audit.slice(-80).reverse() }))

  // ── Administración ────────────────────────────────────────────────────────
  const newKey = (b) => {
    const key = random(12)
    b.salt = crypto.randomBytes(16).toString('hex')
    b.keyHash = hashKey(key, b.salt)
    b.keyVersion = (b.keyVersion || 0) + 1
    b.authVersion = versionOf(b) + 1
    return key
  }

  router.get('/admin/program/brokers', requireAdmin, (_, res) => res.json({ brokers: data.brokers.map(publicBroker), payoutsEnabled: Boolean(data.payoutsEnabled) }))
  router.post('/admin/program/brokers', requireAdmin, async (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 60)
    const role = req.body?.role === 'manager' ? 'manager' : 'broker'
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120)
    const phone = String(req.body?.phone || '').trim().slice(0, 30)
    const made = await createBroker({ name, role, email, phone, actor: 'admin' })
    if (made.error) return res.status(made.error).json({ message: made.message })
    res.status(201).json({ ...made.broker, inviteUrl: made.inviteUrl, emailed: made.emailed, expiresAt: made.expiresAt })
  })
  const find = (req, res) => data.brokers.find((b) => b.id === req.params.id) || (res.status(404).json({ message: 'No existe.' }), null)
  router.post('/admin/program/brokers/:id/key', requireAdmin, async (req, res) => {
    const b = find(req, res)
    if (!b) return
    const key = newKey(b)
    await save()
    res.json({ ...publicBroker(b), key })
  })
  router.post('/admin/program/brokers/:id/invite', requireAdmin, async (req, res) => {
    const b = find(req, res)
    if (!b) return
    const purpose = b.passwordHash || b.keyHash ? 'reset' : 'invite'
    const invite = await issueInvite(b, purpose, 'admin')
    await save()
    res.json({ ...publicBroker(b), inviteUrl: invite.inviteUrl, emailed: invite.emailed, expiresAt: invite.expiresAt, purpose })
  })
  router.post('/admin/program/brokers/:id/active', requireAdmin, async (req, res) => {
    const b = find(req, res)
    if (!b) return
    b.active = req.body?.active === true
    audit('admin', b.active ? 'broker_activated' : 'broker_deactivated', { brokerId: b.id })
    await save()
    res.json(publicBroker(b))
  })
  router.post('/admin/program/payouts-enabled', requireAdmin, async (req, res) => {
    data.payoutsEnabled = req.body?.enabled === true
    audit('admin', data.payoutsEnabled ? 'payouts_enabled' : 'payouts_disabled', {})
    await save()
    res.json({ payoutsEnabled: data.payoutsEnabled })
  })
  router.post('/admin/program/payouts', requireAdmin, (req, res) => markPaid(req, res, 'admin'))
  router.get('/admin/program/audit', requireAdmin, (_, res) => res.json({ audit: data.audit.slice(-80).reverse(), payoutsEnabled: Boolean(data.payoutsEnabled) }))

  router.get('/admin/program/report', requireAdmin, (req, res) => {
    const r = report(validMonth(req.query.month))
    r.payoutsEnabled = Boolean(data.payoutsEnabled)
    r.payouts = data.payouts.filter((p) => p.month === r.month)
    res.json(r)
  })
  router.get('/admin/program/report.csv', requireAdmin, (req, res) => {
    const r = report(validMonth(req.query.month))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="comisiones-${r.month}.csv"`)
    res.send(reportCsv(r, { manager: true }))
  })

  const booking = (req, res) => getBookings().find((x) => x.bookingRef === req.params.ref && x.paid) || (res.status(404).json({ message: 'No hay una reserva pagada con esa referencia.' }), null)

  router.post('/admin/program/bookings/:ref/status', requireAdmin, async (req, res) => {
    const x = booking(req, res)
    if (!x) return
    const { status, reason, refundedLodgingMxn } = req.body || {}
    if (status === 'pagada') return markPaid({ body: { month: monthOf(x.paidAt), brokerId: x.brokerId, paidAt: req.body?.paidAt, reference: req.body?.reference || reason } }, res, 'admin')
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
    audit('admin', 'booking_status', { ref: x.bookingRef, status })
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
