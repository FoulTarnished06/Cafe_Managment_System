import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { api, ApiError, getGuestToken, money, setGuestToken } from '../../api'
import type { Cafe } from '../../types'
import { clock } from './common'
import { useCafe } from './Site'
import './site.css'
import './order.css'
import './styles-v2.css'

export interface Guest { id: number; name: string; email: string; phone: string }
interface GuestBooking { id: number; token: string; guests: number; starts_at: string; status: string; table: number | null }
interface GuestOrder { id: number; token: string | null; total: number; status: string; paid: boolean; pickup_at: string | null; created_at: string }
interface AccountData { customer: Guest; bookings: GuestBooking[]; orders: GuestOrder[] }

/** The guest logged in at this cafe, if any. Reloads when they log in or out in another tab. */
export function useGuest(slug: string | undefined) {
  const [data, setData] = useState<AccountData | null>(null)
  const [loading, setLoading] = useState(!!(slug && getGuestToken(slug)))
  const load = useCallback(() => {
    if (!slug || !getGuestToken(slug)) { setData(null); setLoading(false); return }
    setLoading(true)
    api<AccountData>(`/api/public/cafes/${slug}/account`, { guest: slug })
      .then(setData).catch(() => setData(null)).finally(() => setLoading(false))
  }, [slug])
  useEffect(() => {
    load()
    const onStorage = (e: StorageEvent) => { if (e.key === `dopamine.guest.${slug}`) load() }
    addEventListener('storage', onStorage)
    return () => removeEventListener('storage', onStorage)
  }, [load, slug])
  const signOut = () => { if (slug) setGuestToken(slug, null); setData(null) }
  return { guest: data?.customer ?? null, account: data, loading, signOut, reload: load }
}

/** The header link: the guest's name when logged in, otherwise Log in. */
export function GuestLink({ slug }: { slug: string }) {
  const { guest } = useGuest(slug)
  return <Link className="s-guest-link" to={guest ? `/c/${slug}/account` : `/c/${slug}/login`}>{guest ? guest.name.split(' ')[0] : 'Log in'}</Link>
}

function Frame({ cafe, children, wide }: { cafe: Cafe; children: ReactNode; wide?: boolean }) {
  return (
    <div className="site t-page" data-theme={cafe.theme}>
      <div className="s-sheet">
        <header className="s-top-bar"><div className="wrap s-top"><Link to={`/c/${cafe.slug}`} className="s-mark">{cafe.name}</Link></div></header>
        <main className={`wrap ${wide ? 't-account' : 't-narrow'}`}>{children}</main>
      </div>
    </div>
  )
}

/** Log in or create an account at one cafe. With an account, bookings and pickup orders need no payment ahead. */
export function GuestLogin() {
  const { slug = '' } = useParams()
  const { data, error } = useCafe(slug)
  const [params] = useSearchParams()
  const go = useNavigate()
  const [mode, setMode] = useState<'login' | 'signup'>(params.get('new') ? 'signup' : 'login')
  const [fail, setFail] = useState('')
  const [busy, setBusy] = useState(false)
  const next = params.get('next')
  useEffect(() => { if (data) document.title = `${mode === 'login' ? 'Log in' : 'Create an account'} at ${data.cafe.name}` }, [data, mode])
  if (error) return <main className="plain"><h1>{error}</h1></main>
  if (!data) return <main className="plain" aria-busy="true"><p>Loading…</p></main>
  const { cafe } = data

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true); setFail('')
    try {
      const body = mode === 'login' ? { email: f.get('email'), password: f.get('password') }
        : { name: f.get('name'), email: f.get('email'), phone: f.get('phone'), password: f.get('password') }
      const s = await api<{ token: string }>(`/api/public/cafes/${slug}/account/${mode}`, { body })
      setGuestToken(slug, s.token)
      go(next && next.startsWith('/') ? next : `/c/${slug}/account`)
    } catch (err) { setFail((err as ApiError).message) } finally { setBusy(false) }
  }

  const deposit = cafe.booking_deposit > 0 ? ` instead of a ${money(cafe.booking_deposit, cafe.currency)} deposit a guest` : ''
  return (
    <Frame cafe={cafe}>
      <h1 className="s-h2">{mode === 'login' ? `Log in to ${cafe.name}` : `Create an account at ${cafe.name}`}</h1>
      <p className="s-lede">With an account you book a table or order for pickup and pay at the cafe{deposit}. Your bookings and orders are kept in one place.</p>
      <div className="s-seg" role="group" aria-label="Log in or create an account">
        <button type="button" aria-pressed={mode === 'login'} onClick={() => { setMode('login'); setFail('') }}>Log in</button>
        <button type="button" aria-pressed={mode === 'signup'} onClick={() => { setMode('signup'); setFail('') }}>Create an account</button>
      </div>
      <form className="s-booking" onSubmit={submit} key={mode}>
        {mode === 'signup' && (
          <div className="s-form-row two">
            <div className="s-field"><label htmlFor="g-name">Name</label><input id="g-name" name="name" autoComplete="name" required maxLength={120} /></div>
            <div className="s-field"><label htmlFor="g-phone">Phone</label><input id="g-phone" name="phone" type="tel" autoComplete="tel" required minLength={8} maxLength={40} /></div>
          </div>
        )}
        <div className="s-form-row two">
          <div className="s-field"><label htmlFor="g-email">Email</label><input id="g-email" name="email" type="email" autoComplete="email" required /></div>
          <div className="s-field"><label htmlFor="g-pass">Password</label>
            <input id="g-pass" name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'signup' ? 8 : 1} /></div>
        </div>
        {mode === 'signup' && <p className="s-muted t-small">At least 8 characters for the password.</p>}
        {fail && <p className="s-error" role="alert">{fail}</p>}
        <button className="s-btn" disabled={busy}>{busy ? 'One moment…' : mode === 'login' ? 'Log in' : 'Create account'}</button>
      </form>
      <p className="s-muted t-small">Or <Link className="s-link" to={next && next.startsWith('/') ? next : `/c/${slug}#visit`}>book without an account</Link>, paying ahead.</p>
    </Frame>
  )
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
const ORDER_STATUS: Record<string, string> = { new: 'Received', preparing: 'Being made', ready: 'Ready to collect', served: 'Collected' }

