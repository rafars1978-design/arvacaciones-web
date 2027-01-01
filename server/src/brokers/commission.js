// Comisión mensual retroactiva. Todo en centavos de MXN. El mes es el del cobro íntegro (hora de Cancún).
// Tramos por noches cobradas en el mes: 1-5 → 5%, 6-11 → 6%, 12-20 → 7%, 21+ → 8%.
export const rateFor = (nights) => (nights <= 0 ? 0 : nights <= 5 ? 5 : nights <= 11 ? 6 : nights <= 20 ? 7 : 8)
export const CAP = 10
export const TIERS = [
  { from: 1, to: 5, rate: 5, label: '1–5 noches' },
  { from: 6, to: 11, rate: 6, label: '6–11 noches' },
  { from: 12, to: 20, rate: 7, label: '12–20 noches' },
  { from: 21, to: null, rate: 8, label: 'Más de 20 noches' }
]
export const monthOf = (iso) => new Date(Date.parse(iso) - 5 * 3600 * 1000).toISOString().slice(0, 7)
export const nightsBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
const percent = (cents, p) => Math.round((cents * p) / 100)
const dayOf = (iso) => (iso ? monthOf(iso) && new Date(Date.parse(iso) - 5 * 3600 * 1000).toISOString().slice(0, 10) : '')

const settlementOf = (id, name, role) => ({
  id, name, role, nights: 0, soldCents: 0, rate: 0,
  generatedCents: 0, paidCents: 0, pendingCents: 0, heldCents: 0, eligibleCents: 0, payableCents: 0
})

