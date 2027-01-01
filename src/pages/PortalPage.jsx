import React, { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import BrokerDashboard from '../components/BrokerDashboard'
import LauraPanel from '../components/LauraPanel'
import { call, currentMonth } from '../lib/portal'

const KEY = 'arv_portal'
const input = 'w-full rounded-xl border border-border px-4 py-3 bg-white'
const button = 'rounded-xl bg-primary hover:bg-primary-hover text-white px-5 py-3 font-semibold disabled:opacity-50'

export const CONDITIONS = [
  'Tu comisión depende de las noches cobradas en el mes: 1 a 5 noches 5%, 6 a 11 6%, 12 a 20 7%, más de 20 noches 8%. El porcentaje del mes se aplica a todas las reservas de ese mes.',
  'Se calcula sobre el hospedaje, después de descuentos y sin limpieza ni IVA.',
  'La reserva cuenta en el mes en que se cobra completa, aunque la estancia sea después.',
  'Cada comisión se revisa a mano. Cancelaciones, reembolsos, contracargos o indicios de fraude pueden retenerla o anularla.',
  'Cuando el administrador autoriza los pagos, Laura marca cada comisión pagada con fecha y referencia.',
  'No puedes reservar para ti con tu propio enlace ni publicar precios distintos a los de la página.'
]

function PortalPage() {
  const { token: inviteToken } = useParams()
  const [token, setToken] = useState(() => sessionStorage.getItem(KEY) || '')
  const [me, setMe] = useState(null)
  const [month, setMonth] = useState(currentMonth())
  const [report, setReport] = useState(null)
  const [brokers, setBrokers] = useState([])
  const [form, setForm] = useState({ code: '', password: '' })
  const [invite, setInvite] = useState(null)
  const [password, setPassword] = useState('')
  const [accepted, setAccepted] = useState(false)
  const [error, setError] = useState('')
  const [forgot, setForgot] = useState(false)
  const [notice, setNotice] = useState('')

  const logout = useCallback(() => { sessionStorage.removeItem(KEY); setToken(''); setMe(null); setReport(null) }, [])
  const fail = useCallback((err) => { setError(err.message); if (err.status === 401) logout() }, [logout])

  useEffect(() => {
    if (!inviteToken) return
    call(`/portal/invite/${inviteToken}`).then(setInvite).catch((err) => { setInvite({ valid: false }); setError(err.message) })
  }, [inviteToken])

  useEffect(() => { if (token) call('/portal/me', token).then(setMe).catch(fail) }, [token, fail])
  const loadReport = useCallback(() => {
    if (token && me?.termsAcceptedAt) {
      call(`/portal/report?month=${month}`, token).then(setReport).catch(fail)
      if (me.role === 'manager') call('/portal/brokers', token).then((r) => setBrokers(r.brokers)).catch(fail)
    }
  }, [token, me, month, fail])
  useEffect(() => { setReport(null); loadReport() }, [loadReport])

  const login = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const r = await call('/portal/login', '', form)
      sessionStorage.setItem(KEY, r.token)
      setToken(r.token)
    } catch (err) { setError(err.message) }
  }
  const acceptInvite = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const r = await call(`/portal/invite/${inviteToken}`, '', { password })
      sessionStorage.setItem(KEY, r.token)
      setToken(r.token)
      setInvite(null)
    } catch (err) { setError(err.message) }
  }
  const acceptTerms = async () => {
    try { setMe(await call('/portal/terms', token, { accept: true, version: me.terms })) } catch (err) { fail(err) }
  }
  const requestReset = async (e) => {
    e.preventDefault()
    try {
      const r = await call('/portal/forgot', '', { code: form.code })
      setNotice(r.message)
    } catch (err) { setError(err.message) }
  }

  return (
    <main className="min-h-screen bg-beige pt-28 pb-20">
      <div className={`${me?.role === 'manager' ? 'max-w-6xl' : 'max-w-5xl'} mx-auto px-4 md:px-8 space-y-6`}>
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-display text-3xl font-bold text-foreground">{me?.role === 'manager' ? 'Red de brokers' : 'Portal de brokers'}</h1>
          {token && <button onClick={logout} className="text-sm underline text-muted">Cerrar sesión</button>}
        </div>
        {error && <div className="rounded-xl bg-red-50 text-red-600 px-4 py-3 text-sm">{error}</div>}
        {notice && <div className="rounded-xl bg-emerald-50 text-emerald-800 px-4 py-3 text-sm">{notice}</div>}

        {inviteToken && !token && (
          <form onSubmit={acceptInvite} className="bg-white rounded-3xl p-6 space-y-4 max-w-md">
            <h2 className="font-display text-2xl font-bold">{invite?.purpose === 'reset' ? 'Nueva contraseña' : 'Crea tu contraseña'}</h2>
            {invite?.valid && <p className="text-sm text-muted">Hola {invite.name}. Tu código es <span className="font-mono">{invite.code}</span>. El enlace caduca y solo se usa una vez.</p>}
            <input className={input} type="password" placeholder="Mínimo 8 caracteres" value={password} onChange={(e) => setPassword(e.target.value)} />
            <button className={button} disabled={!invite?.valid || password.length < 8}>Guardar y entrar</button>
          </form>
        )}

        {!token && !inviteToken && (
          <form onSubmit={forgot ? requestReset : login} className="bg-white rounded-3xl p-6 space-y-4 max-w-sm">
            <input className={input} placeholder="Tu código" autoCapitalize="characters" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            {!forgot && <input className={input} type="password" placeholder="Tu contraseña" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />}
            <button className={button}>{forgot ? 'Pedir restablecimiento' : 'Entrar'}</button>
            <button type="button" className="text-sm underline text-muted" onClick={() => { setForgot(!forgot); setNotice('') }}>{forgot ? 'Volver a entrar' : 'Olvidé mi contraseña'}</button>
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

        {me?.termsAcceptedAt && me.role === 'manager' && (
          <LauraPanel token={token} me={me} report={report} brokers={brokers} month={month} onMonth={setMonth} onReload={loadReport} error={error} setError={setError} />
        )}
        {me?.termsAcceptedAt && me.role !== 'manager' && (
          <BrokerDashboard me={me} report={report} month={month} onMonth={setMonth} />
        )}
      </div>
    </main>
  )
}

export default PortalPage
