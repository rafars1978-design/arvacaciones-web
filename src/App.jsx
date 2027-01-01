import React, { useEffect } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Navbar from './components/Navbar'
import Hero from './components/Hero'
import About from './components/About'
import Properties from './components/Properties'
import Services from './components/Services'
import Metrics from './components/Metrics'
import Testimonials from './components/Testimonials'
import BookingCTA from './components/BookingCTA'
import ContactForm from './components/ContactForm'
import Footer from './components/Footer'
import AdminPage from './pages/AdminPage'
import BookingSuccessPage from './pages/BookingSuccessPage'
import LegalPage from './pages/LegalPage'
import BrokersPage from './pages/BrokersPage'
import PortalPage from './pages/PortalPage'
import { captureBroker } from './lib/broker'
import { captureOrigin } from './lib/origin'
import { MessageCircle } from 'lucide-react'
import { buildWhatsAppLink } from './lib/config'
import { useI18n } from './lib/i18n'

function HomePage() {
  return (
    <>
      <Hero />
      <About />
      <Properties />
      <Services />
      <Metrics />
      <Testimonials />
      <BookingCTA />
      <ContactForm />
    </>
  )
}

function Layout() {
  const { t } = useI18n()
  const { pathname } = useLocation()

  // Opening another page (admin, legal, brokers...) always starts at the top
  useEffect(() => {
    if (pathname !== '/') window.scrollTo(0, 0)
  }, [pathname])

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/booking/success" element={<BookingSuccessPage />} />
        <Route path="/brokers" element={<BrokersPage />} />
        <Route path="/portal" element={<PortalPage />} />
        <Route path="/portal/invitar/:token" element={<PortalPage />} />
        <Route path="/terminos" element={<LegalPage page="terminos" />} />
        <Route path="/privacidad" element={<LegalPage page="privacidad" />} />
        <Route path="/cancelacion" element={<LegalPage page="cancelacion" />} />
        <Route path="/aviso-legal" element={<LegalPage page="aviso-legal" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Footer />

      <a
        href={buildWhatsAppLink(t('Hola, me interesa reservar una propiedad con AR Vacaciones'))}
        target="_blank"
        rel="noopener noreferrer"
        className="fixed bottom-6 right-6 z-50 bg-green-500 hover:bg-green-600 text-white p-4 rounded-full shadow-2xl hover:scale-110 transition-all duration-300 group"
      >
        <MessageCircle className="w-7 h-7" />
        <span className="absolute right-full mr-3 top-1/2 -translate-y-1/2 bg-foreground text-white text-sm px-4 py-2 rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
          {t('¿Necesitas ayuda?')}
        </span>
      </a>
    </div>
  )
}

function App() {
  useEffect(() => { captureOrigin(); captureBroker() }, [])

  return (
    <HashRouter>
      <Layout />
    </HashRouter>
  )
}

export default App
