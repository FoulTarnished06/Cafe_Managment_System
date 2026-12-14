import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, ApiError, money } from '../../api'
import type { Cafe } from '../../types'
import { clock } from './common'
import '../../themes/themes'
import './site.css'
import './order.css'
import './styles-v2.css'

interface MiniCafe { name: string; slug: string; theme: string; address?: string; phone?: string; currency?: string }
const when = (iso: string) => `${new Date(iso).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} at ${clock(iso.slice(11, 16))}`

function Frame({ cafe, children }: { cafe: MiniCafe; children: React.ReactNode }) {
  return (
    <div className="site t-page" data-theme={cafe.theme}>
      <div className="s-sheet">
        <header className="s-top-bar"><div className="wrap s-top"><Link to={`/c/${cafe.slug}`} className="s-mark">{cafe.name}</Link></div></header>
        <main className="wrap t-narrow">{children}</main>
      </div>
    </div>
  )
}

/** A guest's own booking: confirm they're coming, or cancel so the table goes to someone waiting. */
export function BookingPage() {
  const { token } = useParams()
  const [b, setB] = useState<{ name: string; guests: number; starts_at: string; status: string; table: number | null; confirmed: boolean; cafe: MiniCafe
    deposit: number; deposit_left: number; refundable: boolean; refund_hours: number } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api<NonNullable<typeof b>>(`/api/public/bookings/${token}`).then(x => { setB(x); document.title = `Your booking at ${x.cafe.name}` }).catch((e: ApiError) => setError(e.message)) }, [token])
  if (error && !b) return <main className="plain"><h1>{error}</h1></main>
  if (!b) return <main className="plain" aria-busy="true"><p>Loading…</p></main>
  const act = async (what: 'confirm' | 'cancel') => {
    const keep = b.deposit_left > 0 && !b.refundable ? ` Your ${money(b.deposit_left, b.cafe.currency)} deposit is kept, as it's less than ${b.refund_hours} hours before.` : ''
    if (what === 'cancel' && !confirm(`Cancel this booking? The table goes to the next guest waiting.${keep}`)) return
    try { setB(await api(`/api/public/bookings/${token}/${what}`, { body: {} })); setError('') } catch (e) { setError((e as ApiError).message) }
  }
  const cancelled = b.status === 'cancelled'
  return (
    <Frame cafe={b.cafe}>
      <h1 className="s-h2">{cancelled ? 'Booking cancelled' : b.confirmed ? "You're confirmed" : 'Your booking'}</h1>
      <p className="s-lede">{b.name}, a table for {b.guests} on {when(b.starts_at)}{b.table ? `, table ${b.table}` : ''}.{b.cafe.address ? ` ${b.cafe.address}.` : ''}</p>
      {!cancelled && b.status === 'booked' && (
        <div className="s-act">
          {!b.confirmed && <button className="s-btn" onClick={() => act('confirm')}>Confirm I'm coming</button>}
          <button className="s-link" style={{ background: 'none', border: 0, color: 'inherit', font: 'inherit', minHeight: 44 }} onClick={() => act('cancel')}>Cancel the booking</button>
        </div>
      )}
      {b.deposit > 0 && (
        <p>{cancelled
          ? (b.deposit_left > 0 ? `Your ${money(b.deposit, b.cafe.currency)} deposit was kept, as the booking was cancelled less than ${b.refund_hours} hours before.` : `Your ${money(b.deposit, b.cafe.currency)} deposit has been refunded.`)
          : `You paid a ${money(b.deposit, b.cafe.currency)} deposit. ${b.deposit_left < b.deposit ? `${money(b.deposit - b.deposit_left, b.cafe.currency)} of it has come off your bill.` : 'It comes off your bill.'} ${b.status === 'booked' ? (b.refundable ? `Cancel at least ${b.refund_hours} hours before and you get it back.` : `It's less than ${b.refund_hours} hours to go, so a cancellation keeps the deposit.`) : ''}`}</p>
      )}
      {cancelled && <p><Link className="s-link" to={`/c/${b.cafe.slug}#visit`}>Book another time</Link></p>}
      {error && <p className="s-error" role="alert">{error}</p>}
      <p className="s-muted t-small">Keep this page's address to come back to your booking.</p>
    </Frame>
  )
}

/** A guest's place on the waitlist. It turns into a booking by itself when a table frees up. */
export function WaitlistPage() {
  const { token } = useParams()
  const [w, setW] = useState<{ name: string; guests: number; wanted_at: string; status: string; ahead: number; booking_token: string | null; table: number | null; cafe: MiniCafe } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let stop = false
    const load = () => api<NonNullable<typeof w>>(`/api/public/waitlist/${token}`).then(x => { if (!stop) { setW(x); document.title = `Waitlist at ${x.cafe.name}` } }).catch((e: ApiError) => setError(e.message))
    load()
    const t = setInterval(load, 15000)
    return () => { stop = true; clearInterval(t) }
  }, [token])
  if (error) return <main className="plain"><h1>{error}</h1></main>
  if (!w) return <main className="plain" aria-busy="true"><p>Loading…</p></main>
  return (
    <Frame cafe={w.cafe}>
      <h1 className="s-h2">{w.status === 'booked' ? 'A table came free' : w.status === 'removed' ? 'Off the waitlist' : "You're on the waitlist"}</h1>
      {w.status === 'waiting' && <p className="s-lede">{w.name}, for {w.guests} on {when(w.wanted_at)}. {w.ahead ? `${w.ahead} ${w.ahead === 1 ? 'party is' : 'parties are'} ahead of you.` : "You're first in line."} If someone cancels, you're booked in automatically and this page says so.</p>}
      {w.status === 'booked' && <p className="s-lede">You're booked: table {w.table} on {when(w.wanted_at)}. <Link className="s-link" to={`/booking/${w.booking_token}`}>See or cancel your booking</Link>.</p>}
      {w.status === 'removed' && <p className="s-lede">The cafe took you off the waitlist. <Link className="s-link" to={`/c/${w.cafe.slug}#visit`}>Try another time</Link>.</p>}
    </Frame>
  )
}

/** After paying: collect a loyalty stamp and say how it was. Feedback goes only to the cafe. */
export function AfterPay({ cafe, receipt }: { cafe: Cafe; receipt: string }) {
  const [card, setCard] = useState<{ stamps: number; needed: number; toward_next: number; rewards_ready: number; reward: string } | null>(null)
  const [sent, setSent] = useState(false)
  const [rating, setRating] = useState(0)
  const [error, setError] = useState('')
  async function stamp(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    try { setCard(await api(`/api/public/receipts/${receipt}/stamp`, { body: { phone: new FormData(e.currentTarget).get('phone') } })); setError('') } catch (err) { setError((err as ApiError).message) }
  }
  async function feedback(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!rating) { setError('Pick how many stars, from 1 to 5.'); return }
    try { await api(`/api/public/receipts/${receipt}/feedback`, { body: { rating, comment: new FormData(e.currentTarget).get('comment') } }); setSent(true); setError('') } catch (err) { setError((err as ApiError).message) }
  }
  return (
    <div className="t-after">
      {cafe.loyalty_stamps > 0 && (card
        ? <p className="s-sent">{card.rewards_ready > 0 ? `You've earned ${card.reward || 'a reward'}. Ask at the counter.` : `Stamped: ${card.toward_next} of ${card.needed} towards ${card.reward || 'a reward'}.`}</p>
        : <form className="s-form-row two" onSubmit={stamp}>
            <div className="s-field"><label htmlFor="lc-phone">Loyalty card: your phone</label><input id="lc-phone" name="phone" type="tel" autoComplete="tel" required minLength={8} /></div>
            <button className="t-add" style={{ alignSelf: 'end' }}>Collect a stamp</button>
          </form>)}
      {sent ? <p className="s-sent">Thanks. The cafe reads every note.</p> : (
        <form className="t-feedback" onSubmit={feedback}>
          <fieldset className="t-stars"><legend>How was it?</legend>
            {[1, 2, 3, 4, 5].map(n => <label key={n}><input type="radio" name="stars" aria-label={`${n} out of 5`} checked={rating === n} onChange={() => setRating(n)} /><span aria-hidden="true">{n}</span></label>)}
          </fieldset>
          <div className="s-field"><label htmlFor="fb-c">Anything to tell the cafe? (optional)</label><textarea id="fb-c" name="comment" maxLength={1000} rows={2} /></div>
          <button className="t-add">Send to the cafe</button>
          <p className="s-muted t-small">Only the cafe sees this. It isn't posted anywhere.</p>
        </form>
      )}
      {error && <p className="s-error" role="alert">{error}</p>}
    </div>
  )
}
