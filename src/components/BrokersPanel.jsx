import React, { useEffect, useState } from 'react'
import { RefreshCcw, Lock } from 'lucide-react'
import { api } from '../lib/api'

const money = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const STATUS = { por_pagar: 'Sin pagar (check-out cumplido)', pendiente: 'Falta check-out', pagada: 'Pagada' }

// Vista contable histórica del programa anterior: solo lectura. Crear códigos y marcar pagos
// está bloqueado en el servidor hasta que se apruebe el programa nuevo.
function BrokersPanel({ token }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')

  const load = async () => {
    try {
      setError('')
      const report = await api.getBrokerReport(token)
      setRows(report.rows || [])
    } catch (err) {
      setError(err.message)
    }
  }

  useEffect(() => { load() }, [])

  return (
    <div className="rounded-3xl bg-white border border-border p-6 md:p-8 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-foreground">Brokers · historial</h2>
          <p className="text-sm text-muted mt-1 flex items-center gap-2">
            <Lock className="w-4 h-4" /> Solo consulta. No se crean códigos ni se marcan comisiones pagadas.
          </p>
        </div>
        <button onClick={load} className="shrink-0 rounded-xl border border-border px-3 py-2 text-sm flex items-center gap-2 hover:border-primary">
          <RefreshCcw className="w-4 h-4" /> Actualizar
        </button>
      </div>

      {error && <div className="rounded-xl bg-red-50 text-red-600 px-4 py-3 text-sm">{error}</div>}

      {rows && rows.length === 0 && <p className="text-sm text-muted">No hay reservas del programa anterior.</p>}

      {rows && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted border-b border-border">
                <th className="py-2 pr-3">Broker</th>
                <th className="py-2 pr-3">Propiedad</th>
                <th className="py-2 pr-3">Fechas</th>
                <th className="py-2 pr-3 text-right">Comisión USD</th>
                <th className="py-2">Estado</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border/60">
                  <td className="py-2 pr-3 font-medium">{r.broker}</td>
                  <td className="py-2 pr-3">{r.property}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{r.arrival} → {r.departure}</td>
                  <td className="py-2 pr-3 text-right">{money(r.commissionUsd)}</td>
                  <td className="py-2">{STATUS[r.status] || r.status}{r.paidOn ? ` · ${r.paidOn}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default BrokersPanel
