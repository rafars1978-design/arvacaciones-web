import React from 'react'
import { mxn, STATUS } from '../lib/portal'

// manager: vista de Laura y del admin (todas las líneas y el diferencial)
function CommissionReport({ report, manager, actions }) {
  if (!report) return <p className="text-sm text-muted">Cargando…</p>
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        {report.closed ? 'Mes cerrado.' : 'Mes en curso: el porcentaje es provisional hasta que termine.'} Importes en pesos sobre el hospedaje, sin limpieza ni IVA. {report.payoutsEnabled ? 'Los pagos autorizados se marcan con fecha y referencia.' : 'Los pagos siguen bloqueados hasta que el administrador los autorice.'}
      </p>
      {report.totals.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {report.totals.map((t) => (
            <div key={t.id} className="rounded-2xl bg-beige p-4 text-sm">
              <div className="font-semibold text-foreground">{t.name}</div>
              <div className="text-2xl font-bold text-foreground">{mxn(t.generatedCents)}</div>
              <div className="text-muted">Pendiente {mxn(t.pendingCents)} · Retenida {mxn(t.heldCents)} · Elegible {mxn(t.eligibleCents)} · Pagada {mxn(t.paidCents)}</div>
              {report.nights[t.id] > 0 && <div className="text-muted">{report.nights[t.id]} noches en el mes</div>}
            </div>
          ))}
        </div>
      )}
      {report.lines.length === 0 && <p className="text-sm text-muted">No hay reservas cobradas en este mes.</p>}
      {report.lines.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted border-b border-border">
                <th className="py-2 pr-3">Reserva</th>
                <th className="py-2 pr-3">Fechas</th>
                <th className={`py-2 pr-3 text-right${manager ? '' : ' hidden md:table-cell'}`}>Noches</th>
                <th className={`py-2 pr-3 text-right${manager ? '' : ' hidden md:table-cell'}`}>Hospedaje</th>
                <th className={`py-2 pr-3 text-right${manager ? '' : ' hidden md:table-cell'}`}>Comisión</th>
                {manager && <th className="py-2 pr-3 text-right">Laura</th>}
                <th className={`py-2${manager ? '' : ' hidden md:table-cell'}`}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {report.lines.map((l) => (
                <tr key={l.ref} className="border-b border-border/60 align-top">
                  <td className="py-2 pr-3">
                    <div className="font-mono text-xs">{l.ref}</div>
                    <div>{l.guest} · {l.property}</div>
                    {manager && <div className="text-muted">{l.broker}{l.direct ? ' (venta directa)' : ''}</div>}
                    {!manager && (
                      <div className="md:hidden font-semibold">{mxn(l.brokerCents)} ({l.rate}%) · {STATUS[l.status]}</div>
                    )}
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">{l.arrival} → {l.departure}</td>
                  <td className={`py-2 pr-3 text-right${manager ? '' : ' hidden md:table-cell'}`}>{l.nights}</td>
                  <td className={`py-2 pr-3 text-right whitespace-nowrap${manager ? '' : ' hidden md:table-cell'}`}>{mxn(l.baseCents)}</td>
                  <td className={`py-2 pr-3 text-right whitespace-nowrap${manager ? '' : ' hidden md:table-cell'}`}>{l.direct ? '—' : `${mxn(l.brokerCents)} (${l.rate}%)`}</td>
                  {manager && <td className="py-2 pr-3 text-right whitespace-nowrap">{mxn(l.managerCents)}</td>}
                  <td className={`py-2${manager ? '' : ' hidden md:table-cell'}`}>
                    {STATUS[l.status]}
                    {l.reason && <div className="text-xs text-muted">{l.reason}</div>}
                    {actions && actions(l)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default CommissionReport
