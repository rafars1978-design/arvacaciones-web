// Comisión mensual retroactiva. Todo en centavos de MXN. El mes es el del cobro íntegro (hora de Cancún).
export const rateFor = (nights) => (nights <= 0 ? 0 : nights <= 5 ? 5 : nights <= 15 ? 6 : nights <= 30 ? 7 : 8)
export const CAP = 10
export const monthOf = (iso) => new Date(Date.parse(iso) - 5 * 3600 * 1000).toISOString().slice(0, 7)
export const nightsBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
const percent = (cents, p) => Math.round((cents * p) / 100)

// bookings: solicitudes de cobro; notes: decisiones del admin por referencia
export const monthlyReport = ({ bookings, brokers, notes, month, today }) => {
  const byId = new Map(brokers.map((b) => [b.id, b]))
  const manager = brokers.find((b) => b.role === 'manager')
  const lines = []
  for (const x of bookings) {
    const broker = byId.get(x.brokerId)
    if (!broker || !x.paid || !x.paidAt || monthOf(x.paidAt) !== month) continue
    const note = notes[x.bookingRef] || {}
    const change = note.changes?.at(-1)
    const extra = (note.changes || []).reduce((a, c) => a + c.differenceLodgingCents, 0)
    const status = note.status || (x.selfBooking ? 'retenida' : 'pendiente')
    const base = status === 'anulada' ? 0 : Math.max(0, x.lodgingMxnCents + extra - (note.refundedLodgingCents || 0))
    lines.push({
      ref: x.bookingRef, brokerId: broker.id, broker: broker.name, direct: broker.role === 'manager',
      guest: `${x.firstName || ''} ${String(x.lastName || '').slice(0, 1)}.`.trim(), property: x.propertyName,
      arrival: change?.arrivalDate || x.arrivalDate, departure: change?.departureDate || x.departureDate,
      nights: nightsBetween(x.arrivalDate, x.departureDate), baseCents: base, status,
      reason: note.reason || (x.selfBooking ? 'el comprador usa los datos del broker' : '')
    })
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
    totals.set(id, t)
  }
  for (const l of lines) {
    l.rate = l.direct || l.status === 'anulada' ? 0 : rateFor(nights[l.brokerId] || 0)
    l.brokerCents = percent(l.baseCents, l.rate)
    l.managerCents = manager ? percent(l.baseCents, CAP) - l.brokerCents : 0
    if (!l.direct && l.brokerCents) add(l.brokerId, l.broker, l.status, l.brokerCents)
    if (l.managerCents) add(manager.id, manager.name, l.status, l.managerCents)
  }
  lines.sort((a, b) => a.arrival.localeCompare(b.arrival) || a.ref.localeCompare(b.ref))
  return { month, closed: month < monthOf(today.toISOString()), currency: 'MXN', nights, lines, totals: [...totals.values()] }
}
