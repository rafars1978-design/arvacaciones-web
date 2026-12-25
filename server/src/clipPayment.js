// Confirmación de un pago de Clip. La única fuente válida es la consulta autenticada
// GET /v2/checkout/{id}; el cuerpo del aviso solo sirve para saber qué consultar.
// Ante cualquier dato ausente o distinto NO se reserva: queda para revisión humana.

const toCents = (value) => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
  const cents = Math.round(n * 100)
  return Number.isFinite(n) && cents > 0 && Math.abs(n * 100 - cents) < 1e-6 ? cents : null
}

// expected: { paymentRequestId, bookingRef, amountMxn }
export const checkPayment = (status, expected) => {
  if (!status || status.status !== 'CHECKOUT_COMPLETED') return { paid: false }
  const problems = []
  if (!expected.paymentRequestId || status.payment_request_id !== expected.paymentRequestId) problems.push('id')
  const refs = [status.metadata?.me_reference_id, status.metadata?.external_reference].filter(Boolean)
  if (!expected.bookingRef || !refs.length || refs.some((r) => r !== expected.bookingRef)) problems.push('referencia')
  if (status.currency !== 'MXN') problems.push('moneda')
  const cents = toCents(status.amount)
  if (cents === null || cents !== toCents(expected.amountMxn)) problems.push('importe')
  return { paid: true, ok: problems.length === 0, problems }
}
