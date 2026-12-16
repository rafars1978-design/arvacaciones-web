// Dates as YYYY-MM-DD in the visitor's own time zone (toISOString would jump a day in the evening)
const toISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const todayISO = () => toISO(new Date())

export const addDays = (iso, days) => {
  const [y, m, d] = iso.split('-').map(Number)
  return toISO(new Date(y, m - 1, d + days))
}

// After picking an arrival, keep the departure if it is still after it; otherwise move it next to the
// arrival, so the departure calendar opens on the same month instead of jumping back to today.
export const departureFor = (arrival, departure, minNights = 1) => {
  if (!arrival) return departure
  if (departure && departure > arrival) return departure
  return addDays(arrival, Math.max(1, Number(minNights) || 1))
}

export const isStay = (arrival, departure) =>
  /^\d{4}-\d{2}-\d{2}$/.test(arrival || '') && /^\d{4}-\d{2}-\d{2}$/.test(departure || '') && departure > arrival && arrival >= todayISO()

export const prettyDate = (iso, lang) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' })
}
