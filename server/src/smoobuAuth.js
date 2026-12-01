import crypto from 'crypto'

// Firma HMAC-SHA256 de las solicitudes a la API de Smoobu (obligatoria desde el 31-oct-2026).
// Cadena firmada: METODO \n RUTA \n QUERY \n TIMESTAMP \n NONCE \n SHA256(cuerpo) \n API_KEY

const rfc3986 = (s) =>
  encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

export const canonicalQuery = (search) => {
  const pairs = [...new URLSearchParams(search).entries()]
  pairs.sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
  return pairs.map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`).join('&')
}

export const signSmoobuRequest = ({
  method,
  url,
  body,
  apiKey,
  apiSecret,
  now = new Date(),
  nonce = crypto.randomUUID()
}) => {
  const u = new URL(url)
  const timestamp = now.toISOString().replace(/\.\d{3}Z$/, 'Z')
  const bodyHash = crypto.createHash('sha256').update(body == null ? '' : String(body)).digest('hex')
  const canonical = [
    String(method || 'GET').toUpperCase(),
    u.pathname,
    canonicalQuery(u.search),
    timestamp,
    nonce,
    bodyHash,
    apiKey
  ].join('\n')
  const signature = crypto.createHmac('sha256', apiSecret).update(canonical).digest('base64')
  return { 'X-API-Key': apiKey, 'X-Timestamp': timestamp, 'X-Nonce': nonce, 'X-Signature': signature }
}
