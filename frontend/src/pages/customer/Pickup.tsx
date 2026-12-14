import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api, ApiError, money } from '../../api'
import type { Cafe, MenuItem, Order, OrderStatus } from '../../types'
import { clock, ItemText, PAY_AHEAD_REASON } from './common'
import { useGuest } from './account'
import { OptionPicker, cartKey, lineLabel, priceWith, type CartLine } from './ordering'
import { useCafe } from './Site'
import { BillLines, UpiCode } from './TableOrder'
import { AfterPay } from './Guest'
import './site.css'
import './order.css'
import './styles-v2.css'

const pad = (n: number) => String(n).padStart(2, '0')

/** Pickup times every 15 minutes, from 20 minutes from now until 30 minutes before today's closing. */
function pickupSlots(cafe: Cafe): Date[] {
  const now = new Date()
  const day = cafe.hours?.[(now.getDay() + 6) % 7]
  if (!day || day.closed || !day.open || !day.close) return []
  const at = (t: string) => { const d = new Date(now); d.setHours(+t.slice(0, 2), +t.slice(3, 5), 0, 0); return d }
  const open = at(day.open)
  const close = at(day.close)
  if (close <= open) close.setDate(close.getDate() + 1)
  const out: Date[] = []
  const start = new Date(Math.max(now.getTime() + 20 * 60000, open.getTime()))
  start.setMinutes(Math.ceil(start.getMinutes() / 15) * 15, 0, 0)
  for (let t = start; t.getTime() <= close.getTime() - 30 * 60000; t = new Date(t.getTime() + 15 * 60000)) out.push(t)
  return out
}

