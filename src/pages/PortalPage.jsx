import React, { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import CommissionReport from '../components/CommissionReport'
import { call, currentMonth } from '../lib/portal'

const KEY = 'arv_portal'
const input = 'w-full rounded-xl border border-border px-4 py-3 bg-white'
const button = 'rounded-xl bg-primary hover:bg-primary-hover text-white px-5 py-3 font-semibold disabled:opacity-50'

export const CONDITIONS = [
  'Tu comisión depende de las noches cobradas en el mes: 1 a 5 noches 5%, 6 a 15 6%, 16 a 30 7%, 31 o más 8%. El porcentaje del mes se aplica a todas las reservas de ese mes.',
  'Se calcula sobre el hospedaje, después de descuentos y sin limpieza ni IVA.',
  'La reserva cuenta en el mes en que se cobra completa, aunque la estancia sea después.',
  'Cada comisión se revisa a mano. Cancelaciones, reembolsos, contracargos o indicios de fraude pueden retenerla o anularla.',
  'Los pagos de comisiones se activan cuando se apruebe la revisión antifraude; se avisará antes.',
  'No puedes reservar para ti con tu propio enlace ni publicar precios distintos a los de la página.'
]

function PortalPage() {
  const [token, setToken] = useState(() => sessionStorage.getItem(KEY) || '')
  const [me, setMe] = useState(null)
  const [month, setMonth] = useState(currentMonth())
  const [report, setReport] = useState(null)
  const [form, setForm] = useState({ code: '', key: '' })
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const logout = useCallback(() => { sessionStorage.removeItem(KEY); setToken(''); setMe(null); setReport(null) }, [])
  const fail = useCallback((err) => { setError(err.message); if (err.status === 401) logout() }, [logout])

  useEffect(() => { if (token) call('/portal/me', token).then(setMe).catch(fail) }, [token, fail])
  useEffect(() => {
    setReport(null)
    if (token && me?.termsAcceptedAt) call(`/portal/report?month=${month}`, token).then(setReport).catch(fail)
  }, [token, me, month, fail])

  const login = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const r = await call('/portal/login', '', form)
      sessionStorage.setItem(KEY, r.token)
      setToken(r.token)
    } catch (err) { setError(err.message) }
  }
  const acceptTerms = async () => {
    try { setMe(await call('/portal/terms', token, { accept: true, version: me.terms })) } catch (err) { fail(err) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(me.link); setCopied(true) } catch { setError('Copia el enlace a mano.') }
  }

  return (
    <main className="min-h-screen bg-beige pt-28 pb-20">
      <div className="max-w-4xl mx-auto px-4 md:px-8 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-display text-3xl font-bold text-foreground">{me?.role === 'manager' ? 'Panel de Laura' : 'Portal de brokers'}</h1>
          {token && <button onClick={logout} className="text-sm underline text-muted">Cerrar sesión</button>}
        </div>
        {error && <div className="rounded-xl bg-red-50 text-red-600 px-4 py-3 text-sm">{error}</div>}

        {!token && (
          <form onSubmit={login} className="bg-white rounded-3xl p-6 space-y-4 max-w-sm">
            <input className={input} placeholder="Tu código" autoCapitalize="characters" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            <input className={input} type="password" placeholder="Tu clave" value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value })} />
            <button className={button}>Entrar</button>
            <p className="text-sm text-muted">¿No tienes acceso? <Link to="/brokers" className="underline">Pide tu alta</Link>.</p>
          </form>
        )}

        {me && !me.termsAcceptedAt && (
          <div className="bg-white rounded-3xl p-6 space-y-3 text-sm">
            <h2 className="font-semibold text-base">Condiciones del programa</h2>
            {CONDITIONS.map((c) => <p key={c} className="text-muted">{c}</p>)}
            <label className="flex gap-2 items-start"><input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-1" /> Acepto estas condiciones.</label>
            <button className={button} disabled={!accepted} onClick={acceptTerms}>Ver mi enlace</button>
          </div>
        )}

        {me?.termsAcceptedAt && (
          <>
            <div className="bg-white rounded-3xl p-6 space-y-3">
              <div className="text-sm text-muted">Tu enlace personal, {me.name}</div>
              <div className="font-mono text-sm break-all">{me.link}</div>
              <button className={button} onClick={copy}>{copied ? 'Copiado' : 'Copiar enlace'}</button>
            </div>
            <div className="bg-white rounded-3xl p-6 space-y-4">
              <label className="flex items-center gap-3 text-sm">Mes de cobro
                <input type="month" className="rounded-xl border border-border px-3 py-2" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
              </label>
              <CommissionReport report={report} manager={me.role === 'manager'} />
            </div>
          </>
        )}
      </div>
    </main>
  )
}

export default PortalPage
