// Conteo de lo que llega de redes: visitas, contactos y reservas por publicación.
// Solo sumas por origen: no guarda IP, navegador ni datos personales.
import { readFile, writeFile, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'

// fb | ig, opcionalmente con el día de la publicación (MMDD)
const ORIGIN = /^(fb|ig)(-(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01]))?$/
const EVENTS = ['visita', 'whatsapp', 'formulario', 'reserva_iniciada']

export const cleanOrigin = (value) => (ORIGIN.test(String(value || '')) ? String(value) : '')

export async function createSocial({ pendingPath, store }) {
  const dir = dirname(pendingPath)
  const file = join(dir, 'social.json')
  const read = async (path, empty) => {
    try { return JSON.parse(await readFile(path, 'utf-8')) } catch (err) {
      if (err.code === 'ENOENT') return empty
      throw err // archivo dañado: mejor no arrancar que sobrescribirlo
    }
  }
  const data = store ? await store.get('social') : await read(file, { counts: {}, leads: [], imported: false })
  let saving = Promise.resolve(true)
  // Devuelve false si no se pudo escribir: la web abre WhatsApp
  const save = () => (saving = saving.then(async () => {
    if (store) await store.set('social', data)
    else {
      await writeFile(`${file}.tmp`, JSON.stringify(data), { encoding: 'utf-8', mode: 0o600 })
      await rename(`${file}.tmp`, file)
    }
    return true
  }).catch((err) => { console.error('[Social] no se pudo guardar:', err.message); return false }))

  // Mensajes rescatados del archivo anterior (copiado al disco antes de publicar): se suman una sola vez
  if (!data.imported) {
    const old = await read(join(dir, 'inquiries-recovered.json'), null)
    if (old) {
      for (const m of old) data.leads.push({ at: m.createdAt || '', origin: '', name: String(m.name || ''), email: String(m.email || ''), phone: String(m.phone || ''),
        checkin: String(m.checkin || ''), checkout: String(m.checkout || ''), guests: String(m.guests || ''), message: String(m.message || '') })
      data.imported = true
      await save()
    }
  }

  const count = (origin, event) => {
    if (!cleanOrigin(origin) || !EVENTS.includes(event)) return false
    const row = (data.counts[origin] ||= {})
    row[event] = (row[event] || 0) + 1
    save()
    return true
  }

  // Mensajes del formulario: antes se perdían con cada reinicio y nadie los veía
  const addLead = async (payload) => {
    const text = (v, n) => String(v || '').slice(0, n)
    const origin = cleanOrigin(payload.origin)
    if (!text(payload.phone, 40).trim() && !text(payload.email, 150).trim()) throw Object.assign(new Error('Falta teléfono o correo.'), { status: 400 })
    const now = Date.now()
    recent = recent.filter((t) => now - t < 60000)
    if (recent.length >= 20) throw Object.assign(new Error('Demasiados mensajes seguidos.'), { status: 429 })
    recent.push(now)
    const lead = {
      at: new Date().toISOString(), origin,
      name: text(payload.name, 100), email: text(payload.email, 150), phone: text(payload.phone, 40),
      checkin: text(payload.checkin, 10), checkout: text(payload.checkout, 10), guests: text(payload.guests, 10),
      message: text(payload.message, 1000)
    }
    data.leads.unshift(lead)
    data.leads.length = Math.min(data.leads.length, 5000)
    // Sin confirmación de disco no se responde "enviado": la web abre WhatsApp
    if (!(await save())) {
      data.leads = data.leads.filter((l) => l !== lead)
      throw new Error('No se pudo guardar el mensaje.')
    }
    if (origin) count(origin, 'formulario')
  }
  let recent = []

  const report = (pending) => {
    const rows = {}
    const row = (o) => (rows[o] ||= { origin: o, visita: 0, whatsapp: 0, formulario: 0, reserva_iniciada: 0, reservas: 0, mxn: 0 })
    for (const [o, c] of Object.entries(data.counts)) Object.assign(row(o), c)
    for (const p of pending) {
      if (!p.origin || !p.paid) continue
      const r = row(p.origin)
      r.reservas += 1
      r.mxn += Number(p.amountMxn) || 0
    }
    return { rows: Object.values(rows).sort((a, b) => a.origin.localeCompare(b.origin)), leads: data.leads.slice(0, 100), total: data.leads.length }
  }

  return { count, addLead, report, saved: () => saving }
}
