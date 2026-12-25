// Cobro Clip -> reserva en Smoobu, con el servidor REAL y todos los proveedores SIMULADOS.
// Sin salida a internet ni claves reales.
import test from 'node:test'
import jwt from 'jsonwebtoken'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const serverDir = fileURLToPath(new URL('..', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'ar-clip-'))
const world = join(dir, 'world.json')
const stub = join(dir, 'stub.mjs')
writeFileSync(stub, `
import { readFileSync, writeFileSync } from 'node:fs'
const file = ${JSON.stringify(world)}
const load = () => JSON.parse(readFileSync(file, 'utf8'))
const save = (w) => writeFileSync(file, JSON.stringify(w))
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
globalThis.fetch = async (input, opts = {}) => {
  const url = new URL(String(input)); const w = load(); const method = opts.method || 'GET'
  if (url.host === 'open.er-api.com') return json({ rates: { MXN: 20 } })
  if (url.host === 'api.payclip.com' && method === 'POST') {
    const body = JSON.parse(opts.body); const id = 'clip0000-' + (w.checkouts.length + 1)
    w.checkouts.push({ id, ...body, status: 'CHECKOUT_CREATED' }); save(w)
    return json({ payment_request_id: id, payment_request_url: 'https://pago.invalid/' + id })
  }
  if (url.host === 'api.payclip.com') {
    if (w.clipDown) return json({}, 503)
    const c = w.checkouts.find((x) => url.pathname.endsWith('/' + x.id))
    return c ? json({ payment_request_id: c.id, status: c.status, amount: c.amount, currency: c.currency, receipt_no: 'R-1', metadata: c.metadata }) : json({}, 404)
  }
  if (url.pathname === '/api/rates') {
    const data = {}; for (const id of url.searchParams.getAll('apartments[]')) {
      data[id] = {}; for (let d = 1; d <= 31; d++) data[id]['2027-03-' + String(d).padStart(2, '0')] = { price: 100, available: 1, min_length_of_stay: 1 } }
    return json({ data })
  }
  if (url.pathname === '/api/reservations' && method === 'POST') {
    if (w.smoobuDown) return json({ detail: 'caido' }, 503)
    const body = JSON.parse(opts.body); const id = w.reservations.length + 1
    w.reservations.push({ id, ...body }); save(w); return json({ id })
  }
  if (url.pathname === '/api/reservations') {
    const ref = w.reservations.filter((r) => String(r.apartmentId) === url.searchParams.get('apartmentId'))
    // disponibilidad y búsqueda ven las reservas creadas
    return json({ bookings: ref.map((r) => ({ ...r, arrival: r.arrivalDate, departure: r.departureDate, apartment: { id: r.apartmentId } })), page_count: 1 })
  }
  if (url.pathname === '/api/apartments') return json({ apartments: [] })
  return json({}, 404)
}
`)
const reset = () => writeFileSync(world, JSON.stringify({ checkouts: [], reservations: [] }))
const read = () => JSON.parse(readFileSync(world, 'utf8'))
const set = (change) => { const w = read(); change(w); writeFileSync(world, JSON.stringify(w)) }

const env = { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, TEMP: dir, TMP: dir, JWT_SECRET: 'x'.repeat(40), GITHUB_REPO: 'invalid/invalid', CLIP_API_KEY: 'falsa', CLIP_SECRET_KEY: 'falsa-secreta', SMOOBU_API_KEY: 'falsa', SMOOBU_CUSTOMER_ID: '1' }
let port = 4297
async function start() {
  const p = port++
  const child = spawn(process.execPath, ['--import', pathToFileURL(stub).href, 'src/index.js'], { cwd: serverDir, env: { ...env, PORT: String(p) }, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  child.stdout.on('data', (d) => { log += d })
  child.stderr.on('data', (d) => { log += d })
  const base = `http://127.0.0.1:${p}`
  const http = (await import('node:http')).default
  const call = (path, body, token) => new Promise((resolve, reject) => {
    const data = JSON.stringify(body || {})
    const req = http.request(base + path, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data), ...(token ? { Authorization: `Bearer ${token}` } : {}) } }, (res) => {
      let out = ''
      res.on('data', (d) => { out += d })
      res.on('end', () => { let j = null; try { j = JSON.parse(out) } catch {} resolve({ status: res.statusCode, body: j }) })
    })
    req.on('error', reject)
    req.end(data)
  })
  for (let i = 0; i < 100; i++) { try { await call('/api/health'); break } catch { await new Promise((r) => setTimeout(r, 100)) } }
  const stop = () => new Promise((r) => { if (child.exitCode !== null) return r(); child.once('exit', r); child.kill() })
  return { call, stop, log: () => log }
}

const STAY = { propertyId: 'p', smoobuApartmentId: '111', arrivalDate: '2027-03-01', departureDate: '2027-03-04', guests: 2, firstName: 'María José', lastName: 'Prueba', email: 'huesped@example.test', phone: '+520000000000', propertyName: 'Demo', totalPrice: 1, currency: 'USD' }
const hook = (c) => new URL(c.webhook_url).pathname + new URL(c.webhook_url).search
const notify = (s, c) => s.call(hook(c), { id: c.id, origin: 'checkout-api', event_type: 'UPDATE' })
const dataFile = join(dir, 'pendientes.json')
env.PENDING_PATH = dataFile
test.after(() => { rmSync(dir, { recursive: true, force: true }); rmSync(dataFile, { force: true }) })

