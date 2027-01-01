import test from 'node:test'
import jwt from 'jsonwebtoken'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const serverDir = fileURLToPath(new URL('..', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'ar-invite-'))
const stub = join(dir, 'stub.mjs')
writeFileSync(stub, `globalThis.fetch = async () => new Response('{}', { status: 404 })\n`)
const pending = join(dir, 'pendientes.json')
const portalFile = join(dir, 'brokers-v2.json')
const env = {
  PATH: process.env.PATH, JWT_SECRET: 'x'.repeat(40), GITHUB_REPO: 'invalid/invalid',
  BROKER_PORTAL: 'on', PENDING_PATH: pending, SITE_URL: 'https://www.arvacaciones.site',
  ADMIN_EMAIL: 'admin@example.test', ADMIN_PASSWORD: 'test-admin-pass'
}
const admin = jwt.sign({ role: 'admin' }, env.JWT_SECRET)
let port = 4397

async function start() {
  const p = port++
  const child = spawn(process.execPath, ['--import', pathToFileURL(stub).href, 'src/index.js'], { cwd: serverDir, env: { ...env, PORT: String(p) }, stdio: ['ignore', 'pipe', 'pipe'] })
  const base = `http://127.0.0.1:${p}`
  const http = (await import('node:http')).default
  const call = (path, body, token) => new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body)
    const req = http.request(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } }, (res) => {
      let out = ''
      res.on('data', (d) => { out += d })
      res.on('end', () => { let j = null; try { j = JSON.parse(out) } catch {} resolve({ status: res.statusCode, body: j, raw: out }) })
    })
    req.on('error', reject)
    if (data) req.write(data)
    req.end()
  })
  for (let i = 0; i < 100; i++) { try { await call('/api/health'); break } catch { await new Promise((r) => setTimeout(r, 100)) } }
  const stop = () => new Promise((r) => { if (child.exitCode !== null) return r(); child.once('exit', r); child.kill() })
  return { call, stop }
}

const tokenOf = (url) => String(url).split('/invitar/')[1]
test.after(() => rmSync(dir, { recursive: true, force: true }))

test('Laura registra brokers, la invitación caduca y es de un solo uso, y el restablecimiento usa el mismo mecanismo', async () => {
  rmSync(portalFile, { force: true })
  let s = await start()
  try {
    const lauraMade = (await s.call('/api/admin/program/brokers', { name: 'Laura', role: 'manager', email: 'laura@example.test' }, admin)).body
    assert.ok(lauraMade.inviteUrl)
    assert.equal(lauraMade.key, undefined)
    const lauraPass = 'LauraClave1'
    assert.equal((await s.call(`/api/portal/invite/${tokenOf(lauraMade.inviteUrl)}`, { password: lauraPass })).status, 200)
    const lauraLogin = (await s.call('/api/portal/login', { code: lauraMade.code, password: lauraPass })).body
    await s.call('/api/portal/terms', { accept: true, version: 'BR-2026-12' }, lauraLogin.token)

    assert.equal((await s.call('/api/portal/brokers', { name: 'Ana' }, lauraLogin.token)).status, 201)
    const ana = (await s.call('/api/portal/brokers', undefined, lauraLogin.token)).body.brokers.find((b) => b.name === 'Ana')
    const resent = (await s.call(`/api/portal/brokers/${ana.id}/invite`, {}, lauraLogin.token)).body
    assert.equal(resent.emailed, false)
    assert.match(resent.inviteUrl, /\/#\/portal\/invitar\//)
    assert.equal((await s.call('/api/portal/login', { code: ana.code, password: 'cualquier' })).status, 401)

    const preview = (await s.call(`/api/portal/invite/${tokenOf(resent.inviteUrl)}`)).body
    assert.equal(preview.valid, true)
    assert.equal(preview.code, ana.code)
    assert.equal((await s.call(`/api/portal/invite/${tokenOf(resent.inviteUrl)}`, { password: 'corta' })).status, 422)
    const accepted = await s.call(`/api/portal/invite/${tokenOf(resent.inviteUrl)}`, { password: 'AnaClave12' })
    assert.equal(accepted.status, 200)
    assert.equal((await s.call(`/api/portal/invite/${tokenOf(resent.inviteUrl)}`, { password: 'AnaClave12' })).status, 410)
    assert.equal((await s.call('/api/portal/login', { code: ana.code, password: 'AnaClave12' })).status, 200)
    const stored = readFileSync(portalFile, 'utf8')
    assert.doesNotMatch(stored, /AnaClave12/)
    assert.doesNotMatch(stored, new RegExp(tokenOf(resent.inviteUrl)))

    const brokerLogin = (await s.call('/api/portal/login', { code: ana.code, password: 'AnaClave12' })).body
    assert.equal((await s.call('/api/portal/brokers', { name: 'Beto' }, brokerLogin.token)).status, 403)

    const reset = (await s.call(`/api/portal/brokers/${ana.id}/invite`, {}, lauraLogin.token)).body
    assert.equal(reset.purpose, 'reset')
    assert.equal((await s.call(`/api/portal/invite/${tokenOf(reset.inviteUrl)}`, { password: 'AnaNueva99' })).status, 200)
    assert.equal((await s.call('/api/portal/login', { code: ana.code, password: 'AnaClave12' })).status, 401)
    assert.equal((await s.call('/api/portal/login', { code: ana.code, password: 'AnaNueva99' })).status, 200)
  } finally { await s.stop() }

  const data = JSON.parse(readFileSync(portalFile, 'utf8'))
  const pendingInvite = data.invites.find((i) => !i.usedAt) || data.invites[0]
  pendingInvite.usedAt = null
  pendingInvite.expiresAt = '2020-01-01T00:00:00.000Z'
  const expiredToken = 'caducado-de-prueba'
  pendingInvite.tokenHash = (await import('node:crypto')).createHash('sha256').update(expiredToken).digest('hex')
  writeFileSync(portalFile, JSON.stringify(data))
  s = await start()
  try {
    assert.equal((await s.call(`/api/portal/invite/${expiredToken}`)).status, 410)
    assert.equal((await s.call(`/api/portal/invite/${expiredToken}`, { password: 'OtraClave1' })).status, 410)
  } finally { await s.stop() }
})
