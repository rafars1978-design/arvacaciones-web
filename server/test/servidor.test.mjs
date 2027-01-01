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

const STAY = { propertyId: 'p', smoobuApartmentId: '111', arrivalDate: '2027-03-01', departureDate: '2027-03-04', guests: 2, firstName: 'María José', lastName: 'Prueba', email: 'huesped@example.test', phone: '+520000000000', propertyName: 'Demo', totalPrice: 1, currency: 'USD', acceptNonRefundable: true }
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

const portalFile = () => join(dir, 'brokers-v2.json')
const inviteToken = (url) => String(url || '').split('/invitar/')[1]
const newBroker = async (s, body) => {
  const made = (await s.call('/api/admin/program/brokers', body, admin)).body
  const password = `Clave-${made.code}`
  const accepted = await s.call(`/api/portal/invite/${inviteToken(made.inviteUrl)}`, { password })
  assert.equal(accepted.status, 200, JSON.stringify(made))
  const reused = await s.call(`/api/portal/invite/${inviteToken(made.inviteUrl)}`, { password: 'OtraClave1' })
  assert.equal(reused.status, 410)
  const { token } = (await s.call('/api/portal/login', { code: made.code, password })).body
  return { ...made, password, token }
}
const activate = (s, b) => s.call('/api/portal/terms', { accept: true, version: 'BR-2026-12' }, b.token)

test('portal apagado por defecto: sin endpoints ni atribución, el cobro sigue igual', async () => {
  reset()
  rmSync(dataFile, { force: true })
  rmSync(portalFile(), { force: true })
  const s = await start()
  try {
    assert.equal((await s.call('/api/health')).body.brokerPortal, 'off')
    assert.equal((await s.call('/api/portal/login', { code: 'X', key: 'Y' })).status, 404)
    assert.equal((await s.call('/api/admin/program/brokers', { name: 'Ana' }, admin)).status, 404)
    assert.deepEqual((await s.call('/api/brokers/ARXXXXXX')).body, { valid: false })
    assert.equal((await s.call('/api/bookings/checkout', { ...STAY, brokerCode: 'ARXXXXXX' })).status, 200)
  } finally { await s.stop() }
})

