import React, { useCallback, useEffect, useState } from 'react'
import CommissionReport from './CommissionReport'
import { call, currentMonth, download, waShare } from '../lib/portal'

const input = 'rounded-xl border border-border px-3 py-2 text-sm'
const small = 'text-xs underline mr-3'

// Alta de brokers y revisión manual de comisiones
function ProgramPanel({ token }) {
  const [brokers, setBrokers] = useState(null)
  const [report, setReport] = useState(null)
  const [audit, setAudit] = useState([])
  const [month, setMonth] = useState(currentMonth())
  const [form, setForm] = useState({ name: '', email: '', phone: '', role: 'broker' })
  const [change, setChange] = useState({ ref: '', arrivalDate: '', departureDate: '', reference: '' })
  const [result, setResult] = useState(null)
  const [access, setAccess] = useState(null)
  const [error, setError] = useState('')
  const [payoutsEnabled, setPayoutsEnabled] = useState(false)

  const run = async (fn) => { try { setError(''); await fn() } catch (err) { setError(err.message) } }
  const load = useCallback(() => run(async () => {
    const list = await call('/admin/program/brokers', token)
    setBrokers(list.brokers)
    setPayoutsEnabled(Boolean(list.payoutsEnabled))
    setReport(await call(`/admin/program/report?month=${month}`, token))
    setAudit((await call('/admin/program/audit', token)).audit || [])
  }), [token, month])
  useEffect(() => { load() }, [load])

  const create = (e) => {
    e.preventDefault()
    run(async () => {
      setAccess(await call('/admin/program/brokers', token, form))
      setForm({ name: '', email: '', phone: '', role: 'broker' })
      await load()
    })
  }
  const invite = (b) => run(async () => setAccess(await call(`/admin/program/brokers/${b.id}/invite`, token, {})))
  const toggle = (b) => run(async () => { await call(`/admin/program/brokers/${b.id}/active`, token, { active: !b.active }); await load() })
  const setStatus = (l, status) => run(async () => {
    const body = { status }
    if (status !== 'elegible') {
      body.reason = window.prompt('Motivo:')
      if (!body.reason) return
    }
    if (status === 'retenida') {
      const refunded = window.prompt('Hospedaje reembolsado en pesos (0 si nada):', '0')
      if (refunded === null) return
      body.refundedLodgingMxn = Number(refunded)
    }
    await call(`/admin/program/bookings/${l.ref}/status`, token, body)
    await load()
  })
  const dates = (path) => run(async () => {
    const r = await call(`/admin/program/bookings/${change.ref.trim()}/${path}`, token, change)
    setResult(path === 'date-check' ? r : { done: true })
    await load()
  })
  const togglePayouts = () => run(async () => {
    const r = await call('/admin/program/payouts-enabled', token, { enabled: !payoutsEnabled })
    setPayoutsEnabled(r.payoutsEnabled)
    await load()
  })

  if (!brokers) return error.includes('no está disponible') ? null : <p className="text-sm text-muted">{error || 'Cargando programa de brokers…'}</p>

  return (
    <div className="rounded-3xl bg-white border border-border p-6 md:p-8 space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-foreground">Programa de brokers</h2>
        <p className="text-sm text-muted mt-1">Alta por invitación, comisiones y revisión. Los pagos los autoriza el administrador; Laura registra fecha y referencia.</p>
      </div>
      {error && <div className="rounded-xl bg-red-50 text-red-600 px-4 py-3 text-sm">{error}</div>}

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <button className="rounded-xl border border-border px-4 py-2" onClick={togglePayouts}>{payoutsEnabled ? 'Bloquear pagos de comisión' : 'Autorizar pagos de comisión'}</button>
        <span className="text-muted">{payoutsEnabled ? 'Laura ya puede marcar comisiones pagadas.' : 'Los pagos siguen bloqueados.'}</span>
      </div>

      <form onSubmit={create} className="flex flex-wrap gap-2">
        <input className={input} placeholder="Nombre" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input className={input} placeholder="Correo" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <input className={input} placeholder="Teléfono" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <select className={input} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
          <option value="broker">Broker</option>
          <option value="manager">Laura</option>
        </select>
        <button className="rounded-xl bg-primary text-white px-4 py-2 text-sm font-semibold">Dar de alta</button>
      </form>
      {access?.inviteUrl && (
        <div className="rounded-xl bg-beige p-4 text-sm space-y-1">
          <strong>{access.emailed ? `Invitación enviada a ${access.name}.` : `Copia este enlace para ${access.name}. Caduca y solo se usa una vez.`}</strong>
          <div className="font-mono break-all">{access.inviteUrl}</div>
          <div>Código: {access.code}</div>
          <a className="underline" href={waShare(`Hola ${access.name}, crea tu contraseña de broker aquí: ${access.inviteUrl}`)} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>
        </div>
      )}
      {brokers.length > 0 && (
        <ul className="text-sm space-y-1">
          {brokers.map((b) => (
            <li key={b.id}>
              <strong>{b.name}</strong> <span className="font-mono text-xs">{b.code}</span> {b.role === 'manager' ? '· Laura' : ''} {b.active ? '' : '· desactivado'} {b.hasPassword ? '' : '· invitación pendiente'} {b.termsAcceptedAt ? '' : '· aún no acepta condiciones'}{' '}
              <button className={small} onClick={() => invite(b)}>{b.hasPassword ? 'Restablecer contraseña' : 'Nueva invitación'}</button>
              <button className={small} onClick={() => toggle(b)}>{b.active ? 'Desactivar' : 'Activar'}</button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-3 text-sm">Mes de cobro
          <input type="month" className={input} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </label>
        <button className="rounded-xl border border-border px-4 py-2 text-sm" onClick={() => download(`/admin/program/report.csv?month=${month}`, token, `comisiones-${month}.csv`).catch((err) => setError(err.message))}>Exportar CSV</button>
      </div>
      <CommissionReport report={report} manager actions={(l) => (
        <div className="mt-1">
          <button className={small} onClick={() => setStatus(l, 'elegible')}>Elegible</button>
          <button className={small} onClick={() => setStatus(l, 'retenida')}>Retener</button>
          <button className={small} onClick={() => setStatus(l, 'anulada')}>Anular</button>
          <button className={small} onClick={() => { setChange({ ref: l.ref, arrivalDate: '', departureDate: '', reference: '' }); setResult(null) }}>Cambiar fechas</button>
        </div>
      )} />

      <div className="space-y-2 text-sm">
        <h3 className="font-semibold">Cambio de fechas (mínimo 72 horas antes)</h3>
        <div className="flex flex-wrap gap-2">
          <input className={input} placeholder="Referencia ARV-" value={change.ref} onChange={(e) => { setChange({ ...change, ref: e.target.value }); setResult(null) }} />
          <input className={input} type="date" value={change.arrivalDate} onChange={(e) => { setChange({ ...change, arrivalDate: e.target.value }); setResult(null) }} />
          <input className={input} type="date" value={change.departureDate} onChange={(e) => { setChange({ ...change, departureDate: e.target.value }); setResult(null) }} />
          <button className="rounded-xl border border-border px-4 py-2" onClick={() => dates('date-check')}>Revisar</button>
        </div>
        {result?.ok === false && <p className="text-red-600">{result.reason}</p>}
        {result?.ok && (
          <div className="space-y-2">
            <p>Disponible. Diferencia a cobrar: {result.differenceMxn.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })}{result.cheaper ? ' (las nuevas fechas son más baratas: no hay devolución)' : ''}. Cóbrala en Clip y cambia la reserva en Smoobu antes de registrar.</p>
            <input className={input} placeholder="Recibo de la diferencia" value={change.reference} onChange={(e) => setChange({ ...change, reference: e.target.value })} />{' '}
            <button className="rounded-xl bg-primary text-white px-4 py-2" onClick={() => dates('date-change')}>Ya cambié Smoobu, registrar</button>
          </div>
        )}
        {result?.done && <p>Cambio registrado.</p>}
      </div>

      <div className="text-sm">
        <h3 className="font-semibold mb-2">Bitácora</h3>
        {audit.length === 0 && <p className="text-muted">Aún no hay movimientos.</p>}
        <ul className="space-y-1 text-muted">
          {audit.slice(0, 12).map((a, i) => <li key={`${a.at}-${i}`}>{a.at.slice(0, 16).replace('T', ' ')} · {a.action}</li>)}
        </ul>
      </div>
    </div>
  )
}

export default ProgramPanel
