import React, { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Link2, Share2, UserPlus, Wallet } from 'lucide-react'
import { buildWhatsAppLink } from '../lib/config'
import { useI18n } from '../lib/i18n'
import { BROKERS_I18N } from '../i18n/legal'

const ES = {
  badge: 'AR Vacaciones · red de brokers',
  title: ['Recomienda', 'estancias.', 'Crece con cada', 'reserva.'],
  intro: 'Conecta a tus clientes con departamentos vacacionales en el Caribe mexicano. Solicita tu alta con nuestro equipo y recibe tu enlace personal para identificar las reservas directas que generes.',
  cta: 'Solicitar información y alta',
  note: 'Te registra Laura, recibes una invitación y tú creas tu contraseña. No se crea una cuenta sola.',
  commissionKicker: '01 / 04',
  commissionTitle: 'Tu comisión crece con tus resultados',
  commissionLead: 'Noches de estancias completadas y cobradas durante el mes',
  tiers: [
    ['1–5 noches', '5%'],
    ['6–11 noches', '6%'],
    ['12–20 noches', '7%'],
    ['Más de 20 noches', '8%']
  ],
  rateNote: 'La tasa alcanzada se aplica a todo el hospedaje elegible del mes, no solo a las noches adicionales.',
  example: 'Con 10 noches completadas y cobradas y US$400 de hospedaje elegible, tu comisión sería del 6%: US$24.',
  examplePay: 'US$24',
  howKicker: '02 / 04',
  howTitle: 'Así funciona',
  steps: [
    ['Solicita tu alta', 'Escríbenos. Laura te registra en la red; no se crea una cuenta automáticamente.'],
    ['Recibe tu enlace y código', 'Te llega una invitación para crear tu contraseña. Después entras al portal y copias tu enlace personal.'],
    ['Comparte y genera reservas', 'Envía el enlace a tus clientes para que consulten la disponibilidad, el precio y las condiciones de la reserva directa.'],
    ['Cobra tras la conciliación', 'Se revisan las reservas atribuidas, los cobros completos, las estancias realizadas y las posibles cancelaciones o ajustes.']
  ],
  termsKicker: '03 / 04',
  termsTitle: 'Condiciones del programa',
  terms: [
    'La base de comisión es el hospedaje elegible después de descuentos y devoluciones. No incluye limpieza, IVA ni otros impuestos.',
    'Las noches cuentan en el mes en que la reserva se cobra completa, aunque la llegada sea después. El porcentaje del mes se aplica a todas esas reservas.',
    'Las devoluciones o contracargos pueden reducir la comisión. El importe definitivo se determina al cierre y tras la conciliación.',
    'Laura te da de alta. Recibes un enlace de un solo uso para crear tu contraseña; el enlace caduca.'
  ],
  joinTitle: 'Solicitar información y alta',
  joinText: 'Laura registra a cada broker. Te envía una invitación para crear tu contraseña; después entras al portal con tu código.',
  joinCta: 'Pedir el alta a Laura',
  login: 'Entrar al portal de brokers',
  wa: 'Hola, quiero ser broker de AR Vacaciones. Por favor regístrame y envíame la invitación para crear mi contraseña.'
}
const icons = [UserPlus, Link2, Share2, Wallet]

