import React, { useState } from 'react'
import { Copy, MessageCircle } from 'lucide-react'
import { mxn, STATUS, TIERS, waShare } from '../lib/portal'

const card = 'bg-white rounded-3xl p-5 md:p-6 shadow-sm'

function BrokerDashboard({ me, report, month, onMonth }) {
  const [copied, setCopied] = useState('')
  const nights = report?.nights?.[me.id] || 0
  const rate = report?.rates?.[me.id] || 0
  const total = report?.totals?.[0] || { generatedCents: 0, pendingCents: 0, heldCents: 0, eligibleCents: 0, paidCents: 0 }
  const pending = (total.pendingCents || 0) + (total.heldCents || 0) + (total.eligibleCents || 0)
  const copy = async (text, key) => {
    try { await navigator.clipboard.writeText(text); setCopied(key) } catch { setCopied('') }
  }

  return (
    <div className="space-y-6">
      <section className={`${card} border border-primary/20`}>
        <div className="text-primary text-xs font-semibold tracking-[0.18em] uppercase">Tu enlace de referido</div>
        <h2 className="font-display text-2xl font-bold mt-1">Compártelo con tus clientes</h2>
        <p className="text-sm text-muted mt-1">La primera visita con tu código queda atribuida 30 días, también si vuelven por otro subdominio.</p>
        <div className="mt-4 rounded-2xl bg-beige px-4 py-3 font-mono text-sm break-all">{me.link}</div>
        <div className="mt-4 flex flex-wrap gap-3">
          <button onClick={() => copy(me.link, 'link')} className="inline-flex items-center gap-2 rounded-xl bg-primary hover:bg-primary-hover text-white px-5 py-3 font-semibold">
            <Copy className="w-4 h-4" /> {copied === 'link' ? 'Copiado' : 'Copiar enlace'}
          </button>
          <a href={waShare(`Reserva con AR Vacaciones: ${me.link}`)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-[#25D366] text-white px-5 py-3 font-semibold">
            <MessageCircle className="w-4 h-4" /> Compartir por WhatsApp
          </a>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm text-muted">Mes de cobro
          <input type="month" className="ml-3 rounded-xl border border-border px-3 py-2" value={month} onChange={(e) => e.target.value && onMonth(e.target.value)} />
        </label>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          ['Noches este mes', String(nights), 'Cobradas y atribuidas a ti'],
          ['Tramo actual', `${rate}%`, TIERS.find((t) => t.rate === `${rate}%`)?.nights || 'Sin noches aún'],
          ['Comisión generada', mxn(total.generatedCents), 'Sobre hospedaje, sin limpieza ni IVA'],
          ['Pagada / pendiente', `${mxn(total.paidCents)}`, `Pendiente ${mxn(pending)}`]
        ].map(([label, value, hint]) => (
          <div key={label} className={card}>
            <div className="text-xs text-muted">{label}</div>
            <div className="font-display text-2xl font-bold mt-1">{value}</div>
            <div className="text-xs text-muted mt-1">{hint}</div>
          </div>
        ))}
      </div>

      <section className={card}>
        <h3 className="font-display text-xl font-bold mb-3">Reservas atribuidas</h3>
        {!report && <p className="text-sm text-muted">Cargando…</p>}
        {report && (report.attributed || report.lines).length === 0 && <p className="text-sm text-muted">Aún no hay reservas con tu enlace este mes.</p>}
        {report && (report.attributed || report.lines).length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted border-b border-border">
                  <th className="py-2 pr-3">Reserva</th>
                  <th className="py-2 pr-3">Cobro</th>
                  <th className="py-2 pr-3">Llegada</th>
                  <th className="py-2 pr-3 text-right">Noches</th>
                  <th className="py-2 pr-3 text-right">Comisión</th>
                  <th className="py-2">Estado</th>
                </tr>
              </thead>
              <tbody>
                {(report.attributed || report.lines).map((l) => (
                  <tr key={l.ref} className="border-b border-border/60">
                    <td className="py-2 pr-3"><div className="font-mono text-xs">{l.ref}</div><div>{l.guest} · {l.property}</div></td>
                    <td className="py-2 pr-3 whitespace-nowrap">{l.paidOn || 'Pendiente'}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{l.arrival}</td>
                    <td className="py-2 pr-3 text-right">{l.nights}</td>
                    <td className="py-2 pr-3 text-right">{l.paid ? `${mxn(l.brokerCents)} (${l.rate}%)` : '—'}</td>
                    <td className="py-2">{STATUS[l.status] || l.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

export default BrokerDashboard
