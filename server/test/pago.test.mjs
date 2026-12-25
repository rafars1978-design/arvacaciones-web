// Corrección mínima (opción A) con proveedores SIMULADOS. Sin red, sin pagos ni reservas reales.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkPayment } from '../src/clipPayment.js'
import { createClipConfirm } from '../src/clipConfirm.js'

const ID = 'pay-00000001'
const PENDING = { paymentRequestId: ID, bookingRef: 'ARV-ABC', amountMxn: 6728.4, arrivalDate: '2027-03-01', departureDate: '2027-03-04' }
const STATUS = { payment_request_id: ID, status: 'CHECKOUT_COMPLETED', currency: 'MXN', amount: 6728.4, metadata: { me_reference_id: 'ARV-ABC' } }

function world() {
  const w = { status: structuredClone(STATUS), store: new Map(), smoobu: [], busy: false, clipDown: false, smoobuDown: false, loseReply: false, logs: [] }
  const pending = structuredClone(PENDING)
  w.store.set(ID, pending); w.store.set('ARV-ABC', pending); w.pending = pending
  w.make = () => createClipConfirm({
    log: { log: (m) => w.logs.push(m), error: (m) => w.logs.push(m) },
    getStatus: async () => { if (w.clipDown) throw new Error('clip caído'); return structuredClone(w.status) },
    getPending: (id, ref) => w.store.get(id) || w.store.get(ref),
    save: async () => {},
    findReservation: async (p) => { if (w.smoobuDown) throw new Error('smoobu caído'); return w.smoobu.find((r) => r.ref === p.bookingRef) || null },
    isAvailable: async () => !w.busy,
    createReservation: async (p) => {
      await new Promise((r) => setTimeout(r, 5))
      w.smoobu.push({ id: w.smoobu.length + 1, ref: p.bookingRef })
      if (w.loseReply) { w.loseReply = false; throw new Error('respuesta perdida') }
      return w.smoobu.at(-1)
    }
  })
  w.send = w.make()
  return w
}
const hook = { id: ID, origin: 'checkout-api', event_type: 'UPDATE' }

test('pago correcto crea una reserva; repetidos, simultáneos y reinicio no duplican', async () => {
  const w = world()
  assert.deepEqual(await Promise.all([w.send(hook), w.send(hook), w.send(hook)]), [200, 200, 200])
  assert.equal(await w.send(hook), 200)
  w.pending.paid = false // como si se hubiera perdido la marca al reiniciar
  assert.equal(await w.make()(hook), 200)
  assert.equal(w.smoobu.length, 1)
  assert.equal(w.pending.paid, true)
})

test('referencia, moneda, importe o ID ausentes o distintos: no reserva y pide revisión', async () => {
  const bad = [
    { metadata: undefined }, { metadata: { me_reference_id: 'ARV-OTRA' } },
    { metadata: { me_reference_id: 'ARV-ABC', external_reference: 'ARV-OTRA' } },
    { currency: undefined }, { currency: 'USD' },
    { amount: undefined }, { amount: null }, { amount: '' }, { amount: 6728.39 }, { amount: 6728.405 }, { amount: 672840 },
    { payment_request_id: undefined }, { payment_request_id: 'pay-99999999' }
  ]
  for (const change of bad) {
    const w = world()
    Object.assign(w.status, change)
    assert.equal(await w.send(hook), 200)
    assert.equal(w.smoobu.length, 0, JSON.stringify(change))
    assert.ok(w.logs.some((l) => /REVISIÓN HUMANA/.test(l)), JSON.stringify(change))
  }
  assert.equal(checkPayment({ ...STATUS, amount: '6728.40' }, PENDING).ok, true)
})

test('estados no completados o inventados en el aviso no crean nada', async () => {
  for (const status of ['CHECKOUT_CREATED', 'CHECKOUT_PENDING', 'CHECKOUT_EXPIRED', 'CHECKOUT_CANCELLED', 'COMPLETED', 'PAID', undefined]) {
    const w = world()
    w.status.status = status
    assert.equal(await w.send({ ...hook, status: 'CHECKOUT_COMPLETED', amount: 6728.4 }), 200)
    assert.equal(w.smoobu.length, 0, String(status))
  }
})

test('respuesta de Smoobu perdida tras crear: el reintento la encuentra', async () => {
  const w = world()
  w.loseReply = true
  assert.equal(await w.send(hook), 500)
  assert.equal(await w.send(hook), 200)
  assert.equal(w.smoobu.length, 1)
})

test('caída de ambos proveedores: 500, se conserva la solicitud y luego se completa', async () => {
  const w = world()
  w.clipDown = true; w.smoobuDown = true
  assert.equal(await w.send(hook), 500)
  w.clipDown = false
  assert.equal(await w.send(hook), 500)
  assert.ok(w.store.has(ID) && !w.pending.paid)
  w.smoobuDown = false
  assert.equal(await w.send(hook), 200)
  assert.equal(w.smoobu.length, 1)
})

test('fechas ocupadas, reserva cancelada o solicitud perdida: revisión humana', async () => {
  const a = world(); a.busy = true
  await a.send(hook)
  const b = world(); b.smoobu.push({ id: 9, ref: 'ARV-ABC', type: 'cancellation' })
  await b.send(hook)
  const c = world(); c.store.clear()
  await c.send(hook)
  assert.equal(a.smoobu.length + c.smoobu.length, 0)
  assert.equal(b.smoobu.length, 1)
  for (const w of [a, b, c]) assert.ok(w.logs.some((l) => /REVISIÓN HUMANA/.test(l)))
})
