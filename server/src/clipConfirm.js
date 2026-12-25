// Corrección mínima: confirma el pago y crea la reserva una sola vez.
// Devuelve el código HTTP: 200 = terminado o a revisión; 500 = que Clip reintente.
import { checkPayment } from './clipPayment.js'

export const createClipConfirm = ({ getStatus, getPending, save, findReservation, isAvailable, createReservation, log = console }) => {
  const running = new Map()
  // Un pago a la vez: así dos cobros de las mismas fechas no crean dos reservas
  let tail = Promise.resolve()
  const inOrder = (fn) => { const next = tail.then(fn, fn); tail = next.catch(() => {}); return next }
  const review = async (pending, id, reason) => {
    if (pending) { pending.review = reason; await save() }
    log.error(`[Clip][REVISIÓN HUMANA] pago ${id} · ref ${pending?.bookingRef || 'sin solicitud'} · ${reason}`)
    return 200
  }

  const confirm = async (id) => {
    const status = await getStatus(id)
    log.log(`[Clip] ${id} -> ${status?.status}`)
    if (status?.status !== 'CHECKOUT_COMPLETED') return 200
    const ref = status.metadata?.me_reference_id || status.metadata?.external_reference
    const pending = getPending(id, ref)
    if (!pending) return review(null, id, 'pago completado sin solicitud guardada')
    const check = checkPayment(status, pending)
    if (!check.ok) return review(pending, id, `no coincide: ${check.problems.join(', ')}`)
    if (pending.paid) return 200
    pending.receipt = String(status.receipt_no || '')
    // Fecha del cobro íntegro: fija el mes de comisión aunque la reserva se cree después
    pending.paidAt ||= new Date().toISOString()
    // Si ya existe en Smoobu (respuesta perdida o reintento) no se crea otra
    const existing = await findReservation(pending)
    if (existing) {
      if (existing.type === 'cancellation') return review(pending, id, 'la reserva de esta referencia está cancelada')
    } else {
      if (!(await isAvailable(pending))) return review(pending, id, 'fechas ya ocupadas en Smoobu')
      const reservation = await createReservation(pending)
      log.log(`[Clip] Smoobu reservation created: ${reservation.id} (${pending.bookingRef})`)
    }
    pending.paid = true
    delete pending.review
    await save()
    return 200
  }

  return async (body) => {
    const id = String(body?.id || body?.payment_request_id || '')
    if (!/^[A-Za-z0-9-]{8,64}$/.test(id)) return 200
    if (!running.has(id)) running.set(id, inOrder(() => confirm(id)).finally(() => running.delete(id)))
    try {
      return await running.get(id)
    } catch (err) {
      log.error(`[Clip][SIN CONFIRMAR] pago ${id}: ${err.message}`)
      return 500
    }
  }
}