// bookings: solicitudes de cobro; notes: decisiones del admin por referencia
export const monthlyReport = ({ bookings, brokers, notes, month, today }) => {
  const byId = new Map(brokers.map((b) => [b.id, b]))
  const manager = brokers.find((b) => b.role === 'manager')
  const lines = []
  const attributed = []
  for (const x of bookings) {
    const broker = byId.get(x.brokerId)
    if (!broker) continue
    const soldOn = dayOf(x.createdAt)
    const paidOn = x.paidAt ? dayOf(x.paidAt) : ''
    const note = notes[x.bookingRef] || {}
    const change = note.changes?.at(-1)
    const arrival = change?.arrivalDate || x.arrivalDate
    const departure = change?.departureDate || x.departureDate
    const stay = {
      ref: x.bookingRef, brokerId: broker.id, broker: broker.name, direct: broker.role === 'manager',
      guest: `${x.firstName || ''} ${String(x.lastName || '').slice(0, 1)}.`.trim(), property: x.propertyName,
      soldOn, paidOn, arrival, departure, nights: nightsBetween(x.arrivalDate, x.departureDate),
      paid: Boolean(x.paid && x.paidAt)
    }
    if (!x.paid || !x.paidAt) {
      if (soldOn.slice(0, 7) === month || !soldOn) attributed.push({ ...stay, status: 'cobro_pendiente', baseCents: x.lodgingMxnCents || 0, rate: 0, brokerCents: 0, managerCents: 0 })
      continue
    }
    if (monthOf(x.paidAt) !== month) continue
    const extra = (note.changes || []).reduce((a, c) => a + c.differenceLodgingCents, 0)
    const status = note.status || (x.selfBooking ? 'retenida' : 'pendiente')
    const base = status === 'anulada' ? 0 : Math.max(0, x.lodgingMxnCents + extra - (note.refundedLodgingCents || 0))
    lines.push({
      ...stay, baseCents: base, status,
      reason: note.reason || (x.selfBooking ? 'el comprador usa los datos del broker' : ''),
      refundedLodgingCents: note.refundedLodgingCents || 0,
      changed: Boolean(change),
      brokerPaid: Boolean(note.brokerPaidAt),
      managerPaid: Boolean(note.managerPaidAt),
      paidCommissionAt: note.brokerPaidAt || note.managerPaidAt || note.paidAt || null,
      paymentRef: note.paymentRef || ''
    })
    attributed.push(lines.at(-1))
  }
  // Las noches de todo el mes fijan el porcentaje de cada reserva de ese mes
  const nights = {}
  for (const l of lines) if (!l.direct && l.status !== 'anulada') nights[l.brokerId] = (nights[l.brokerId] || 0) + l.nights
  const totals = new Map()
  const add = (id, name, status, cents) => {
    const t = totals.get(id) || { id, name, generatedCents: 0, pendingCents: 0, heldCents: 0, eligibleCents: 0, paidCents: 0 }
    t.generatedCents += cents
    if (status === 'pendiente') t.pendingCents += cents
    if (status === 'retenida') t.heldCents += cents
    if (status === 'elegible') t.eligibleCents += cents
    if (status === 'pagada') t.paidCents += cents
    totals.set(id, t)
  }
  for (const l of lines) {
    l.rate = l.direct || l.status === 'anulada' ? 0 : rateFor(nights[l.brokerId] || 0)
    l.brokerCents = percent(l.baseCents, l.rate)
    l.managerCents = manager ? percent(l.baseCents, CAP) - l.brokerCents : 0
    const brokerPay = l.status === 'elegible' && l.brokerPaid ? 'pagada' : l.status
    const managerPay = l.status === 'elegible' && l.managerPaid ? 'pagada' : l.status
    if (!l.direct && l.brokerCents) add(l.brokerId, l.broker, brokerPay, l.brokerCents)
    if (l.managerCents) add(manager.id, manager.name, managerPay, l.managerCents)
  }
  const settlements = brokers.map((b) => {
    const s = settlementOf(b.id, b.name, b.role)
    const own = lines.filter((l) => l.brokerId === b.id && l.status !== 'anulada')
    s.nights = b.role === 'manager' ? own.reduce((a, l) => a + l.nights, 0) : (nights[b.id] || 0)
    s.soldCents = own.reduce((a, l) => a + l.baseCents, 0)
    s.rate = b.role === 'manager' ? CAP : rateFor(s.nights)
    const t = totals.get(b.id)
    if (t) Object.assign(s, t)
    s.payableCents = s.eligibleCents
    return s
  }).filter((s) => s.generatedCents || s.nights || s.soldCents || s.role === 'manager')
  const reversals = lines.filter((l) => l.status === 'anulada' || l.status === 'retenida' || l.refundedLodgingCents || l.changed)
  lines.sort((a, b) => a.arrival.localeCompare(b.arrival) || a.ref.localeCompare(b.ref))
  attributed.sort((a, b) => String(a.soldOn).localeCompare(String(b.soldOn)) || a.ref.localeCompare(b.ref))
  const closed = month < monthOf(today.toISOString())
  return {
    month, closed, currency: 'MXN', nights, lines, attributed, reversals, settlements,
    totals: [...totals.values()],
    rates: Object.fromEntries(brokers.filter((b) => b.role !== 'manager').map((b) => [b.id, rateFor(nights[b.id] || 0)]))
  }
}

export const reportCsv = (report, { manager } = {}) => {
  const header = manager
    ? ['referencia', 'broker', 'huesped', 'propiedad', 'venta', 'cobro', 'llegada', 'salida', 'noches', 'hospedaje_mxn', 'tasa_broker', 'comision_broker_mxn', 'laura_mxn', 'estado']
    : ['referencia', 'huesped', 'propiedad', 'venta', 'cobro', 'llegada', 'salida', 'noches', 'hospedaje_mxn', 'tasa', 'comision_mxn', 'estado']
  const rows = [header.join(',')]
  const money = (c) => (Number(c || 0) / 100).toFixed(2)
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  for (const l of report.lines) {
    const cols = manager
      ? [l.ref, l.broker, l.guest, l.property, l.soldOn, l.paidOn, l.arrival, l.departure, l.nights, money(l.baseCents), l.rate, money(l.brokerCents), money(l.managerCents), l.status]
      : [l.ref, l.guest, l.property, l.soldOn, l.paidOn, l.arrival, l.departure, l.nights, money(l.baseCents), l.rate, money(l.brokerCents), l.status]
    rows.push(cols.map(esc).join(','))
  }
  return `\uFEFF${rows.join('\n')}\n`
}
