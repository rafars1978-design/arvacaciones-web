import test from 'node:test'
import assert from 'node:assert/strict'
import { monthlyReport, rateFor, monthOf } from '../src/brokers/commission.js'

const brokers = [{ id: 'm', name: 'Laura', role: 'manager' }, { id: 'a', name: 'Ana', role: 'broker' }, { id: 'b', name: 'Beto', role: 'broker' }]
const stay = (ref, brokerId, nights, extra = {}) => ({ bookingRef: ref, brokerId, paid: true, paidAt: '2027-01-15T12:00:00Z', arrivalDate: '2027-06-01', departureDate: new Date(Date.UTC(2027, 5, 1 + nights)).toISOString().slice(0, 10), lodgingMxnCents: 100000, ...extra })
const run = (bookings, notes = {}, month = '2027-01', today = new Date('2027-02-02T12:00:00Z')) => monthlyReport({ bookings, brokers, notes, month, today })
const total = (r, id) => r.totals.find((t) => t.id === id)

test('tramos 5/6/7/8 en sus límites', () => {
  assert.deepEqual([3, 5, 6, 11, 12, 20, 21, 30].map(rateFor), [5, 5, 6, 6, 7, 7, 8, 8])
})

test('ejemplos del dueño: 3 noches 5% y Laura 5%; 30 noches 8% y Laura 2%', () => {
  const three = run([stay('1', 'a', 3)])
  assert.deepEqual([three.lines[0].rate, three.lines[0].brokerCents, three.lines[0].managerCents], [5, 5000, 5000])
  const thirty = run([stay('1', 'a', 30)])
  assert.deepEqual([thirty.lines[0].rate, thirty.lines[0].brokerCents, thirty.lines[0].managerCents], [8, 8000, 2000])
})

test('retroactiva: las noches del mes fijan el porcentaje de todas; Laura recibe el resto hasta 10%', () => {
  const r = run([stay('1', 'a', 4), stay('2', 'a', 2), stay('3', 'b', 3)])
  assert.deepEqual(r.lines.map((l) => [l.ref, l.rate, l.brokerCents, l.managerCents]).sort(), [['1', 6, 6000, 4000], ['2', 6, 6000, 4000], ['3', 5, 5000, 5000]])
  assert.equal(total(r, 'm').generatedCents, 13000)
  assert.equal(total(r, 'a').pendingCents, 12000)
  assert.equal(total(r, 'a').paidCents, 0)
})

test('venta directa de Laura: 10%', () => {
  const [l] = run([stay('1', 'm', 40)]).lines
  assert.deepEqual([l.rate, l.brokerCents, l.managerCents], [0, 0, 10000])
})

test('mes de cobro en hora de Cancún, aunque la estancia sea meses después; sin cobro no cuenta', () => {
  assert.equal(monthOf('2027-02-01T04:59:00Z'), '2027-01')
  assert.equal(monthOf('2027-02-01T05:00:00Z'), '2027-02')
  assert.equal(run([stay('1', 'a', 2, { paid: false }), stay('2', 'a', 2, { paidAt: undefined }), stay('3', 'a', 2)]).lines.length, 1)
  assert.equal(run([stay('1', 'a', 2)], {}, '2027-06', new Date('2027-07-01T12:00:00Z')).lines.length, 0)
})

test('anulada sale del tramo; reembolso baja la base; diferencia la sube; autocompra queda retenida', () => {
  const r = run(
    [stay('1', 'a', 5), stay('2', 'a', 5), stay('3', 'b', 1, { selfBooking: true })],
    { 2: { status: 'anulada', reason: 'contracargo' }, 1: { status: 'retenida', reason: 'x', refundedLodgingCents: 40000, changes: [{ arrivalDate: '2027-07-01', departureDate: '2027-07-06', differenceLodgingCents: 10000 }] } })
  const by = Object.fromEntries(r.lines.map((l) => [l.ref, l]))
  assert.deepEqual([by[1].rate, by[1].baseCents, by[1].brokerCents, by[1].arrival], [5, 70000, 3500, '2027-07-01'])
  assert.deepEqual([by[2].brokerCents, by[2].managerCents], [0, 0])
  assert.equal(by[3].status, 'retenida')
  assert.equal(total(r, 'a').heldCents, 3500)
  assert.equal(r.closed, true)
})