function BrokersPage() {
  const { t, lang } = useI18n()
  const c = lang !== 'es' && BROKERS_I18N[lang] ? BROKERS_I18N[lang] : ES

  useEffect(() => { window.scrollTo(0, 0) }, [])

  return (
    <main className="min-h-screen bg-beige pt-24 pb-20">
      <div className="max-w-6xl mx-auto px-4 md:px-8">
        <Link to="/" className="flex w-fit items-center gap-2 text-sm text-primary hover:underline mb-6">
          <ArrowLeft className="w-4 h-4" /> {t('Volver al inicio')}
        </Link>

        <section className="bg-white rounded-[2rem] shadow-sm overflow-hidden grid lg:grid-cols-2 mb-6">
          <div className="p-8 md:p-12 flex flex-col justify-center">
            <span className="text-primary font-semibold tracking-[0.18em] uppercase text-xs">{c.badge}</span>
            <h1 className="font-display text-4xl md:text-5xl font-bold text-foreground mt-3 leading-tight">
              {c.title[0]} {c.title[1]}<br />
              <span className="text-primary">{c.title[2]} {c.title[3]}</span>
            </h1>
            <p className="text-muted text-base leading-relaxed mt-5 max-w-md">{c.intro}</p>
            <a href={buildWhatsAppLink(c.wa)} target="_blank" rel="noopener noreferrer" className="mt-7 inline-flex w-fit items-center gap-2 bg-primary hover:bg-primary-hover text-white px-6 py-3 rounded-xl font-semibold">
              {c.cta} <ArrowRight className="w-4 h-4" />
            </a>
            <p className="text-xs text-muted mt-3">{c.note}</p>
          </div>
          <div className="relative min-h-[280px]">
            <img src="/fotos/the-shore/00.jpg" alt="Alberca de una estancia AR Vacaciones" className="absolute inset-0 w-full h-full object-cover object-[70%_center]" />
            <div className="absolute bottom-5 left-5 rounded-2xl bg-foreground/80 text-white px-4 py-3">
              <div className="font-display text-2xl">5–8%</div>
              <div className="text-xs text-white/80">Tu comisión crece con las noches cobradas</div>
            </div>
          </div>
        </section>

        <div className="rounded-2xl bg-amber-50 text-amber-900 text-sm px-5 py-3 mb-10">
          El alta la hace Laura. Recibes una invitación de un solo uso para crear tu contraseña y entrar al portal.
        </div>

        <section className="mb-12">
          <div className="text-primary text-xs font-semibold tracking-[0.18em] uppercase">{c.commissionKicker}</div>
          <h2 className="font-display text-3xl font-bold mt-1">{c.commissionTitle}</h2>
          <p className="text-muted mt-2 mb-6">{c.commissionLead}</p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {c.tiers.map(([label, rate], i) => (
              <div key={label} className={`rounded-2xl p-5 ${i === 3 ? 'bg-primary text-white' : 'bg-white shadow-sm'}`}>
                <div className={`text-sm ${i === 3 ? 'text-white/80' : 'text-muted'}`}>{label}</div>
                <div className="font-display text-4xl font-bold mt-2">{rate}</div>
              </div>
            ))}
          </div>
          <p className="text-sm text-muted mt-4">{c.rateNote}</p>
          <div className="mt-4 bg-white rounded-2xl p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-3 shadow-sm">
            <p className="text-sm text-muted"><span className="font-semibold text-foreground">Ejemplo de cálculo. </span>{c.example}</p>
            <div className="text-right">
              <div className="text-xs text-muted">Comisión de ejemplo</div>
              <div className="font-display text-2xl font-bold">{c.examplePay}</div>
            </div>
          </div>
        </section>

        <section className="mb-12">
          <div className="text-primary text-xs font-semibold tracking-[0.18em] uppercase">{c.howKicker}</div>
          <h2 className="font-display text-3xl font-bold mt-1 mb-6">{c.howTitle}</h2>
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
            {c.steps.map(([title, text], i) => {
              const Icon = icons[i]
              return (
                <div key={title} className="bg-white rounded-2xl p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <Icon className="w-5 h-5 text-primary" />
                    <span className="text-xs text-muted">0{i + 1}</span>
                  </div>
                  <h3 className="font-semibold">{title}</h3>
                  <p className="text-sm text-muted leading-relaxed mt-2">{text}</p>
                </div>
              )
            })}
          </div>
        </section>

        <section className="bg-white rounded-2xl p-6 md:p-8 shadow-sm mb-8">
          <div className="text-primary text-xs font-semibold tracking-[0.18em] uppercase">{c.termsKicker}</div>
          <h2 className="font-display text-2xl font-bold mt-1 mb-4">{c.termsTitle}</h2>
          <ul className="space-y-2 text-sm text-muted list-disc pl-5">
            {c.terms.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </section>

        <section className="rounded-[1.5rem] bg-foreground text-white p-6 md:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="text-primary text-xs font-semibold tracking-[0.18em] uppercase">04 / 04</div>
            <h2 className="font-display text-2xl font-bold mt-1">{c.joinTitle}</h2>
            <p className="text-white/70 text-sm mt-2 max-w-xl">{c.joinText}</p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <a href={buildWhatsAppLink(c.wa)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-2 bg-white text-foreground px-5 py-3 rounded-xl font-semibold">
              {c.joinCta} <ArrowRight className="w-4 h-4" />
            </a>
            <Link to="/portal" className="inline-flex items-center justify-center underline text-white/90 px-2">{c.login}</Link>
          </div>
        </section>
      </div>
    </main>
  )
}

export default BrokersPage
