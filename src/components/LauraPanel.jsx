import React, { useState } from 'react'
import { call, download, mxn, STATUS, waShare } from '../lib/portal'

const card = 'bg-white rounded-3xl p-5 md:p-6 shadow-sm'
const input = 'rounded-xl border border-border px-3 py-2 text-sm bg-white'
const chip = {
  cobro_pendiente: 'bg-amber-50 text-amber-800',
  pendiente: 'bg-stone-100 text-stone-700',
  retenida: 'bg-orange-50 text-orange-800',
  elegible: 'bg-emerald-50 text-emerald-800',
  pagada: 'bg-primary/10 text-primary',
  anulada: 'bg-red-50 text-red-700'
}

function LauraPanel({ token, me, report, brokers, month, onMonth, onReload, error, setError }) {
  const [form, setForm] = useState({ name: '', email: '', phone: '' })
  const [invite, setInvite] = useState(null)
  const [pay, setPay] = useState({ brokerId: '', paidAt: '', reference: '' })
  const laura = report?.settlements?.find((s) => s.role === 'manager') || report?.totals?.find((t) => t.name === me.name)
  const paid = laura?.paidCents || 0
  const pending = (laura?.generatedCents || 0) - paid
  const copy = async (text) => { try { await navigator.clipboard.writeText(text) } catch { setError('Copia el enlace a mano.') } }

  const create = async (e) => {
    e.preventDefault()
    try {
      setError('')
      setInvite(await call('/portal/brokers', token, form))
      setForm({ name: '', email: '', phone: '' })
      await onReload()
    } catch (err) { setError(err.message) }
  }
  const resend = async (b) => {
    try {
      setError('')
      setInvite(await call(`/portal/brokers/${b.id}/invite`, token, {}))
    } catch (err) { setError(err.message) }
  }
  const markPaid = async (brokerId) => {
    try {
      setError('')
      await call('/portal/payouts', token, { brokerId, month, paidAt: pay.paidAt, reference: pay.reference })
      setPay({ brokerId: '', paidAt: '', reference: '' })
      await onReload()
    } catch (err) { setError(err.message) }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div>
          <div className="text-primary text-xs font-semibold tracking-[0.18em] uppercase">Corte de comisiones</div>
          <h2 className="font-display text-3xl font-bold">Panel de Laura</h2>
          <p className="text-sm text-muted mt-1">Las noches cobradas en el mes fijan el porcentaje de todas las reservas de ese mes.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input type="month" className={input} value={month} onChange={(e) => e.target.value && onMonth(e.target.value)} />
          <button className="rounded-xl border border-border bg-white px-4 py-2 text-sm" onClick={() => download(`/portal/report.csv?month=${month}`, token, `comisiones-${month}.csv`).catch((err) => setError(err.message))}>Exportar CSV</button>
        </div>
      </div>

      <div className="rounded-2xl bg-amber-50 text-amber-950 text-sm px-4 py-3">
        {report?.closed ? 'Mes cerrado: el porcentaje ya no cambia.' : 'Mes en curso: el porcentaje es provisional hasta que termine el mes.'} La base es el hospedaje en pesos, sin limpieza ni IVA. Los pagos {report?.payoutsEnabled ? 'están autorizados' : 'siguen bloqueados hasta que el administrador los active'}.
      </div>

      {error && <div className="rounded-xl bg-red-50 text-red-600 px-4 py-3 text-sm">{error}</div>}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          ['Mes de cobro', month, report?.closed ? 'Corte cerrado' : 'Corte en curso'],
          ['Comisión Laura', mxn(laura?.generatedCents), 'Hospedaje cobrado elegible'],
          ['Pagada', mxn(paid), 'Con fecha y referencia'],
          ['Por pagar', mxn(pending), 'Pendiente, retenida o elegible']
        ].map(([label, value, hint]) => (
          <div key={label} className={card}>
            <div className="text-xs text-muted">{label}</div>
            <div className="font-display text-2xl font-bold mt-1">{value}</div>
            <div className="text-xs text-muted mt-1">{hint}</div>
          </div>
        ))}
      </div>

      <section className={card}>
        <div className="flex items-center justify-between gap-3 mb-4">
          <h3 className="font-display text-2xl font-bold">Liquidación por broker</h3>
          <span className="text-xs rounded-full bg-beige px-3 py-1">{month}</span>
        </div>
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {(report?.settlements || []).map((s) => (
            <div key={s.id} className="rounded-2xl border border-border p-4">
              <div className="font-semibold">{s.name}</div>
              <div className="text-xs text-muted">{s.nights} noches · {s.role === 'manager' ? '10% en venta directa y el resto hasta 10%' : `${s.rate}%`} · vendido {mxn(s.soldCents)}</div>
              <div className="font-display text-2xl font-bold mt-2">{mxn(s.generatedCents)}</div>
              <dl className="mt-3 space-y-1 text-sm">
                {[['Pagada', s.paidCents], ['Por pagar', s.eligibleCents], ['Retenida por revisión', s.heldCents], ['Pendiente de revisar', s.pendingCents]].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3"><dt className="text-muted">{k}</dt><dd>{mxn(v)}</dd></div>
                ))}
              </dl>
              {report?.payoutsEnabled && s.eligibleCents > 0 && (
                <button className="mt-3 text-sm underline text-primary" onClick={() => setPay({ ...pay, brokerId: s.id })}>Marcar pagada</button>
              )}
            </div>
          ))}
        </div>
        {pay.brokerId && (
          <div className="mt-4 rounded-2xl bg-beige p-4 flex flex-wrap gap-2 items-end">
            <label className="text-sm">Fecha de pago<input type="date" className={`${input} block mt-1`} value={pay.paidAt} onChange={(e) => setPay({ ...pay, paidAt: e.target.value })} /></label>
            <label className="text-sm">Referencia<input className={`${input} block mt-1`} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} placeholder="Transferencia o folio" /></label>
            <button className="rounded-xl bg-primary text-white px-4 py-2 text-sm font-semibold" onClick={() => markPaid(pay.brokerId)}>Confirmar pago</button>
            <button className="text-sm underline" onClick={() => setPay({ brokerId: '', paidAt: '', reference: '' })}>Cancelar</button>
          </div>
        )}
        <p className="text-xs text-muted mt-4">El porcentaje 5/6/7/8 se aplica retroactivamente a todas las noches del mes de cobro completo. Laura recibe el diferencial hasta 10% o 10% por su venta directa.</p>
      </section>

      <section className={card}>
        <h3 className="font-display text-2xl font-bold mb-1">Venta, cobro y llegada</h3>
        <p className="text-sm text-muted mb-4">Reservas atribuidas. El cobro incompleto no suma noches ni comisión.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted border-b border-border">
                <th className="py-2 pr-3">Reserva / broker</th>
                <th className="py-2 pr-3">Venta</th>
                <th className="py-2 pr-3">Cobro completo</th>
                <th className="py-2 pr-3">Llegada</th>
                <th className="py-2 pr-3 text-right">Noches</th>
                <th className="py-2">Estado</th>
              </tr>
            </thead>
            <tbody>
              {(report?.attributed || []).map((l) => (
                <tr key={l.ref} className="border-b border-border/60">
                  <td className="py-2 pr-3"><div className="font-mono text-xs">{l.ref}</div><div className="text-muted">{l.broker}</div></td>
                  <td className="py-2 pr-3 whitespace-nowrap">{l.soldOn || '—'}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{l.paidOn || 'Pendiente'}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{l.arrival}</td>
                  <td className="py-2 pr-3 text-right">{l.nights}</td>
                  <td className="py-2"><span className={`inline-block rounded-full px-2 py-0.5 text-xs ${chip[l.status] || 'bg-beige'}`}>{STATUS[l.status] || l.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className={card}>
        <h3 className="font-display text-2xl font-bold mb-1">Reversión y diferencias cobradas</h3>
        {(report?.reversals || []).length === 0 && <p className="text-sm text-muted">Sin ajustes en este mes.</p>}
        {(report?.reversals || []).map((l) => (
          <div key={l.ref} className="text-sm border-b border-border/60 py-2">
            <span className="font-mono text-xs">{l.ref}</span> · {l.broker} · {STATUS[l.status]} {l.reason ? `· ${l.reason}` : ''} {l.refundedLodgingCents ? `· reembolso ${mxn(l.refundedLodgingCents)}` : ''} {l.changed ? '· cambio de fechas' : ''}
          </div>
        ))}
      </section>

      <section className={card}>
        <h3 className="font-display text-2xl font-bold mb-1">Alta de brokers</h3>
        <p className="text-sm text-muted mb-4">Tú registras al broker. Si hay correo configurado se envía la invitación; si no, copias el enlace y lo mandas por WhatsApp. El enlace caduca y solo se usa una vez.</p>
        <form onSubmit={create} className="flex flex-wrap gap-2 mb-4">
          <input className={input} placeholder="Nombre" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className={input} placeholder="Correo" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <input className={input} placeholder="Teléfono" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <button className="rounded-xl bg-primary text-white px-4 py-2 text-sm font-semibold">Registrar broker</button>
        </form>
        {invite?.inviteUrl && (
          <div className="rounded-2xl bg-beige p-4 text-sm mb-4 space-y-2">
            <strong>{invite.emailed ? `Invitación enviada a ${invite.name}.` : `Copia este enlace y envíaselo a ${invite.name}.`}</strong>
            <div className="font-mono break-all">{invite.inviteUrl}</div>
            <div className="flex flex-wrap gap-3">
              <button className="underline" onClick={() => copy(invite.inviteUrl)}>Copiar enlace</button>
              <a className="underline" href={waShare(`Hola ${invite.name}, te damos de alta en AR Vacaciones. Crea tu contraseña aquí: ${invite.inviteUrl}`)} target="_blank" rel="noopener noreferrer">Enviar por WhatsApp</a>
            </div>
          </div>
        )}
        <ul className="text-sm space-y-2">
          {(brokers || []).filter((b) => b.role === 'broker').map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2">
              <strong>{b.name}</strong> <span className="font-mono text-xs">{b.code}</span>
              <span className="text-muted">{b.hasPassword ? 'con contraseña' : 'invitación pendiente'}{b.active ? '' : ' · desactivado'}</span>
              <button className="text-xs underline" onClick={() => resend(b)}>{b.hasPassword ? 'Restablecer contraseña' : 'Reenviar invitación'}</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

export default LauraPanel