test('servidor real: URL sin datos, pago correcto una sola vez, tras reinicio con disco conservado', async () => {
  reset()
  const a = await start()
  assert.equal((await a.call('/api/bookings/checkout', STAY)).status, 200, a.log())
  await a.stop()
  const [c] = read().checkouts
  assert.equal(new URL(c.webhook_url).search, '')
  assert.equal(c.metadata.external_reference, c.metadata.me_reference_id)
  const b = await start()
  try {
    assert.equal((await notify(b, c)).status, 200)
    assert.equal(read().reservations.length, 0)
    set((w) => { w.checkouts[0].status = 'CHECKOUT_COMPLETED'; w.smoobuDown = true })
    assert.equal((await notify(b, c)).status, 500)
    set((w) => { w.smoobuDown = false })
    const replies = await Promise.all([notify(b, c), notify(b, c), notify(b, c)])
    assert.deepEqual(replies.map((r) => r.status), [200, 200, 200], b.log())
    assert.equal(read().reservations.length, 1)
    assert.match(read().reservations[0].notice, new RegExp(c.metadata.me_reference_id))
    assert.ok(!b.log().includes('huesped@'))
  } finally { await b.stop() }
})

test('disco borrado (Render) o moneda distinta: no reserva y deja el caso para revisión', async () => {
  reset()
  rmSync(dataFile, { force: true })
  const a = await start()
  await a.call('/api/bookings/checkout', STAY)
  await a.call('/api/bookings/checkout', { ...STAY, departureDate: '2027-03-08' })
  set((w) => w.checkouts.forEach((c) => { c.status = 'CHECKOUT_COMPLETED' }))
  const [first, second] = read().checkouts
  set((w) => { w.checkouts[1].currency = 'USD' })
  assert.equal((await notify(a, second)).status, 200)
  await a.stop()
  rmSync(dataFile, { force: true })
  const b = await start()
  try {
    assert.equal((await notify(b, first)).status, 200)
    assert.equal(read().reservations.length, 0)
    assert.match(b.log(), /REVISIÓN HUMANA/)
  } finally { await b.stop() }
})

const admin = jwt.sign({ role: 'admin' }, env.JWT_SECRET)
test('conciliación: la solicitud sobrevive al reinicio, se revisa desde el admin y queda enlazada con Smoobu', async () => {
  reset()
  rmSync(dataFile, { force: true })
  const a = await start()
  await a.call('/api/bookings/checkout', STAY)
  await a.stop()
  set((w) => { w.checkouts[0].status = 'CHECKOUT_COMPLETED' }) // Clip nunca avisó
  const b = await start()
  try {
    assert.equal((await b.call('/api/health')).body.pendingStorage, 'persistent')
    assert.equal((await b.call('/api/admin/pagos')).status, 401)
    const [row] = (await b.call('/api/admin/pagos', undefined, admin)).body.rows
    assert.equal(row.state, 'sin_pago')
    assert.ok(!JSON.stringify(row).includes('huesped@'))
    const checked = (await b.call(`/api/admin/pagos/${row.id}/revisar`, {}, admin)).body
    assert.deepEqual(checked.problemas, [])
    assert.equal(checked.estado, 'CHECKOUT_COMPLETED')
    assert.equal((await b.call('/api/admin/pagos/otro-id-12345/revisar', {}, admin)).status, 404)
    const list = (await b.call('/api/admin/pagos', undefined, admin)).body.rows
    assert.equal(list.length, 1)
    assert.equal(list[0].state, 'reservada')
    assert.equal(list[0].receipt, 'R-1')
    assert.match(read().reservations[0].notice, new RegExp(`${row.ref}.*Recibo R-1`))
  } finally { await b.stop() }
})

test('dos cobros de las mismas fechas a la vez: una reserva y el otro a revisión', async () => {
  reset()
  rmSync(dataFile, { force: true })
  const s = await start()
  try {
    await s.call('/api/bookings/checkout', STAY)
    await s.call('/api/bookings/checkout', { ...STAY, email: 'otro@example.test' })
    set((w) => w.checkouts.forEach((c) => { c.status = 'CHECKOUT_COMPLETED' }))
    const [x, y] = read().checkouts
    await Promise.all([notify(s, x), notify(s, y)])
    assert.equal(read().reservations.length, 1)
    const rows = (await s.call('/api/admin/pagos', undefined, admin)).body.rows
    assert.deepEqual(rows.map((r) => r.state).sort(), ['reservada', 'revisar'])
  } finally { await s.stop() }
})

test('si la solicitud no se puede guardar, no se envía al huésped a pagar', async () => {
  reset()
  env.PENDING_PATH = join(dir, 'no-existe', 'p.json')
  const s = await start()
  try {
    const made = await s.call('/api/bookings/checkout', STAY)
    assert.equal(made.status, 502)
    assert.equal(made.body.url, undefined)
  } finally { await s.stop(); env.PENDING_PATH = dataFile }
})

test('archivo de solicitudes dañado: el servidor no arranca ni lo sobrescribe', async () => {
  writeFileSync(dataFile, '{roto')
  const s = await start()
  await s.stop()
  assert.equal(readFileSync(dataFile, 'utf8'), '{roto')
  assert.match(s.log(), /SyntaxError/)
})
