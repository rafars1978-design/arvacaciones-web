import React, { useState } from 'react'
import { Share2, Check, MessageCircle } from 'lucide-react'
import { useI18n } from '../lib/i18n'
import { getBroker } from '../lib/broker'
import { isStay, prettyDate } from '../lib/dates'

// Link that reopens this property (with the chosen dates). A broker's code travels with it,
// so what a broker shares is still credited to them.
export const stayLink = (property, stay) => {
  const q = new URLSearchParams({ p: property.smoobuApartmentId || property.id })
  if (stay && isStay(stay.arrivalDate, stay.departureDate)) {
    q.set('in', stay.arrivalDate)
    q.set('out', stay.departureDate)
    if (stay.guests) q.set('g', String(stay.guests))
  }
  const broker = getBroker()
  if (broker) q.set('b', broker.code)
  return `${window.location.origin}${window.location.pathname}?${q.toString()}#/`
}

function ShareStay({ property, stay }) {
  const { t, lang } = useI18n()
  const [copied, setCopied] = useState(false)
  const link = stayLink(property, stay)
  const text = stay && isStay(stay.arrivalDate, stay.departureDate)
    ? t('Mira {name} del {from} al {to}', { name: property.name, from: prettyDate(stay.arrivalDate, lang), to: prettyDate(stay.departureDate, lang) })
    : t('Mira {name}', { name: property.name })

  const share = async () => {
    try {
      // Phones open their own share sheet; computers copy the link
      if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: property.name, text, url: link })
        return
      }
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      if (err?.name !== 'AbortError') window.prompt(t('Copia este enlace'), link)
    }
  }

  return (
    <div className="flex gap-2">
      <button
        type="button"
        onClick={share}
        className="flex-1 flex items-center justify-center gap-2 rounded-xl border border-border hover:border-primary py-2.5 text-sm font-medium text-foreground"
      >
        {copied ? <Check className="w-4 h-4 text-primary" /> : <Share2 className="w-4 h-4" />}
        {copied ? t('Enlace copiado') : t('Compartir')}
      </button>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(`${text}\n${link}`)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="flex-1 flex items-center justify-center gap-2 rounded-xl border border-green-500 text-green-600 hover:bg-green-50 py-2.5 text-sm font-medium"
      >
        <MessageCircle className="w-4 h-4" /> WhatsApp
      </a>
    </div>
  )
}

export default ShareStay
