import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, money } from '../../api'
import type { Cafe, DayHours, MenuItem } from '../../types'
import { useGuest } from './account'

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

/** Why guests without an account pay ahead, said the same way everywhere. */
export const PAY_AHEAD_REASON = 'We ask guests without an account to pay ahead. This reduces fake orders and food wastage.'

type Mode = 'dine' | 'pickup'

/** Book a table to eat in, or start a pickup order. A logged-in guest books and pays at the cafe;
 *  a guest without an account pays a deposit a head for a table, or the whole order for pickup. */
export function BookingForm({ cafe, title }: { cafe: Cafe; title?: string }) {
  const { guest, signOut } = useGuest(cafe.slug)
  const [mode, setMode] = useState<Mode>('dine')
  const [day, setDay] = useState(iso(new Date()))
  const [guests, setGuests] = useState(2)
  const [method, setMethod] = useState<'upi' | 'card'>('upi')
  const [result, setResult] = useState('')
  const [receipt, setReceipt] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [manage, setManage] = useState('')
  const [full, setFull] = useState<{ name: string; phone: string; guests: number; starts_at: string } | null>(null)
  const [waiting, setWaiting] = useState('')
  const open = cafe.hours?.some(d => !d.closed && d.open)
  const times = open ? slots(cafe, day) : []
  const c = cafe.currency
  const deposit = guest ? 0 : (cafe.booking_deposit || 0) * guests
  const here = `/c/${cafe.slug}`
  const loginTo = `${here}/login?next=${encodeURIComponent(`${here}#visit`)}`

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget  // kept: after the await below the event no longer points at the form
    const f = new FormData(form)
    const [time, date] = String(f.get('time') || '').split('|')
    if (!time) { setError('Pick a time. If none are listed, the cafe is closed that day.'); return }
    setBusy(true); setError(''); setResult(''); setReceipt(null)
    try {
      const body = { name: String(f.get('name') || ''), phone: String(f.get('phone') || ''), guests, starts_at: `${date}T${time}:00`,
                     method: deposit > 0 ? method : undefined }
      setFull(null); setWaiting('')
      const r = await api<{ starts_at: string; guests: number; table: number; token: string; deposit: number; receipt: string | null }>(
        `/api/public/cafes/${cafe.slug}/reservations`, { body, guest: cafe.slug }).catch(err => {
        if ((err as ApiError).status === 409) setFull({ ...body, name: body.name || guest?.name || '', phone: body.phone || guest?.phone || '' })
        throw err
      })
      setManage(r.token)
      setReceipt(r.receipt)
      const when = new Date(r.starts_at)
      const paid = r.deposit ? ` You paid a ${money(r.deposit, c)} deposit, which comes off your bill.` : ''
      setResult(`Booked: a table for ${r.guests} on ${when.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} at ${clock(time)}. It's table ${r.table}.${paid}`)
      form.reset()
    } catch (err) {
      setError((err as ApiError).message)
    } finally { setBusy(false) }
  }

  if (!open) return <div className="s-booking"><h3 className="s-h3">{title || 'Book a table'}</h3><p className="s-muted">Bookings open once the cafe adds its opening hours.</p></div>

  const who = guest
    ? <p className="s-who">Booking as {guest.name}, {guest.phone}. <button type="button" className="s-link s-plain-btn" onClick={signOut}>Not you?</button></p>
    : <p className="s-who"><Link className="s-link" to={loginTo}>Log in</Link> or <Link className="s-link" to={`${loginTo}&new=1`}>create an account</Link> to {mode === 'dine' ? 'book' : 'order'} and pay at the cafe.</p>

  return (
    <form className="s-booking" onSubmit={submit} noValidate>
      <h3 className="s-h3">{mode === 'pickup' ? 'Order for pickup' : title || 'Book a table'}</h3>
      {cafe.takeaway && (
        <div className="s-seg" role="group" aria-label="Eat in or pick up">
          <button type="button" aria-pressed={mode === 'dine'} onClick={() => setMode('dine')}>Dine in</button>
          <button type="button" aria-pressed={mode === 'pickup'} onClick={() => setMode('pickup')}>Pickup</button>
        </div>
      )}
      {who}
      {mode === 'pickup' ? (
        <>
          <p>Choose your dishes and a time to collect them today, and skip the queue at the counter.</p>
          {!guest && <p className="s-pay-note">Without an account you pay for the order when you place it. {PAY_AHEAD_REASON}</p>}
          <Link className="s-btn" to={`${here}/pickup`}>Choose dishes for pickup</Link>
        </>
      ) : (
        <>
          <div className="s-form-row">
            <div className="s-field"><label htmlFor="b-day">Day</label><input id="b-day" type="date" value={day} min={iso(new Date())} onChange={e => setDay(e.currentTarget.value)} required /></div>
            <div className="s-field"><label htmlFor="b-time">Time</label>
              <select id="b-time" name="time">
                {times.length ? times.map(t => <option key={t} value={t}>{clock(t.split('|')[0])}</option>) : <option value="">Closed that day</option>}
              </select></div>
            <div className="s-field"><label htmlFor="b-guests">Guests</label>
              <select id="b-guests" value={guests} onChange={e => setGuests(+e.currentTarget.value)}>{Array.from({ length: 10 }, (_, i) => <option key={i}>{i + 1}</option>)}</select></div>
          </div>
          {!guest && (
            <div className="s-form-row two">
              <div className="s-field"><label htmlFor="b-name">Name for the booking</label><input id="b-name" name="name" autoComplete="name" required maxLength={120} /></div>
              <div className="s-field"><label htmlFor="b-phone">Phone</label><input id="b-phone" name="phone" type="tel" autoComplete="tel" required minLength={8} maxLength={40} /></div>
            </div>
          )}
          {deposit > 0 && (
            <div className="s-pay">
              <p className="s-pay-note">Without an account you pay a deposit of {money(deposit, c)} ({money(cafe.booking_deposit, c)} a guest) to book. It comes off your bill. Cancel at least 2 hours before and you get it back. {PAY_AHEAD_REASON}</p>
              <fieldset className="s-methods"><legend>Pay the deposit by</legend>
                {([['upi', 'UPI'], ['card', 'Card']] as const).map(([v, l]) => <label key={v}><input type="radio" name="method" value={v} checked={method === v} onChange={() => setMethod(v)} /> {l}</label>)}
              </fieldset>
              <p className="s-muted t-small">Payments here are a demo: no money moves.</p>
            </div>
          )}
          {error && <p className="s-error" role="alert">{error}</p>}
          <button className="s-btn" disabled={busy}>{busy ? 'Booking…' : deposit > 0 ? `Pay ${money(deposit, c)} and book` : 'Book a table'}</button>
          {result && <p className="s-sent" role="status">{result} <Link className="s-link" to={`/booking/${manage}`}>Confirm or cancel it here</Link>{receipt && <>, or see the <Link className="s-link" to={`/receipt/${receipt}`}>deposit receipt</Link></>}.</p>}
          {full && !waiting && (
            <p className="s-muted">Full at that time. <button type="button" className="s-link s-plain-btn"
              onClick={async () => {
                if (!full.phone) { setError('Add a phone number to join the waitlist.'); return }
                try { const w = await api<{ token: string }>(`/api/public/cafes/${cafe.slug}/waitlist`, { body: { name: full.name, phone: full.phone, guests: full.guests, wanted_at: full.starts_at } }); setWaiting(w.token); setError('') }
                catch (err) { setError((err as ApiError).message) }
              }}>Join the waitlist</button>: if a table frees up, you're booked in automatically, with no deposit to pay.</p>
          )}
          {waiting && <p className="s-sent">You're on the waitlist. <Link className="s-link" to={`/waitlist/${waiting}`}>Follow your place here</Link>.</p>}
        </>
      )}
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
