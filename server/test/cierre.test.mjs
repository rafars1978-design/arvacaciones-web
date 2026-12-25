// Arranca el servidor REAL (src/index.js) sin claves y sin salida a internet, y prueba los bloqueos.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import jwt from 'jsonwebtoken'

const SECRET = 'staging-only-secret-0123456789-abcdefghij'
const serverDir = fileURLToPath(new URL('..', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'ar-srv-'))
// Toda salida externa queda simulada: solo responde el tipo de cambio
const stub = join(dir, 'stub.mjs')
writeFileSync(stub, `globalThis.fetch = async (url) => String(url).startsWith('https://open.er-api.com/')
  ? new Response(JSON.stringify({ rates: { MXN: 20.123456 } }), { headers: { 'content-type': 'application/json' } })
  : Promise.reject(new Error('salida bloqueada: ' + url))\n`)

const baseEnv = { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, TEMP: dir, TMP: dir, JWT_SECRET: SECRET, GITHUB_REPO: 'invalid/invalid' }
let port = 4197

async function start(extra) {
  const p = port++
  const child = spawn(process.execPath, ['--import', pathToFileURL(stub).href, 'src/index.js'], { cwd: serverDir, env: { ...baseEnv, PORT: String(p), ...extra }, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  child.stdout.on('data', (d) => { log += d })
  child.stderr.on('data', (d) => { log += d })
  const base = `http://127.0.0.1:${p}/api`
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) return { child, exited: child.exitCode, log: () => log }
    try { await (await fetch(`${base}/health`)).json(); break } catch { await new Promise((r) => setTimeout(r, 100)) }
  }
  const call = async (method, path, token, body) => {
    const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
    return { status: r.status, body: await r.json().catch(() => null) }
  }
  const stop = () => new Promise((r) => { if (child.exitCode !== null) return r(); child.once('exit', r); child.kill() })
  return { child, call, stop, log: () => log }
}

const admin = jwt.sign({ role: 'admin' }, SECRET)
const broker = jwt.sign({ role: 'broker', sub: 'B1' }, SECRET)
test.after(() => rmSync(dir, { recursive: true, force: true }))

test('programa apagado (como producción): el antiguo está cerrado en el servidor', async () => {
  const s = await start({})
  try {
    for (const path of ['/admin/brokers', '/admin/brokers/pay']) {
      assert.equal((await s.call('POST', path, null, { name: 'x', percent: 10, reservationId: 1 })).status, 401)
      assert.equal((await s.call('POST', path, broker, { name: 'x' })).status, 403)
      assert.equal((await s.call('POST', path, admin, { name: 'María', percent: 10, reservationId: 1 })).status, 423)
    }
    for (const path of ['/properties/admin', '/admin/catalog', '/admin/brokers', '/admin/brokers/report']) {
      assert.equal((await s.call('GET', path, broker)).status, 403, path)
      assert.equal((await s.call('GET', path, jwt.sign({}, SECRET))).status, 403, path)
      assert.equal((await s.call('GET', path)).status, 401, path)
    }
    assert.equal((await s.call('GET', '/admin/brokers', admin)).status, 200)
    assert.deepEqual((await s.call('GET', '/brokers/PRUEBA_SISTEMA-10-99D11F')).body, { valid: false })
    assert.equal((await s.call('GET', '/health')).status, 200)
  } finally { await s.stop() }
})

