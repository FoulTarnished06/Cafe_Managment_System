import QRCode from 'qrcode'
import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, ApiError, money } from '../../api'
import type { Cafe, MenuItem, Order, OrderStatus } from '../../types'
import { ItemText } from './common'
import './site.css'
import './order.css'
import './styles-v2.css'

type Suggestion = { item_id: number; name: string; price: number; reason: string } | null

/** A UPI code for the bill. It points at a demo address, so scanning it can't move real money. */
function UpiCode({ cafe, table, amount }: { cafe: Cafe; table: number; amount: number }) {
  const [src, setSrc] = useState('')
  const link = `upi://pay?pa=${cafe.slug}@dopamine-demo&pn=${encodeURIComponent(cafe.name)}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Table ${table}`)}`
  useEffect(() => { QRCode.toDataURL(link, { margin: 1, width: 360 }).then(setSrc) }, [link])
  return (
    <div className="t-upi">
      {src && <img src={src} alt={`UPI code for ${money(amount, cafe.currency)}`} />}
      <p className="s-muted t-small">Scan with any UPI app to pay {cafe.name}, or tap the button once you have paid. In this demo the code goes nowhere.</p>
    </div>
  )
}
const STAGES: OrderStatus[] = ['new', 'preparing', 'ready', 'served']
const STAGE_LABEL: Record<OrderStatus, string> = { new: 'Sent', preparing: 'Being made', ready: 'On its way', served: 'Served' }

export default function TableOrder() {
  const { token } = useParams()
  const [data, setData] = useState<{ cafe: Cafe; table: { number: number }; menu: MenuItem[] } | null>(null)
  const [error, setError] = useState('')
  const [cart, setCart] = useState<Record<number, number>>({})
  const [category, setCategory] = useState('All')
  const [note, setNote] = useState('')
  const [suggestion, setSuggestion] = useState<Suggestion>(null)
  const [bill, setBill] = useState<{ orders: Order[]; total: number }>({ orders: [], total: 0 })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [method, setMethod] = useState('upi')
  const [paid, setPaid] = useState('')

  useEffect(() => {
    api<typeof data>(`/api/public/tables/${token}`).then(d => { setData(d); if (d) document.title = `${d.cafe.name}, table ${d.table.number}` })
      .catch((e: ApiError) => setError(e.message))
  }, [token])

  // The order tracker refreshes every few seconds while there's an open bill.
  useEffect(() => {
    let stop = false
    const load = () => api<typeof bill>(`/api/public/tables/${token}/bill`).then(b => !stop && setBill(b)).catch(() => {})
    load()
    const t = setInterval(load, 5000)
    return () => { stop = true; clearInterval(t) }
  }, [token])

  const ids = Object.keys(cart).map(Number)
  useEffect(() => {
    if (!ids.length) { setSuggestion(null); return }
    const t = setTimeout(() => {
      api<{ suggestion: Suggestion }>(`/api/public/tables/${token}/suggest`, { body: { item_ids: ids } })
        .then(r => setSuggestion(r.suggestion)).catch(() => setSuggestion(null))
    }, 250)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, ids.join(',')])

  const byId = useMemo(() => Object.fromEntries((data?.menu || []).map(m => [m.id, m])), [data])
  const categories = useMemo(() => ['All', ...new Set((data?.menu || []).map(m => m.category || 'Menu'))], [data])

  if (error) return <main className="plain"><h1>{error}</h1></main>
  if (!data) return <main className="plain" aria-busy="true"><p>Loading the menu…</p></main>
  const { cafe, table, menu } = data
  const c = cafe.currency
  const add = (id: number) => setCart(x => ({ ...x, [id]: (x[id] || 0) + 1 }))
  const remove = (id: number) => setCart(x => { const n = { ...x }; if (--n[id] < 1) delete n[id]; return n })
  const total = ids.reduce((s, id) => s + (byId[id]?.price || 0) * cart[id], 0)
  const count = ids.reduce((s, id) => s + cart[id], 0)

  async function send() {
    setBusy(true); setNotice('')
    try {
      await api(`/api/public/tables/${token}/orders`, { body: { lines: ids.map(id => ({ item_id: id, quantity: cart[id] })), note } })
      setCart({}); setNote(''); setPaid('')
      setNotice('Sent to the kitchen. You can follow it below.')
      setBill(await api(`/api/public/tables/${token}/bill`))
      document.getElementById('your-orders')?.scrollIntoView({ behavior: 'smooth' })
    } catch (e) { setNotice((e as ApiError).message) } finally { setBusy(false) }
  }

  async function pay() {
    setBusy(true)
    try {
      const r = await api<{ paid: number }>(`/api/public/tables/${token}/pay`, { body: { method } })
      setPaid(`Paid ${money(r.paid, c)} by ${method === 'upi' ? 'UPI' : method}. Thanks for coming.`)
      setBill({ orders: [], total: 0 })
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
                  <button className="t-add" onClick={() => add(m.id)} aria-label={`Add ${m.name}`}>{cart[m.id] ? `Add (${cart[m.id]})` : 'Add'}</button>
                </li>
              ))}
            </ul>
          </section>

          <aside className="t-side">
            <section className="t-panel" aria-labelledby="cart-h">
              <h2 id="cart-h" className="s-h3">Your order</h2>
              {!ids.length && <p className="s-muted">Nothing yet. Add something from the menu.</p>}
              <ul className="t-lines">
                {ids.map(id => (
                  <li key={id}>
                    <span>{byId[id]?.name}</span>
                    <span className="t-step">
                      <button onClick={() => remove(id)} aria-label={`One less ${byId[id]?.name}`}>−</button>
                      <b aria-live="polite">{cart[id]}</b>
                      <button onClick={() => add(id)} aria-label={`One more ${byId[id]?.name}`}>+</button>
                    </span>
                    <span className="t-amt">{money((byId[id]?.price || 0) * cart[id], c)}</span>
                  </li>
                ))}
              </ul>
              {suggestion && (
                <div className="t-suggest">
                  <p className="s-muted">{suggestion.reason}</p>
                  <b>{suggestion.name}</b>
                  <button className="t-add" onClick={() => add(suggestion.item_id)}>Add for {money(suggestion.price, c)}</button>
                </div>
              )}
              {ids.length > 0 && (
                <>
                  <div className="s-field"><label htmlFor="note">Note for the kitchen</label>
                    <input id="note" value={note} maxLength={240} onChange={e => setNote(e.currentTarget.value)} placeholder="Less sugar, no onion…" /></div>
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
                    <p>{o.lines.map(l => `${l.quantity} × ${l.name}`).join(', ')}</p>
                    <ol className="t-stages" aria-label={`Order ${o.id}: ${STAGE_LABEL[o.status]}`}>
                      {STAGES.map((s, i) => <li key={s} className={i <= STAGES.indexOf(o.status) ? 'done' : ''}>{STAGE_LABEL[s]}</li>)}
                    </ol>
                  </div>
                ))}
                {bill.orders.length > 0 && (
                  <>
                    <div className="t-total"><span>To pay</span><span>{money(bill.total, c)}</span></div>
                    <fieldset className="t-methods"><legend>Pay with</legend>
                      {[['upi', 'UPI'], ['card', 'Card'], ['cash', 'Cash at the counter']].map(([v, l]) => (
                        <label key={v}><input type="radio" name="method" value={v} checked={method === v} onChange={() => setMethod(v)} /> {l}</label>
                      ))}
                    </fieldset>
                    {method === 'upi' && <UpiCode cafe={cafe} table={table.number} amount={bill.total} />}
                    <button className={ids.length ? 't-add t-wide' : 's-btn t-wide'} onClick={pay} disabled={busy}>
                      {method === 'upi' ? `I have paid ${money(bill.total, c)}` : method === 'cash' ? `Pay ${money(bill.total, c)} in cash` : `Pay ${money(bill.total, c)} by card`}</button>
                    <p className="s-muted t-small">Payments here are a demo: no money moves.</p>
                  </>
                )}
                {paid && <p className="s-sent" role="status">{paid}</p>}
              </section>
            )}
          </aside>
        </main>
      </div>
    </div>
  )
}
