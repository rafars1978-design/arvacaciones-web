import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import jwt from 'jsonwebtoken'
import pg from 'pg'

const DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://arv:arv@127.0.0.1:5432/arv'
const serverDir = fileURLToPath(new URL('..', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'ar-pg-'))
const pending = join(dir, 'pendientes.json')
const brokers = join(dir, 'brokers-v2.json')
const SECRET = 'x'.repeat(40)
const admin = jwt.sign({ role: 'admin' }, SECRET)

const available = await new Promise(async (resolve) => {
  const client = new pg.Client({ connectionString: DATABASE_URL })
  try { await client.connect(); await client.end(); resolve(true) } catch { resolve(false) }
})

test.after(() => rmSync(dir, { recursive: true, force: true }))

async function start(port) {
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: serverDir,
    env: { PATH: process.env.PATH, PORT: String(port), JWT_SECRET: SECRET, GITHUB_REPO: 'invalid/invalid', BROKER_PORTAL: 'on', PENDING_PATH: pending, DATABASE_URL, SITE_URL: 'https://www.arvacaciones.site' },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const call = async (path, body, token) => {
    const r = await fetch(`http://127.0.0.1:${port}/api${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json().catch(() => null) }
  }
  for (let i = 0; i < 80; i++) { try { await call('/health'); break } catch { await new Promise((r) => setTimeout(r, 100)) } }
  const stop = () => new Promise((r) => { if (child.exitCode !== null) return r(); child.once('exit', r); child.kill() })
  return { call, stop }
}

test('Postgres importa el JSON, sobrevive al borrar el disco y no pierde brokers ni reservas', { skip: !available }, async () => {
  const client = new pg.Client({ connectionString: DATABASE_URL })
  await client.connect()
  await client.query('DROP TABLE IF EXISTS app_documents')
  await client.end()

  writeFileSync(pending, JSON.stringify({
    'clip-keep': { bookingRef: 'ARV-KEEP', paymentRequestId: 'clip-keep', paid: true, paidAt: '2026-12-10T18:00:00Z', brokerId: 'keep', lodgingMxnCents: 100000, arrivalDate: '2027-03-01', departureDate: '2027-03-04', firstName: 'Ana', lastName: 'P', propertyName: 'Demo', createdAt: '2026-12-01T12:00:00Z' }
  }))
  writeFileSync(brokers, JSON.stringify({
    brokers: [{ id: 'keep', code: 'ARKEEP1', name: 'Broker Guardado', role: 'broker', email: '', phone: '', active: true, termsAcceptedAt: '2026-12-01T00:00:00Z', authVersion: 1, passwordSalt: 'aa', passwordHash: 'bb' }],
    notes: {}, invites: [], audit: [], payouts: [], payoutsEnabled: false
  }))

  let s = await start(4497)
  try {
    assert.equal((await s.call('/health')).body.pendingStorage, 'postgres')
    const list = (await s.call('/admin/program/brokers', undefined, admin)).body.brokers
    assert.equal(list[0].code, 'ARKEEP1')
  } finally { await s.stop() }

  rmSync(pending, { force: true })
  rmSync(brokers, { force: true })
  assert.equal(existsSync(brokers), false)

  s = await start(4498)
  try {
    const list = (await s.call('/admin/program/brokers', undefined, admin)).body.brokers
    assert.equal(list[0].name, 'Broker Guardado')
    const report = (await s.call('/admin/program/report?month=2026-12', undefined, admin)).body
    assert.equal(report.lines.length, 1)
    assert.equal(report.lines[0].ref, 'ARV-KEEP')
  } finally { await s.stop() }
})
