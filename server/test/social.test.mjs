import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSocial, cleanOrigin } from '../src/social.js'

test('cuenta por origen, guarda mensajes y sobrevive a un reinicio', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ar-social-'))
  try {
    const pendingPath = join(dir, 'pendientes.json')
    const s = await createSocial({ pendingPath })
    assert.equal(cleanOrigin('fb-1228'), 'fb-1228')
    for (const bad of ['tiktok', 'fb-9999', '__proto__', 'fb-1228x']) assert.equal(s.count(bad, 'visita'), false)
    assert.equal(s.count('fb-1228', 'comprar'), false)
    s.count('fb-1228', 'visita'); s.count('fb-1228', 'visita'); s.count('ig', 'whatsapp')
    await s.addLead({ name: 'Persona de prueba', phone: '000', origin: 'ig', extra: 'no se guarda' })
    await s.saved()
    const after = await createSocial({ pendingPath })
    const r = after.report([{ origin: 'fb-1228', paid: true, amountMxn: 100 }, { origin: 'fb-1228', paid: false, amountMxn: 50 }])
    assert.deepEqual(r.rows.find((x) => x.origin === 'fb-1228'), { origin: 'fb-1228', visita: 2, whatsapp: 0, formulario: 0, reserva_iniciada: 0, reservas: 1, mxn: 100 })
    assert.equal(r.rows.find((x) => x.origin === 'ig').formulario, 1)
    assert.equal(r.leads.length, 1)
    assert.equal('extra' in r.leads[0], false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('no confirma sin disco, exige un contacto y recupera los mensajes antiguos una vez', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ar-social-'))
  try {
    const pendingPath = join(dir, 'pendientes.json')
    writeFileSync(join(dir, 'inquiries-recovered.json'), JSON.stringify([{ createdAt: '2026-12-01T00:00:00Z', name: 'Antiguo de prueba', phone: '000' }]))
    const s = await createSocial({ pendingPath })
    assert.equal(s.report([]).total, 1)
    await assert.rejects(s.addLead({ name: 'sin contacto' }), { status: 400 })
    mkdirSync(join(dir, 'social.json.tmp')) // bloquea la escritura
    await assert.rejects(s.addLead({ name: 'Prueba', phone: '000' }))
    assert.equal(s.report([]).total, 1)
    rmSync(join(dir, 'social.json.tmp'), { recursive: true })
    assert.equal((await createSocial({ pendingPath })).report([]).total, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('frena una avalancha de mensajes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ar-social-'))
  try {
    const s = await createSocial({ pendingPath: join(dir, 'p.json') })
    for (let i = 0; i < 20; i++) await s.addLead({ phone: '000' })
    await assert.rejects(s.addLead({ phone: '000' }), { status: 429 })
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
