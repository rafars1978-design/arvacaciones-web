import React, { useRef, useState } from 'react'
import { motion, useInView } from 'framer-motion'
import { Send, MapPin, Phone, Clock, CheckCircle } from 'lucide-react'
import { api } from '../lib/api'
import { todayISO, addDays, departureFor } from '../lib/dates'
import { buildWhatsAppLink } from '../lib/config'
import { getOrigin } from '../lib/origin'
import { useI18n } from '../lib/i18n'

function ContactForm() {
  const { t } = useI18n()
  const ref = useRef(null)
  const isInView = useInView(ref, { once: true, margin: '-100px' })
  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    checkin: '',
    checkout: '',
    guests: '2',
    message: ''
  })
  const [submitted, setSubmitted] = useState(false)
  const [error, setError] = useState('')

  const handleChange = (e) => {
    const { name, value } = e.target
    const next = { ...formData, [name]: value }
    if (name === 'checkin') next.checkout = departureFor(value, formData.checkout)
    setFormData(next)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    try {
      setError('')
      await api.submitContact({ ...formData, origin: getOrigin() })
      setSubmitted(true)
      setTimeout(() => setSubmitted(false), 5000)
    } catch (err) {
      setError(err.message)
      const whatsappMessage = `${t('¡Hola! Me gustaría hacer una reserva:')}

${t('Nombre')}: ${formData.name}
${t('Teléfono')}: ${formData.phone}
${t('Check-in')}: ${formData.checkin}
${t('Check-out')}: ${formData.checkout}
${t('Huéspedes')}: ${formData.guests}
${t('Mensaje')}: ${formData.message}`
      window.open(buildWhatsAppLink(whatsappMessage), '_blank')
    }
  }

  return (
    <section id="contact" ref={ref} className="py-24 md:py-32 bg-surface overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 md:px-8">
        <div className="grid lg:grid-cols-2 gap-16">
          <div>
            <motion.span initial={{ opacity: 0, y: 20 }} animate={isInView ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.6 }} className="inline-block text-primary font-semibold tracking-wide uppercase text-sm mb-4">
              {t('Reservaciones')}
            </motion.span>
            <motion.h2 initial={{ opacity: 0, y: 30 }} animate={isInView ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.6, delay: 0.1 }} className="font-display text-4xl md:text-5xl font-bold text-foreground mb-6">
              {t('Haz tu ')}<span className="text-primary">{t('Reserva')}</span>
            </motion.h2>
            <motion.p initial={{ opacity: 0, y: 30 }} animate={isInView ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.6, delay: 0.2 }} className="text-muted text-lg mb-10">
              {t('¿Prefieres que te ayudemos a elegir? Déjanos tus datos y las fechas de tu viaje y te respondemos por WhatsApp con las mejores opciones. También puedes reservar tú mismo en la sección de propiedades.')}
            </motion.p>

            <motion.form initial={{ opacity: 0, y: 30 }} animate={isInView ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.6, delay: 0.3 }} onSubmit={handleSubmit} className="space-y-6">
              <div className="grid md:grid-cols-2 gap-6">
                <Input label={t('Nombre completo *')} name="name" value={formData.name} onChange={handleChange} placeholder={t('Tu nombre')} required />
                <Input label={t('Teléfono / WhatsApp *')} name="phone" value={formData.phone} onChange={handleChange} placeholder="+52 (123) 456-7890" required />
              </div>
              <div className="grid md:grid-cols-3 gap-6">
                <Input label={t('Check-in *')} name="checkin" type="date" min={todayISO()} value={formData.checkin} onChange={handleChange} required />
                <Input label={t('Check-out *')} name="checkout" type="date" min={formData.checkin ? addDays(formData.checkin, 1) : todayISO()} value={formData.checkout} onChange={handleChange} required />
                <div>
                  <label className="block text-sm font-medium text-foreground mb-2">{t('Huéspedes')}</label>
                  <select name="guests" value={formData.guests} onChange={handleChange} className="w-full bg-beige border border-border rounded-xl px-4 py-4 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all">
                    {[1,2,3,4,5,6,7,8,9,10].map((n) => <option key={n} value={n}>{n} {n === 1 ? t('huésped') : t('huéspedes')}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-foreground mb-2">{t('Mensaje adicional')}</label>
                <textarea name="message" value={formData.message} onChange={handleChange} rows={4} className="w-full bg-beige border border-border rounded-xl px-4 py-4 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all resize-none" placeholder={t('¿Alguna solicitud especial? ¿Buscas una propiedad en específico?')} />
              </div>
              {error && <div className="rounded-xl bg-amber-50 text-amber-700 px-4 py-3 text-sm">{error}. {t('Si lo prefieres, escríbenos por WhatsApp.')}</div>}
              <motion.button type="submit" className="w-full bg-primary hover:bg-primary-hover text-white py-4 rounded-xl font-semibold text-lg transition-all shadow-lg hover:shadow-xl flex items-center justify-center gap-2" whileHover={{ scale: 1.01 }} whileTap={{ scale: 0.99 }}>
                {submitted ? <><CheckCircle className="w-5 h-5" /> {t('¡Enviado con éxito!')}</> : <><Send className="w-5 h-5" /> {t('Enviar Solicitud')}</>}
              </motion.button>
            </motion.form>
          </div>

          <motion.div initial={{ opacity: 0, x: 50 }} animate={isInView ? { opacity: 1, x: 0 } : {}} transition={{ duration: 0.8, delay: 0.3 }} className="space-y-8">
            <div className="rounded-2xl overflow-hidden h-64 md:h-80">
              <iframe src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d119748.97953289573!2d-87.13876847812499!3d20.62920559999999!2m3!1f0!2f0!3f0!2m3!1i1024!2i768!4f13.1!3m3!1m2!1s0x8f4e4323d22d4e0f%3A0xa5fb4b1e68e1b785!2sPlaya%20del%20Carmen%2C%20Q.R.%2C%20Mexico!5e0!3m2!1sen!2sus!4v1702320000000!5m2!1sen!2sus" width="100%" height="100%" style={{ border: 0 }} allowFullScreen="" loading="lazy" referrerPolicy="no-referrer-when-downgrade" title={t('Ubicación')} />
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <InfoCard icon={<MapPin className="w-6 h-6 text-primary" />} title={t('Ubicación')}>{t('Playa del Carmen, Tulum y Mahahual')}<br />{t('Quintana Roo, México')}</InfoCard>
              <InfoCard icon={<Phone className="w-6 h-6 text-primary" />} title={t('Teléfono')}><a href="tel:+529843100691" className="hover:text-primary transition-colors">+52 984 310 0691</a></InfoCard>
              <InfoCard icon={<Clock className="w-6 h-6 text-primary" />} title={t('Tiempo de respuesta')}>{t('Menos de 2 horas')}<br />{t('por WhatsApp o formulario')}</InfoCard>
              <InfoCard icon={<CheckCircle className="w-6 h-6 text-primary" />} title={t('Reserva en línea')}>{t('Disponibilidad y precios en tiempo real con nuestro sistema personalizado')}</InfoCard>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  )
}

function Input({ label, ...props }) {
  return (
    <div>
      <label className="block text-sm font-medium text-foreground mb-2">{label}</label>
      <input {...props} className="w-full bg-beige border border-border rounded-xl px-4 py-4 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all" />
    </div>
  )
}

function InfoCard({ icon, title, children }) {
  return (
    <div className="bg-beige rounded-2xl p-6">
      <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-4">{icon}</div>
      <h4 className="font-semibold text-foreground mb-2">{title}</h4>
      <div className="text-muted text-sm">{children}</div>
    </div>
  )
}

export default ContactForm
