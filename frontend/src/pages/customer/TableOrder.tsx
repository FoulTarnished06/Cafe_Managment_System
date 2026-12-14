import QRCode from 'qrcode'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, ApiError, money } from '../../api'
import type { Cafe, MenuItem, Order, OrderStatus } from '../../types'
import { ItemText } from './common'
import { OptionPicker, cartKey, lineLabel, priceWith, type CartLine } from './ordering'
import { AfterPay } from './Guest'
import './site.css'
import './order.css'
import './styles-v2.css'

type Suggestion = { item_id: number; name: string; price: number; reason: string } | null
type Bill = { orders: Order[]; subtotal: number; discount: number; tax: number; total: number; paid: number; due: number }
const STAGES: OrderStatus[] = ['new', 'preparing', 'ready', 'served']
const STAGE_LABEL: Record<OrderStatus, string> = { new: 'Sent', preparing: 'Being made', ready: 'On its way', served: 'Served' }
const EMPTY: Bill = { orders: [], subtotal: 0, discount: 0, tax: 0, total: 0, paid: 0, due: 0 }

/** A UPI code for the bill. It points at a demo address, so scanning it can't move real money. */
export function UpiCode({ cafe, label, amount }: { cafe: Cafe; label: string; amount: number }) {
  const [src, setSrc] = useState('')
  const link = `upi://pay?pa=${cafe.slug}@dopamine-demo&pn=${encodeURIComponent(cafe.name)}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(label)}`
  useEffect(() => { QRCode.toDataURL(link, { margin: 1, width: 360 }).then(setSrc) }, [link])
  return (
    <div className="t-upi">
      {src && <img src={src} alt={`UPI code for ${money(amount, cafe.currency)}`} />}
      <p className="s-muted t-small">Scan with any UPI app to pay {cafe.name}, or tap the button once you have paid. In this demo the code goes nowhere.</p>
    </div>
  )
}

/** GST, discount and what's left to pay, as the bill shows them. */
export function BillLines({ b, cafe }: { b: Omit<Bill, 'orders'>; cafe: Cafe }) {
  const c = cafe.currency
  return (
    <dl className="t-bill">
      <dt>Items</dt><dd>{money(b.subtotal, c)}</dd>
      {b.discount > 0 && <><dt>Discount</dt><dd>−{money(b.discount, c)}</dd></>}
      <dt>GST at {cafe.gst_rate}%{cafe.gst_included ? ', included' : ''}</dt><dd>{cafe.gst_included ? money(b.tax, c) : `+${money(b.tax, c)}`}</dd>
      {b.paid > 0 && <><dt>Paid so far</dt><dd>−{money(b.paid, c)}</dd></>}
    </dl>
  )
}