/** A guest's bookings and pickup orders at one cafe. */
export function GuestAccount() {
  const { slug = '' } = useParams()
  const { data, error } = useCafe(slug)
  const { guest, account, loading, signOut } = useGuest(slug)
  const go = useNavigate()
  useEffect(() => { if (data) document.title = `Your account at ${data.cafe.name}` }, [data])
  useEffect(() => { if (!loading && !guest) go(`/c/${slug}/login?next=${encodeURIComponent(`/c/${slug}/account`)}`, { replace: true }) }, [loading, guest, go, slug])
  if (error) return <main className="plain"><h1>{error}</h1></main>
  if (!data || !account) return <main className="plain" aria-busy="true"><p>Loading…</p></main>
  const { cafe } = data
  const now = Date.now()
  const upcoming = account.bookings.filter(b => b.status !== 'cancelled' && new Date(b.starts_at).getTime() > now - 3 * 3600e3)
  const past = account.bookings.filter(b => !upcoming.includes(b))
  return (
    <Frame cafe={cafe} wide>
      <h1 className="s-h2">{guest?.name}</h1>
      <p className="s-lede">{guest?.email}, {guest?.phone}. You book and order here without paying ahead.</p>
      <div className="s-act">
        <Link className="s-btn" to={`/c/${slug}#visit`}>Book a table</Link>
        {cafe.takeaway && <Link className="s-link" to={`/c/${slug}/pickup`}>Order for pickup</Link>}
        <button type="button" className="s-link s-plain-btn" onClick={() => { signOut(); go(`/c/${slug}`) }}>Log out</button>
      </div>
      <div className="t-account-cols">
        <section aria-labelledby="ac-b">
          <h2 id="ac-b" className="s-h3">Your bookings</h2>
          {!upcoming.length && <p className="s-muted">No bookings coming up.</p>}
          <ul className="t-list">{upcoming.map(b => (
            <li key={b.id}><Link className="s-link" to={`/booking/${b.token}`}>{day(b.starts_at)} at {clock(b.starts_at.slice(11, 16))}</Link>
              <span className="s-muted">{b.guests} {b.guests === 1 ? 'guest' : 'guests'}{b.table ? `, table ${b.table}` : ''}{b.status === 'seated' ? ', seated' : ''}</span></li>
          ))}</ul>
          {past.length > 0 && <>
            <h3 className="t-sub">Earlier and cancelled</h3>
            <ul className="t-list">{past.map(b => (
              <li key={b.id}><span>{day(b.starts_at)} at {clock(b.starts_at.slice(11, 16))}</span><span className="s-muted">{b.status === 'cancelled' ? 'Cancelled' : `${b.guests} guests`}</span></li>
            ))}</ul>
          </>}
        </section>
        <section aria-labelledby="ac-o">
          <h2 id="ac-o" className="s-h3">Your pickup orders</h2>
          {!account.orders.length && <p className="s-muted">No pickup orders yet.</p>}
          <ul className="t-list">{account.orders.map(o => (
            <li key={o.id}>{o.token ? <Link className="s-link" to={`/pickup/${o.token}`}>{day(o.created_at)}{o.pickup_at ? `, collect at ${clock(o.pickup_at.slice(11, 16))}` : ''}</Link> : <span>{day(o.created_at)}</span>}
              <span className="s-muted">{money(o.total, cafe.currency)}, {o.paid ? 'paid' : 'pay when you collect'}. {ORDER_STATUS[o.status]}</span></li>
          ))}</ul>
        </section>
      </div>
    </Frame>
  )
}
