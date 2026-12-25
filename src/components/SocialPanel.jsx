import React, { useEffect, useState } from 'react'
import { api } from '../lib/api'

const when = (o) => {
  const [net, day] = o.split('-')
  return `${net === 'fb' ? 'Facebook' : 'Instagram'}${day ? ` ${day.slice(2)}/${day.slice(0, 2)}` : ''}`
}

// Resultados de las publicaciones y mensajes recibidos en el formulario
function SocialPanel({ token }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => { api.getSocial(token).then(setData).catch((err) => setError(err.message)) }, [token])

  return (
    <div className="rounded-3xl bg-white border border-border p-6 md:p-8 space-y-5">
      <div>
        <h2 className="font-display text-2xl font-bold text-foreground">Redes y contactos</h2>
        <p className="text-sm text-muted mt-1">Lo que llega desde los enlaces de cada publicación.</p>
      </div>
      {error && <div className="rounded-xl bg-red-50 text-red-600 px-4 py-3 text-sm">{error}</div>}
      {data && data.rows.length === 0 && <p className="text-sm text-muted">Todavía no hay visitas desde redes.</p>}
      {data && data.rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-muted border-b border-border">
                {['Origen', 'Visitas', 'WhatsApp', 'Formulario', 'Inició reserva', 'Reservas', 'MXN'].map((h) => <th key={h} className="py-2 pr-3">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.origin} className="border-b border-border/60">
                  <td className="py-2 pr-3">{when(r.origin)}</td>
                  <td className="py-2 pr-3">{r.visita}</td>
                  <td className="py-2 pr-3">{r.whatsapp}</td>
                  <td className="py-2 pr-3">{r.formulario}</td>
                  <td className="py-2 pr-3">{r.reserva_iniciada}</td>
                  <td className="py-2 pr-3">{r.reservas}</td>
                  <td className="py-2 pr-3">{r.mxn.toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.leads.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold text-foreground">Mensajes del formulario ({data.total})</h3>
          {data.leads.map((l) => (
            <div key={l.at} className="rounded-xl bg-background px-4 py-3 text-sm">
              <div className="font-medium">{l.name} · {l.phone} · {l.email}</div>
              <div className="text-muted">{l.at.slice(0, 10)}{l.origin ? ` · ${when(l.origin)}` : ''}{l.checkin ? ` · ${l.checkin} → ${l.checkout} · ${l.guests} huéspedes` : ''}</div>
              <div>{l.message}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export default SocialPanel