export function PickupOrder() {
  const { slug } = useParams()
  const { data, error } = useCafe(slug)
  const go = useNavigate()
  const [cart, setCart] = useState<Record<string, CartLine>>({})
  const [picking, setPicking] = useState<MenuItem | null>(null)
  const [fail, setFail] = useState('')
  const [busy, setBusy] = useState(false)
  const [method, setMethod] = useState<'upi' | 'card'>('upi')
  const { guest, signOut } = useGuest(slug)
  const byId = useMemo(() => Object.fromEntries((data?.menu || []).map(m => [m.id, m])), [data])
  useEffect(() => { if (data) document.title = `Order for pickup from ${data.cafe.name}` }, [data])
  if (error) return <main className="plain"><h1>{error}</h1></main>
  if (!data) return <main className="plain" aria-busy="true"><p>Loading the menu…</p></main>
  const { cafe, menu } = data
  const c = cafe.currency
  const slots = pickupSlots(cafe)
  const keys = Object.keys(cart)
  const put = (item: MenuItem, options: string[], n = 1) => setCart(x => {
    const k = cartKey(item.id, options), next = { ...x }, q = (next[k]?.quantity || 0) + n
    if (q < 1) delete next[k]; else next[k] = { item_id: item.id, options, quantity: q }
    return next
  })
  const total = keys.reduce((s, k) => s + priceWith(byId[cart[k].item_id], cart[k].options) * cart[k].quantity, 0)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true); setFail('')
    try {
      const r = await api<{ token: string }>(`/api/public/cafes/${slug}/takeaway`, { guest: slug, body: {
        name: f.get('name') || '', phone: f.get('phone') || '', pickup_at: f.get('when'), note: f.get('note'), lines: keys.map(k => cart[k]),
        method: guest ? undefined : method } })
      go(`/pickup/${r.token}`)
    } catch (err) { setFail((err as ApiError).message) } finally { setBusy(false) }
  }

  return (
    <div className="site t-page" data-theme={cafe.theme}>
      <div className="s-sheet">
        <header className="s-top-bar"><div className="wrap s-top"><Link to={`/c/${cafe.slug}`} className="s-mark">{cafe.name}</Link><span className="t-table">Pickup</span></div></header>
        <main className="wrap t-grid">
          <section aria-labelledby="pk-h">
            <h1 id="pk-h" className="s-h2">Order for pickup</h1>
            {!cafe.takeaway && <p className="s-muted">{cafe.name} isn't taking pickup orders online right now.</p>}
            {cafe.takeaway && !slots.length && <p className="s-muted">There are no pickup times left today. Come back during opening hours.</p>}
            <ul className="t-menu">{menu.map(m => (
              <li key={m.id}>
                {m.photo && <img src={m.photo} alt="" loading="lazy" />}
                <ItemText m={m} />
                <em>{money(m.price, c)}</em>
                {m.sold_out ? <span className="t-soldout">Sold out</span> : <button className="t-add" onClick={() => (m.options?.length ? setPicking(m) : put(m, []))} aria-label={`Add ${m.name}`} disabled={!cafe.takeaway}>{m.options?.length ? 'Choose' : 'Add'}</button>}
              </li>))}</ul>
          </section>
          <aside className="t-side">
            <form className="t-panel" onSubmit={submit} aria-labelledby="pk-cart">
              <h2 id="pk-cart" className="s-h3">Your order</h2>
              {!keys.length && <p className="s-muted">Nothing yet. Add something from the menu.</p>}
              <ul className="t-lines">{keys.map(k => {
                const l = cart[k], m = byId[l.item_id]
                return (
                  <li key={k}><span>{lineLabel(m?.name, l.options)}</span>
                    <span className="t-step"><button type="button" onClick={() => put(m, l.options, -1)} aria-label={`One less ${m?.name}`}>−</button><b>{l.quantity}</b>
                      <button type="button" onClick={() => put(m, l.options, 1)} aria-label={`One more ${m?.name}`}>+</button></span>
                    <span className="t-amt">{money(priceWith(m, l.options) * l.quantity, c)}</span></li>
                )
              })}</ul>
              {keys.length > 0 && slots.length > 0 && (
                <>
                  <div className="t-total"><span>Total</span><span>{money(total, c)}</span></div>
                  <div className="s-field"><label htmlFor="pk-when">Pickup time today</label>
                    <select id="pk-when" name="when">{slots.map(s => <option key={s.getTime()} value={`${s.getFullYear()}-${pad(s.getMonth() + 1)}-${pad(s.getDate())}T${pad(s.getHours())}:${pad(s.getMinutes())}:00`}>{clock(`${pad(s.getHours())}:${pad(s.getMinutes())}`)}</option>)}</select></div>
                  {guest ? (
                    <p className="s-who">Ordering as {guest.name}, {guest.phone}. <button type="button" className="s-link s-plain-btn" onClick={signOut}>Not you?</button></p>
                  ) : (
                    <div className="s-form-row two">
                      <div className="s-field"><label htmlFor="pk-name">Name</label><input id="pk-name" name="name" autoComplete="name" required maxLength={120} /></div>
                      <div className="s-field"><label htmlFor="pk-phone">Phone</label><input id="pk-phone" name="phone" type="tel" autoComplete="tel" required minLength={8} maxLength={40} /></div>
                    </div>
                  )}
                  <div className="s-field"><label htmlFor="pk-note">Note for the kitchen</label><input id="pk-note" name="note" maxLength={240} /></div>
                  {!guest && (
                    <>
                      <p className="s-pay-note">Without an account you pay for the order now. {PAY_AHEAD_REASON} <Link className="s-link" to={`/c/${slug}/login?next=${encodeURIComponent(`/c/${slug}/pickup`)}`}>Log in</Link> to pay when you collect.</p>
                      <fieldset className="s-methods"><legend>Pay by</legend>
                        {([['upi', 'UPI'], ['card', 'Card']] as const).map(([v, l]) => <label key={v}><input type="radio" name="method" value={v} checked={method === v} onChange={() => setMethod(v)} /> {l}</label>)}
                      </fieldset>
                    </>
                  )}
                  {fail && <p className="s-error" role="alert">{fail}</p>}
                  <button className="s-btn t-wide" disabled={busy}>{busy ? 'Sending…' : guest ? 'Place pickup order' : `Pay ${money(total, c)} and place order`}</button>
                  <p className="s-muted t-small">{guest ? 'Pay now on the next screen, or at the counter when you collect.' : 'Payments here are a demo: no money moves.'}</p>
                </>
              )}
            </form>
          </aside>
        </main>
      </div>
      {picking && <OptionPicker item={picking} cafe={cafe} onClose={() => setPicking(null)} onAdd={o => { put(picking, o); setPicking(null) }} />}
    </div>
  )
}

