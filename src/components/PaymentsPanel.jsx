import React, { useEffect, useState } from 'react'
import { RefreshCcw } from 'lucide-react'
import { api } from '../lib/api'

const STATE = { reservada: 'Reservada en Smoobu', revisar: 'REVISAR A MANO', sin_pago: 'Sin pago confirmado' }

// Conciliación de cobros web contra Smoobu
function PaymentsPanel({ token }) {
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  const load = async () => {
    try { setError(''); setData(await api.getPayments(token)) } catch (err) { setError(err.message) }
  }
  useEffect(() => { load() }, [])

  const review = async (id) => {
    try {
      setBusy(id); setError('')
      setNote('')
      const r = await api.reviewPayment(token, id)
      if (r.estado) setNote(`Clip responde ${r.estado}. ${r.problemas?.length ? `NO COINCIDE: ${r.problemas.join(', ')}` : 'ID, referencia, moneda e importe coinciden.'}`)
      await load()
    } catch (err) { setError(err.message) } finally { setBusy('') }
  }

  return (
    <div className="rounded-3xl bg-white border border-border p-6 md:p-8 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-foreground">Cobros web</h2>
          <p className="text-sm text-muted mt-1">Compara cada cobro de Clip con su reserva en Smoobu.</p>
        </div>
        <button onClick={load} className="shrink-0 rounded-xl border border-border px-3 py-2 text-sm flex items-center gap-2 hover:border-primary">
          <RefreshCcw className="w-4 h-4" /> Actualizar
        </button>
      </div>
      {error && <div className="rounded-xl bg-red-50 text-red-600 px-4 py-3 text-sm">{error}</div>}
      {note && <div className="rounded-xl bg-background text-foreground px-4 py-3 text-sm">{note}</div>}
      {data?.storage === 'temporary' && <div className="rounded-xl bg-red-50 text-red-600 px-4 py-3 text-sm">Almacenamiento temporal: esta lista se borra al reiniciar. Concilia contra el panel de Clip.</div>}
      {data && data.rows.length === 0 && <p className="text-sm text-muted">No hay cobros web registrados.</p>}
      {data && data.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted border-b border-border">
                <th className="py-2 pr-3">Referencia</th>
                <th className="py-2 pr-3">Huésped y propiedad</th>
                <th className="py-2 pr-3">Fechas</th>
                <th className="py-2 pr-3 text-right">MXN</th>
                <th className="py-2">Estado</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id} className="border-b border-border/60 align-top">
                  <td className="py-2 pr-3 font-mono text-xs">{r.ref}{r.receipt ? <div>Recibo {r.receipt}</div> : null}</td>
                  <td className="py-2 pr-3">{r.guest}<div className="text-muted">{r.property}</div>{r.broker && <div className="text-xs text-primary">Broker {r.broker}</div>}</td>
                  <td className="py-2 pr-3 whitespace-nowrap">{r.arrival} → {r.departure}</td>
                  <td className="py-2 pr-3 text-right">{Number(r.amountMxn).toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                  <td className="py-2">
                    <span className={r.state === 'revisar' ? 'font-bold text-red-600' : ''}>{STATE[r.state]}</span>
                    {r.reason && <div className="text-xs text-muted">{r.reason}</div>}
                    {r.state !== 'reservada' && (
                      <button onClick={() => review(r.id)} disabled={busy === r.id} className="block mt-1 text-xs underline disabled:opacity-50">
                        Volver a revisar en Clip
                      </button>
                    )}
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

export default PaymentsPanel
