import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError } from '../../api'
import type { Cafe, DayHours, MenuItem } from '../../types'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export function clock(t: string): string {
  const [h, m] = t.split(':').map(Number)
  const suffix = h < 12 || h === 24 ? 'am' : 'pm'
  const hh = h % 12 === 0 ? 12 : h % 12
  return m ? `${hh}:${String(m).padStart(2, '0')} ${suffix}` : `${hh} ${suffix}`
}

const label = (d: DayHours) => (d.closed || !d.open || !d.close ? 'Closed' : `${clock(d.open)} to ${clock(d.close)}`)

/** Opening hours with neighbouring days that share times merged: "Monday to Friday". */
export function Hours({ hours, className }: { hours: DayHours[]; className?: string }) {
  if (!hours?.length || hours.every(d => d.closed || !d.open)) return null
  const groups: { from: number; to: number; text: string }[] = []
  hours.forEach((d, i) => {
    const text = label(d)
    const last = groups[groups.length - 1]
    if (last && last.text === text) last.to = i
    else groups.push({ from: i, to: i, text })
  })
  return (
    <dl className={className}>
      {groups.map(g => (
        <div key={g.from} style={{ display: 'contents' }}>
          <dt>{g.from === g.to ? DAYS[g.from] : `${DAYS[g.from]} to ${DAYS[g.to]}`}</dt>
          <dd>{g.text}</dd>
        </div>
      ))}
    </dl>
  )
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Half-hour slots from opening until an hour before closing, skipping times already past. */
function slots(cafe: Cafe, day: string): string[] {
  const d = new Date(`${day}T00:00`)
  const h = cafe.hours[(d.getDay() + 6) % 7]
  if (!h || h.closed || !h.open || !h.close) return []
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
  const start = toMin(h.open)
  let end = toMin(h.close)
  if (end <= start) end += 24 * 60
  const out: string[] = []
  const now = new Date()
  for (let m = Math.ceil(start / 30) * 30; m <= end - 60; m += 30) {
    const at = new Date(d.getTime() + m * 60000)
    if (at.getTime() < now.getTime() + 15 * 60000) continue
    out.push(`${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}|${iso(at)}`)
  }
  return out
}

export function BookingForm({ cafe, title }: { cafe: Cafe; title?: string }) {
  const [day, setDay] = useState(iso(new Date()))
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [manage, setManage] = useState('')
  const [full, setFull] = useState<{ name: string; phone: string; guests: number; starts_at: string } | null>(null)
  const [waiting, setWaiting] = useState('')
  const open = cafe.hours?.some(d => !d.closed && d.open)
  const times = open ? slots(cafe, day) : []

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const [time, date] = String(f.get('time') || '').split('|')
    if (!time) { setError('Pick a time. If none are listed, the cafe is closed that day.'); return }
    setBusy(true); setError(''); setResult('')
    try {
      const body = { name: String(f.get('name')), phone: String(f.get('phone')), guests: Number(f.get('guests')), starts_at: `${date}T${time}:00` }
      setFull(null); setWaiting('')
      const r = await api<{ starts_at: string; guests: number; table: number; token: string }>(`/api/public/cafes/${cafe.slug}/reservations`, { body }).catch(err => {
        if ((err as ApiError).status === 409) setFull(body)
        throw err
      })
      setManage(r.token)
      const when = new Date(r.starts_at)
      setResult(`Booked: a table for ${r.guests} on ${when.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} at ${clock(time)}. It's table ${r.table}.`)
      e.currentTarget.reset()
    } catch (err) {
      setError((err as ApiError).message)
    } finally { setBusy(false) }
  }

  if (!open) return <div className="s-booking"><h3 className="s-h3">{title || 'Book a table'}</h3><p className="s-muted">Bookings open once the cafe adds its opening hours.</p></div>

  return (
    <form className="s-booking" onSubmit={submit} noValidate>
      <h3 className="s-h3">{title || 'Book a table'}</h3>
      <div className="s-form-row">
        <div className="s-field"><label htmlFor="b-day">Day</label><input id="b-day" type="date" value={day} min={iso(new Date())} onChange={e => setDay(e.currentTarget.value)} required /></div>
        <div className="s-field"><label htmlFor="b-time">Time</label>
          <select id="b-time" name="time">
            {times.length ? times.map(t => <option key={t} value={t}>{clock(t.split('|')[0])}</option>) : <option value="">Closed that day</option>}
          </select></div>
        <div className="s-field"><label htmlFor="b-guests">Guests</label>
          <select id="b-guests" name="guests" defaultValue="2">{Array.from({ length: 10 }, (_, i) => <option key={i}>{i + 1}</option>)}</select></div>
      </div>
      <div className="s-form-row two">
        <div className="s-field"><label htmlFor="b-name">Name for the booking</label><input id="b-name" name="name" autoComplete="name" required maxLength={120} /></div>
        <div className="s-field"><label htmlFor="b-phone">Phone</label><input id="b-phone" name="phone" type="tel" autoComplete="tel" maxLength={40} /></div>
      </div>
      {error && <p className="s-error" role="alert">{error}</p>}
      <button className="s-btn" disabled={busy}>{busy ? 'Booking…' : 'Book a table'}</button>
      {result && <p className="s-sent" role="status">{result} <Link className="s-link" to={`/booking/${manage}`}>Confirm or cancel it here</Link>.</p>}
      {full && !waiting && (
        <p className="s-muted">Full at that time. <button type="button" className="s-link" style={{ background: 'none', border: 0, color: 'inherit', font: 'inherit', padding: 0 }}
          onClick={async () => {
            if (!full.phone) { setError('Add a phone number to join the waitlist.'); return }
            try { const w = await api<{ token: string }>(`/api/public/cafes/${cafe.slug}/waitlist`, { body: { name: full.name, phone: full.phone, guests: full.guests, wanted_at: full.starts_at } }); setWaiting(w.token); setError('') }
            catch (err) { setError((err as ApiError).message) }
          }}>Join the waitlist</button>: if a table frees up, you're booked in automatically.</p>
      )}
      {waiting && <p className="s-sent">You're on the waitlist. <Link className="s-link" to={`/waitlist/${waiting}`}>Follow your place here</Link>.</p>}
    </form>
  )
}

const DIET_LABEL = { veg: 'Vegetarian', egg: 'Contains egg', 'non-veg': 'Non-vegetarian' }

/** A dish's name with its diet mark, description and allergens. */
export function ItemText({ m }: { m: MenuItem }) {
  return (
    <div className="s-item">
      <b>{m.diet && <i className={`diet ${m.diet}`} role="img" aria-label={DIET_LABEL[m.diet]} />}{m.name}</b>
      {m.description && <span>{m.description}</span>}
      {m.allergens?.length > 0 && <span className="s-allergens">Contains {m.allergens.join(', ')}</span>}
      {m.sold_out && <span className="s-allergens">Sold out today</span>}
    </div>
  )
}

/** Today's opening hours in one line, for the short page tops. */
export function todayLine(cafe: Cafe): string {
  const d = cafe.hours?.[(new Date().getDay() + 6) % 7]
  if (!d) return ''
  return d.closed || !d.open || !d.close ? 'Closed today' : `Open today ${clock(d.open)} to ${clock(d.close)}`
}

export function Photo({ src, alt, className }: { src?: string; alt: string; className?: string }) {
  if (!src) return null
  return <div className={`s-photo ${className || ''}`}><div className="s-frame"><img src={src} alt={alt} loading="lazy" /></div></div>
}