const STAGES: OrderStatus[] = ['new', 'preparing', 'ready', 'served']
const LABEL: Record<OrderStatus, string> = { new: 'Received', preparing: 'Being made', ready: 'Ready to collect', served: 'Collected' }

/** A pickup guest follows their order here, and can pay online. */
export function PickupStatus() {
  const { token } = useParams()
  const [d, setD] = useState<{ order: Order; cafe: Cafe; subtotal: number; discount: number; tax: number; total: number; paid: number; due: number; receipt: string | null } | null>(null)
  const [error, setError] = useState('')
  const [method, setMethod] = useState('upi')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let stop = false
    const load = () => api<NonNullable<typeof d>>(`/api/public/takeaway/${token}`).then(x => { if (!stop) { setD(x); document.title = `Your order at ${x.cafe.name}` } }).catch((e: ApiError) => setError(e.message))
    load()
    const t = setInterval(load, 6000)
    return () => { stop = true; clearInterval(t) }
  }, [token])
  if (error) return <main className="plain"><h1>{error}</h1></main>
  if (!d) return <main className="plain" aria-busy="true"><p>Loading…</p></main>
  const { order: o, cafe } = d
  const c = cafe.currency
  async function pay() {
    setBusy(true)
    try { await api(`/api/public/takeaway/${token}/pay`, { body: { method } }); setD(await api(`/api/public/takeaway/${token}`)) }
    catch (e) { setError((e as ApiError).message) } finally { setBusy(false) }
  }
  return (
    <div className="site t-page" data-theme={cafe.theme}>
      <div className="s-sheet">
        <header className="s-top-bar"><div className="wrap s-top"><Link to={`/c/${cafe.slug}`} className="s-mark">{cafe.name}</Link><span className="t-table">Pickup</span></div></header>
        <main className="wrap t-narrow">
          <h1 className="s-h2">{LABEL[o.status]}</h1>
          <p className="s-lede">{o.customer_name}, collect at {o.pickup_at ? clock(o.pickup_at.slice(11, 16)) : 'the counter'}{cafe.address ? ` from ${cafe.address}` : ''}. Keep this page open: it updates by itself.</p>
          <ol className="t-stages">{STAGES.map((s, i) => <li key={s} className={i <= STAGES.indexOf(o.status) ? 'done' : ''}>{LABEL[s]}</li>)}</ol>
          <section className="t-panel">
            <ul className="t-lines">{o.lines.filter(l => !l.voided).map(l => <li key={l.id}><span>{l.quantity} × {lineLabel(l.name, l.options)}</span><span /><span className="t-amt">{money(l.unit_price * l.quantity, c)}</span></li>)}</ul>
            <BillLines b={d} cafe={cafe} />
            <div className="t-total"><span>{d.due > 0 ? 'To pay' : 'Paid'}</span><span>{money(d.due > 0 ? d.due : d.total, c)}</span></div>
            {d.due > 0 && (
              <>
                <fieldset className="t-methods"><legend>Pay now, or at the counter</legend>
                  {[['upi', 'UPI'], ['card', 'Card']].map(([v, l]) => <label key={v}><input type="radio" name="m" checked={method === v} onChange={() => setMethod(v)} /> {l}</label>)}
                </fieldset>
                {method === 'upi' && <UpiCode cafe={cafe} label={`Pickup ${o.customer_name}`} amount={d.due} />}
                <button className="s-btn t-wide" onClick={pay} disabled={busy}>{method === 'upi' ? `I have paid ${money(d.due, c)}` : `Pay ${money(d.due, c)} by card`}</button>
                <p className="s-muted t-small">Payments here are a demo: no money moves.</p>
              </>
            )}
            {d.receipt && <Link className="s-link" to={`/receipt/${d.receipt}`} target="_blank">Your receipt</Link>}
            {d.receipt && <AfterPay cafe={cafe} receipt={d.receipt} />}
          </section>
        </main>
      </div>
    </div>
  )
}