test('alta, acceso, atribución, comisión, revisión y cambio de fechas', async () => {
  env.BROKER_PORTAL = 'on'
  reset()
  rmSync(dataFile, { force: true })
  rmSync(portalFile(), { force: true })
  let s = await start()
  let laura, ana, beto
  try {
    assert.equal((await s.call('/api/admin/program/brokers', { name: 'Ana' })).status, 401)
    laura = await newBroker(s, { name: 'Laura', role: 'manager' })
    ana = await newBroker(s, { name: 'Ana', email: 'ana@example.test', phone: '9840000001' })
    beto = await newBroker(s, { name: 'Beto' })
    assert.equal((await s.call('/api/admin/program/brokers', { name: 'Otra', role: 'manager' }, admin)).status, 409)
    assert.doesNotMatch(readFileSync(portalFile(), 'utf8'), new RegExp(ana.password))
    assert.equal((await s.call('/api/portal/login', { code: ana.code, password: beto.password })).status, 401)
    // sin aceptar condiciones no hay reporte ni atribución
    assert.equal((await s.call(`/api/brokers/${ana.code}`)).body.valid, false)
    for (const b of [laura, ana, beto]) assert.equal((await activate(s, b)).status, 200)
    assert.equal((await s.call(`/api/brokers/${ana.code}`)).body.valid, true)
    // un broker no entra al admin ni el admin al portal
    assert.equal((await s.call('/api/admin/program/report', undefined, ana.token)).status, 403)
    assert.equal((await s.call('/api/admin/pagos', undefined, laura.token)).status, 403)
    assert.equal((await s.call('/api/portal/report', undefined, admin)).status, 401)

    assert.equal((await s.call('/api/bookings/checkout', { ...STAY, acceptNonRefundable: false })).status, 400)
    const buy = (code, a, d, extra) => s.call('/api/bookings/checkout', { ...STAY, brokerCode: code, arrivalDate: a, departureDate: d, ...extra })
    await buy(ana.code, '2027-03-01', '2027-03-04')
    await buy(ana.code, '2027-03-05', '2027-03-08')
    await buy(beto.code, '2027-03-10', '2027-03-12')
    await buy(laura.code, '2027-03-14', '2027-03-16')
    await buy(beto.code, '2027-03-20', '2027-03-22') // nunca se paga
    set((w) => w.checkouts.slice(0, 4).forEach((c) => { c.status = 'CHECKOUT_COMPLETED' }))
    for (const c of read().checkouts) await notify(s, c)

    assert.equal((await s.call('/api/admin/pagos', undefined, admin)).body.rows.filter((r) => r.broker === beto.code).length, 2)
    const mine = (await s.call('/api/portal/report', undefined, ana.token)).body
    assert.equal(mine.lines.length, 2)
    assert.deepEqual(mine.lines.map((l) => l.rate), [6, 6]) // 3 + 3 noches
    assert.equal(mine.lines[0].baseCents, 600000) // 3 x 100 USD x 20, sin limpieza ni IVA
    assert.equal(mine.lines[0].brokerCents, 36000)
    assert.doesNotMatch(JSON.stringify(mine), /huesped@|520000000000|managerCents|Beto/)
    const all = (await s.call('/api/portal/report', undefined, laura.token)).body
    assert.equal(all.lines.length, 4)
    // Ana 2x(4%) + Beto 2 noches (5%) + directa 10%
    assert.equal(all.totals.find((t) => t.name === 'Laura').generatedCents, 24000 * 2 + 20000 + 40000)

    const ref = mine.lines[0].ref
    const status = (body) => s.call(`/api/admin/program/bookings/${ref}/status`, body, admin)
    assert.equal((await status({ status: 'pagada', reason: 'x' })).status, 423)
    assert.equal((await status({ status: 'elegible' })).status, 409) // mes sin cerrar
    assert.equal((await status({ status: 'retenida' })).status, 422)
    assert.equal((await status({ status: 'retenida', reason: 'revisar' })).status, 200)

    const dates = { arrivalDate: '2027-03-24', departureDate: '2027-03-27' }
    const check = (await s.call(`/api/admin/program/bookings/${ref}/date-check`, dates, admin)).body
    assert.equal(check.ok, true, check.reason)
    assert.equal(check.differenceMxn, 0)
    assert.equal((await s.call(`/api/admin/program/bookings/${ref}/date-check`, { arrivalDate: '2027-03-24', departureDate: '2027-03-29' }, admin)).body.ok, false)
    assert.equal((await s.call(`/api/admin/program/bookings/${ref}/date-change`, dates, admin)).status, 200)
    assert.equal((await s.call(`/api/admin/program/bookings/${ref}/date-check`, dates, admin)).body.ok, false)

    // desactivar corta la sesión y la atribución
    await s.call(`/api/admin/program/brokers/${beto.id}/active`, { active: false }, admin)
    assert.equal((await s.call('/api/portal/me', undefined, beto.token)).status, 401)
    assert.equal((await s.call(`/api/brokers/${beto.code}`)).body.valid, false)
  } finally { await s.stop() }

  // tras reiniciar se conserva todo; con el mes cerrado ya se puede marcar elegible
  const saved = JSON.parse(readFileSync(dataFile, 'utf8'))
  for (const v of Object.values(saved)) if (v.paidAt) v.paidAt = '2026-01-15T12:00:00Z'
  writeFileSync(dataFile, JSON.stringify(saved))
  s = await start()
  try {
    const r = (await s.call('/api/admin/program/report?month=2026-01', undefined, admin)).body
    assert.equal(r.closed, true)
    assert.equal(r.lines.length, 4)
    const ref = r.lines.find((l) => l.status === 'retenida').ref
    assert.equal((await s.call(`/api/admin/program/bookings/${ref}/status`, { status: 'elegible' }, admin)).status, 200)
    assert.equal((await s.call('/api/portal/login', { code: ana.code, password: ana.password })).status, 200)
  } finally { await s.stop() }

  // archivo de brokers dañado: programa apagado, cobro en pie, archivo intacto
  writeFileSync(portalFile(), '{roto')
  s = await start()
  try {
    assert.equal((await s.call('/api/health')).body.brokerPortal, 'off')
    assert.equal((await s.call('/api/bookings/checkout', { ...STAY, arrivalDate: '2027-03-28', departureDate: '2027-03-30' })).status, 200)
    assert.equal(readFileSync(portalFile(), 'utf8'), '{roto')
  } finally { await s.stop(); delete env.BROKER_PORTAL }
})