export default function TableOrder() {
  const { token } = useParams()
  const [data, setData] = useState<{ cafe: Cafe; table: { number: number }; menu: MenuItem[] } | null>(null)
  const [error, setError] = useState('')
  const [cart, setCart] = useState<Record<string, CartLine>>({})
  const [picking, setPicking] = useState<MenuItem | null>(null)
  const [category, setCategory] = useState('All')
  const [note, setNote] = useState('')
  const [suggestion, setSuggestion] = useState<Suggestion>(null)
  const [bill, setBill] = useState<Bill>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [method, setMethod] = useState('upi')
  const [people, setPeople] = useState(1)
  const [receipts, setReceipts] = useState<{ token: string; amount: number }[]>([])
  const [paid, setPaid] = useState('')

  useEffect(() => {
    api<typeof data>(`/api/public/tables/${token}`).then(d => { setData(d); if (d) document.title = `${d.cafe.name}, table ${d.table.number}` })
      .catch((e: ApiError) => setError(e.message))
  }, [token])

  // The order tracker refreshes every few seconds while there's an open bill.
  useEffect(() => {
    let stop = false
    const load = () => api<Bill>(`/api/public/tables/${token}/bill`).then(b => !stop && setBill(b)).catch(() => {})
    load()
    const t = setInterval(load, 5000)
    return () => { stop = true; clearInterval(t) }
  }, [token])

  const keys = Object.keys(cart)
  const itemIds = [...new Set(keys.map(k => cart[k].item_id))]
  useEffect(() => {
    if (!itemIds.length) { setSuggestion(null); return }
    const t = setTimeout(() => {
      api<{ suggestion: Suggestion }>(`/api/public/tables/${token}/suggest`, { body: { item_ids: itemIds } })
        .then(r => setSuggestion(r.suggestion)).catch(() => setSuggestion(null))
    }, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, itemIds.join(',')])

  const byId = useMemo(() => Object.fromEntries((data?.menu || []).map(m => [m.id, m])), [data])
  const categories = useMemo(() => ['All', ...new Set((data?.menu || []).map(m => m.category || 'Menu'))], [data])

  if (error) return <main className="plain"><h1>{error}</h1></main>
  if (!data) return <main className="plain" aria-busy="true"><p>Loading the menu…</p></main>
  const { cafe, table, menu } = data
  const c = cafe.currency

  const put = (item: MenuItem, options: string[], n = 1) => {
    const k = cartKey(item.id, options)
    setCart(x => {
      const next = { ...x }
      const q = (next[k]?.quantity || 0) + n
      if (q < 1) delete next[k]; else next[k] = { item_id: item.id, options, quantity: q }
      return next
    })
  }
  const add = (m: MenuItem) => (m.options?.length ? setPicking(m) : put(m, []))
  const total = keys.reduce((s, k) => s + priceWith(byId[cart[k].item_id], cart[k].options) * cart[k].quantity, 0)
  const count = keys.reduce((s, k) => s + cart[k].quantity, 0)
  const countOf = (id: number) => keys.filter(k => cart[k].item_id === id).reduce((s, k) => s + cart[k].quantity, 0)

  async function send() {
    setBusy(true); setNotice('')
    try {
      await api(`/api/public/tables/${token}/orders`, { body: { lines: keys.map(k => cart[k]), note } })
      setCart({}); setNote(''); setPaid('')
      setNotice('Sent to the kitchen. You can follow it below.')
      setBill(await api(`/api/public/tables/${token}/bill`))
      document.getElementById('your-orders')?.scrollIntoView({ behavior: 'smooth' })
    } catch (e) { setNotice((e as ApiError).message) } finally { setBusy(false) }
  }

  // When the bill is split, each person pays an equal share; the last share takes what's left over from rounding.
  const parts = Math.max(1, people)
  const sharesLeft = Math.max(1, parts - receipts.length)
  const share = sharesLeft <= 1 ? bill.due : Math.round(bill.due / sharesLeft)

  async function pay() {
    setBusy(true)
    try {
      const r = await api<{ paid: number; left: number; receipt: string }>(`/api/public/tables/${token}/pay`, { body: { method, amount: parts > 1 ? share : null } })
      setReceipts(x => [...x, { token: r.receipt, amount: r.paid }])
      setPaid(r.left > 0 ? `Paid ${money(r.paid, c)}. ${money(r.left, c)} left for the others.` : `All paid. Thanks for coming.`)
      setBill(await api(`/api/public/tables/${token}/bill`))
    } catch (e) { setPaid((e as ApiError).message) } finally { setBusy(false) }
  }

  const shown = menu.filter(m => category === 'All' || (m.category || 'Menu') === category)

  return (
    <div className="site t-page" data-theme={cafe.theme}>
      <div className="s-sheet">
        <header className="s-top-bar"><div className="wrap s-top"><span className="s-mark">{cafe.name}</span><span className="t-table">Table {table.number}</span></div></header>
        <main className="wrap t-grid">
          <section aria-labelledby="menu-h">
            <h1 id="menu-h" className="s-h2">Order from table {table.number}</h1>
            <div className="t-cats" role="group" aria-label="Show">
              {categories.map(k => <button key={k} aria-pressed={k === category} onClick={() => setCategory(k)}>{k}</button>)}
            </div>
            {!menu.length && <p className="s-muted">The menu isn't ready yet. Ask a member of staff to take your order.</p>}
            <ul className="t-menu">
              {shown.map(m => (
                <li key={m.id}>
                  {m.photo && <img src={m.photo} alt="" loading="lazy" />}
                  <ItemText m={m} />
                  <em>{money(m.price, c)}</em>
                  {m.sold_out ? <span className="t-soldout">Sold out</span> : <button className="t-add" onClick={() => add(m)} aria-label={`Add ${m.name}`}>{countOf(m.id) ? `Add (${countOf(m.id)})` : m.options?.length ? 'Choose' : 'Add'}</button>}
                </li>
              ))}
            </ul>
          </section>

          <aside className="t-side">
            <section className="t-panel" aria-labelledby="cart-h">
              <h2 id="cart-h" className="s-h3">Your order</h2>
              {!keys.length && <p className="s-muted">Nothing yet. Add something from the menu.</p>}
              <ul className="t-lines">
                {keys.map(k => {
                  const l = cart[k], m = byId[l.item_id]
                  return (
                    <li key={k}>
                      <span>{lineLabel(m?.name, l.options)}</span>
                      <span className="t-step">
                        <button onClick={() => put(m, l.options, -1)} aria-label={`One less ${m?.name}`}>−</button>
                        <b aria-live="polite">{l.quantity}</b>
                        <button onClick={() => put(m, l.options, 1)} aria-label={`One more ${m?.name}`}>+</button>
                      </span>
                      <span className="t-amt">{money(priceWith(m, l.options) * l.quantity, c)}</span>
                    </li>
                  )
                })}
              </ul>
              {suggestion && byId[suggestion.item_id] && (
                <div className="t-suggest">
                  <p className="s-muted">{suggestion.reason}</p>
                  <b>{suggestion.name}</b>
                  <button className="t-add" onClick={() => add(byId[suggestion.item_id])}>Add for {money(suggestion.price, c)}</button>
                </div>
              )}
              {keys.length > 0 && (
                <>
                  <div className="s-field"><label htmlFor="note">Note for the kitchen</label>
                    <input id="note" value={note} maxLength={240} onChange={e => setNote(e.currentTarget.value)} placeholder="Less spice, no onion…" /></div>
                  <div className="t-total"><span>{count} {count === 1 ? 'item' : 'items'}</span><span>{money(total, c)}</span></div>
                  <button className="s-btn t-wide" onClick={send} disabled={busy}>{busy ? 'Sending…' : 'Send to kitchen'}</button>
                </>
              )}
              {notice && <p className="s-sent" role="status">{notice}</p>}
            </section>

            {(bill.orders.length > 0 || paid) && (
              <section className="t-panel" id="your-orders" aria-labelledby="orders-h">
                <h2 id="orders-h" className="s-h3">Your bill</h2>
                {bill.orders.map(o => (
                  <div className="t-track" key={o.id}>
                    <p>{o.lines.filter(l => !l.voided).map(l => `${l.quantity} × ${lineLabel(l.name, l.options)}`).join(', ')}</p>
                    <ol className="t-stages" aria-label={`Order ${o.id}: ${STAGE_LABEL[o.status]}`}>
                      {STAGES.map((s, i) => <li key={s} className={i <= STAGES.indexOf(o.status) ? 'done' : ''}>{STAGE_LABEL[s]}</li>)}
                    </ol>
                  </div>
                ))}
                {bill.due > 0 && (
                  <>
                    <BillLines b={bill} cafe={cafe} />
                    <div className="t-total"><span>To pay</span><span>{money(bill.due, c)}</span></div>
                    <div className="s-field"><label htmlFor="split">Split the bill</label>
                      <select id="split" value={people} onChange={e => setPeople(+e.target.value)} disabled={receipts.length > 0}>
                        {[1, 2, 3, 4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n === 1 ? 'One person pays' : `Between ${n} people`}</option>)}
                      </select></div>
                    {parts > 1 && <p className="s-muted t-small">Share {receipts.length + 1} of {parts}: {money(share, c)}. Each person pays their own share, by any method.</p>}
                    <fieldset className="t-methods"><legend>Pay with</legend>
                      {[['upi', 'UPI'], ['card', 'Card'], ['cash', 'Cash at the counter']].map(([v, l]) => (
                        <label key={v}><input type="radio" name="method" value={v} checked={method === v} onChange={() => setMethod(v)} /> {l}</label>
                      ))}
                    </fieldset>
                    {method === 'upi' && <UpiCode cafe={cafe} label={`Table ${table.number}`} amount={share} />}
                    <button className={keys.length ? 't-add t-wide' : 's-btn t-wide'} onClick={pay} disabled={busy}>
                      {method === 'upi' ? `I have paid ${money(share, c)}` : method === 'cash' ? `Pay ${money(share, c)} in cash` : `Pay ${money(share, c)} by card`}</button>
                    <p className="s-muted t-small">Payments here are a demo: no money moves.</p>
                  </>
                )}
                {paid && <p className="s-sent" role="status">{paid}</p>}
                {receipts.length > 0 && <AfterPay key={receipts[receipts.length - 1].token} cafe={cafe} receipt={receipts[receipts.length - 1].token} />}
                {receipts.length > 0 && <ul className="t-receipts">{receipts.map((r, i) => (
                  <li key={r.token}><Link to={`/receipt/${r.token}`} target="_blank" className="s-link">Receipt {receipts.length > 1 ? i + 1 : ''} for {money(r.amount, c)}</Link></li>
                ))}</ul>}
              </section>
            )}
          </aside>
        </main>
      </div>
      {picking && <OptionPicker item={picking} cafe={cafe} onClose={() => setPicking(null)} onAdd={opts => { put(picking, opts); setPicking(null) }} />}
    </div>
  )
}
