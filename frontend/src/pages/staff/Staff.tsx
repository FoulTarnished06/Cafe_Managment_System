import { useState } from 'react'
import { Route, Routes } from 'react-router-dom'
import { api, ApiError, money } from '../../api'
import { useAuth } from '../../auth'
import AppShell, { Notice, Panel } from '../../components/AppShell'
import { fmtDay, fmtTime, minutesSince, useApi, useLive, useTick } from '../../hooks'
import type { Order, OrderStatus } from '../../types'
import { ClockBar, MyAccount, MyPay, TimeOff } from './People'
import { StockWork } from './StockWork'
import { LoyaltyLookup, WaitlistPanel } from './GuestTools'
import { CloseDay } from './CloseDay'

const NEXT: Record<OrderStatus, OrderStatus | null> = { new: 'preparing', preparing: 'ready', ready: 'served', served: null }
const ACTION: Record<OrderStatus, string> = { new: 'Start preparing', preparing: 'Mark ready', ready: 'Mark served', served: '' }
const COLUMNS: [OrderStatus, string][] = [['new', 'New'], ['preparing', 'Preparing'], ['ready', 'Ready to serve']]
const LATE_MIN = 12

export const STAFF_NAV = [
  { to: '/staff', label: 'Kitchen', end: true },
  { to: '/staff/tables', label: 'Tables and bills' },
  { to: '/staff/bookings', label: 'Bookings' },
  { to: '/staff/stock', label: 'Waste and stock count' },
  { to: '/staff/close', label: 'Close the day' },
  { to: '/staff/shifts', label: 'My shifts' },
  { to: '/staff/pay', label: 'My pay' },
  { to: '/staff/time-off', label: 'Time off and swaps' },
  { to: '/staff/account', label: 'My account' },
]

/** A short two-note chime for a new order, made in the browser so there's no sound file to load. */
function chime() {
  try {
    const ctx = new AudioContext()
    ;[880, 1320].forEach((f, i) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain()
      osc.frequency.value = f
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18)
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.18 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.3)
      osc.connect(gain).connect(ctx.destination)
      osc.start(ctx.currentTime + i * 0.18)
      osc.stop(ctx.currentTime + i * 0.18 + 0.32)
    })
  } catch { /* no sound available */ }
}

export function Kitchen() {
  const { data, setData, error, reload } = useApi<Order[]>('/api/staff/orders')
  const times = useApi<{ count: number; average: number | null; slowest: number | null }>('/api/staff/kitchen-times')
  const [fail, setFail] = useState('')
  const [sound, setSound] = useState(() => localStorage.getItem('dopamine.kitchen-sound') !== 'off')
  useTick()
  const live = useLive((event, payload) => {
    if (event === 'order' && payload) {
      const o = payload as Order
      if (o.status === 'new' && sound && !(data || []).some(x => x.id === o.id)) chime()
      if (o.status === 'ready') times.reload()
      setData(list => {
        const rest = (list || []).filter(x => x.id !== o.id)
        return o.status === 'served' ? rest : [...rest, o].sort((a, b) => a.created_at.localeCompare(b.created_at))
      })
    } else if (event === 'poll') reload()
  })

  async function advance(o: Order) {
    const next = NEXT[o.status]
    if (!next) return
    try {
      const updated = await api<Order>(`/api/staff/orders/${o.id}/status`, { body: { status: next } })
      setData(list => (list || []).map(x => (x.id === o.id ? updated : x)).filter(x => x.status !== 'served'))
    } catch (e) { setFail((e as ApiError).message) }
  }

  const orders = data || []
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <p className="muted">{live ? 'New orders appear here as soon as they are sent.' : 'Reconnecting… the list refreshes every 20 seconds meanwhile.'} Longest wait first.
          {times.data?.count ? ` Today orders took ${times.data.average} min on average to be ready, the slowest ${times.data.slowest} min.` : ''}</p>
        <button className="btn" aria-pressed={sound} onClick={() => { const next = !sound; setSound(next); localStorage.setItem('dopamine.kitchen-sound', next ? 'on' : 'off'); if (next) chime() }}>{sound ? 'Sound on for new orders' : 'Sound off'}</button>
      </div>
      {(error || fail) && <Notice kind="error">{error || fail}</Notice>}
      <div className="kitchen">
        {COLUMNS.map(([status, label]) => {
          const col = orders.filter(o => o.status === status)
          return (
            <div className="k-col" key={status}>
              <h2>{label} <span className="muted">{col.length}</span></h2>
              {!col.length && <p className="empty">Nothing here.</p>}
              {col.map(o => {
                const waited = minutesSince(o.created_at)
                const late = waited >= LATE_MIN && status !== 'ready'
                return (
                  <article className={`ticket ${late ? 'late' : ''}`} key={o.id}>
                    <header><b>{o.table ? `Table ${o.table}` : o.kind === 'takeaway' ? `Pickup: ${o.customer_name}` : 'Counter'}</b><span className="small muted">{o.kind === 'takeaway' && o.pickup_at ? `For ${fmtTime(o.pickup_at)}` : `Order ${o.id}`}</span></header>
                    <p className="small">{status === 'ready' && o.ready_at
                      ? `Ready after ${Math.max(0, Math.round((new Date(o.ready_at).getTime() - new Date(o.created_at).getTime()) / 60000))} min`
                      : late ? <span className="tag warn">Waiting {waited} min</span> : `Waiting ${waited} min`}</p>
                    <ul>{o.lines.map((l, i) => <li key={i}>{l.quantity} × {l.name}</li>)}</ul>
                    {o.note && <p className="small"><b>Note:</b> {o.note}</p>}
                    <button className={`btn ${status === 'new' ? 'primary' : ''}`} onClick={() => advance(o)}>{ACTION[o.status]}</button>
                  </article>
                )
              })}
            </div>
          )
        })}
      </div>
    </>
  )
}

interface FloorLine { id: number; name: string; quantity: number; options: string[]; amount: number; voided: boolean }
interface FloorTable {
  id: number; number: number; seats: number; state: 'free' | 'eating' | 'booked'; bill: number
  bill_subtotal: number; bill_discount: number; bill_tax: number; bill_total: number; bill_paid: number; bill_due: number
  orders: { id: number; status: OrderStatus; total: number; items: string[]; lines: FloorLine[] }[]
  booking: { name: string; guests: number; at: string } | null
}

/** One table's open bill: every line with void, a discount, moving the bill, and taking payment whole or split. */
function BillPanel({ t, tables, onDone }: { t: FloorTable; tables: FloorTable[]; onDone: (msg: string) => void }) {
  const { session } = useAuth()
  const [method, setMethod] = useState('cash')
  const [people, setPeople] = useState(1)
  const [paidShares, setPaidShares] = useState(0)
  const [error, setError] = useState('')
  const c = '₹'
  const run = async (fn: () => Promise<string>) => { try { onDone(await fn()); setError('') } catch (e) { setError((e as ApiError).message) } }
  const share = people - paidShares <= 1 ? t.bill_due : Math.round(t.bill_due / (people - paidShares))
  const receiptLink = (token: string | null) => (token ? ` Receipt: ${location.origin}/receipt/${token}` : '')
  return (
    <div className="bill-panel">
      <ul className="bill-lines">{t.orders.flatMap(o => o.lines.map(l => (
        <li key={l.id} className={l.voided ? 'void' : ''}>
          <span>{l.quantity} × {l.name}{l.options.length ? ` (${l.options.join(', ')})` : ''}</span><span>{money(l.amount, c)}</span>
          {!l.voided && <button className="btn quiet" onClick={() => { const why = prompt(`Why take ${l.name} off the bill?`); if (why) run(async () => { await api(`/api/staff/lines/${l.id}/void`, { body: { reason: why } }); return `${l.name} is off table ${t.number}'s bill.` }) }}>Void</button>}
        </li>)))}</ul>
      <dl className="t-bill"><dt>Items</dt><dd>{money(t.bill_subtotal, c)}</dd>{t.bill_discount > 0 && <><dt>Discount</dt><dd>−{money(t.bill_discount, c)}</dd></>}<dt>GST</dt><dd>{money(t.bill_tax, c)}</dd>{t.bill_paid > 0 && <><dt>Paid so far</dt><dd>−{money(t.bill_paid, c)}</dd></>}</dl>
      {t.bill_paid === 0 && (
        <form className="row" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); run(async () => { await api(`/api/staff/tables/${t.id}/discount`, { body: { percent: +(f.get('pct') || 0), note: f.get('why') } }); return `Discount added to table ${t.number}.` }) }}>
          <label className="sr-only" htmlFor={`pct${t.id}`}>Discount percent</label><input id={`pct${t.id}`} name="pct" className="btn" type="number" min={1} max={100} placeholder="%" style={{ width: 72 }} required />
          <label className="sr-only" htmlFor={`why${t.id}`}>Reason</label><input id={`why${t.id}`} name="why" className="btn" placeholder="Reason" required style={{ width: 140 }} />
          <button className="btn">Discount</button>
        </form>
      )}
      <form className="row" onSubmit={e => { e.preventDefault(); const to = +(new FormData(e.currentTarget).get('to') || 0); run(async () => { const r = await api<{ to: number }>(`/api/staff/tables/${t.id}/move`, { body: { to_table_id: to } }); return `Table ${t.number}'s bill is now on table ${r.to}.` }) }}>
        <label className="sr-only" htmlFor={`mv${t.id}`}>Move to table</label>
        <select id={`mv${t.id}`} name="to" className="btn">{tables.filter(x => x.id !== t.id).map(x => <option key={x.id} value={x.id}>Table {x.number}{x.bill > 0 ? ' (merge bills)' : ''}</option>)}</select>
        <button className="btn">Move bill</button>
      </form>
      <div className="row">
        <label className="sr-only" htmlFor={`sp${t.id}`}>Split between</label>
        <select id={`sp${t.id}`} className="btn" value={people} disabled={paidShares > 0} onChange={e => setPeople(+e.target.value)}>{[1, 2, 3, 4, 5, 6].map(n => <option key={n} value={n}>{n === 1 ? 'One payment' : `Split ${n} ways`}</option>)}</select>
        <label className="sr-only" htmlFor={`m${t.id}`}>Payment method</label>
        <select id={`m${t.id}`} className="btn" value={method} onChange={e => setMethod(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select>
        <button className="btn primary" onClick={() => run(async () => {
          const r = await api<{ paid: number; left: number; receipt: string }>(`/api/staff/tables/${t.id}/pay`, { body: { method, amount: people > 1 ? share : null } })
          setPaidShares(n => n + 1)
          return (r.left > 0 ? `Table ${t.number} paid ${money(r.paid, c)}, ${money(r.left, c)} left.` : `Table ${t.number} paid in full. Its stock use is recorded.`) + receiptLink(r.receipt)
        })}>Take {money(share, c)}{people > 1 ? ` (share ${paidShares + 1} of ${people})` : ''}</button>
      </div>
      {session?.user.role === 'admin' && <p className="muted small">To refund an item that's already paid, use Payments and refunds under Reports.</p>}
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  )
}

/** Pickup orders from the cafe page, by pickup time. Staff take payment when the guest collects. */
function PickupList() {
  const { data, reload } = useApi<Order[]>('/api/staff/takeaway')
  const [method, setMethod] = useState('cash')
  const [msg, setMsg] = useState('')
  useLive(() => reload())
  if (!data?.length) return null
  return (
    <Panel title="Pickup orders">
      {msg && <Notice kind="ok">{msg}</Notice>}
      <ul className="pairs">{data.map(o => (
        <li key={o.id} className="row" style={{ justifyContent: 'space-between' }}>
          <span><b>{o.customer_name}</b>, for {o.pickup_at ? fmtTime(o.pickup_at) : 'now'}: {o.lines.filter(l => !l.voided).map(l => `${l.quantity} × ${l.name}`).join(', ')} <span className="muted">({o.status})</span></span>
          {o.paid ? <span className="tag">Paid online</span> : (
            <span className="row">
              <label className="sr-only" htmlFor={`pm${o.id}`}>Payment method</label>
              <select id={`pm${o.id}`} className="btn" value={method} onChange={e => setMethod(e.target.value)}><option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select>
              <button className="btn" onClick={async () => { try { const r = await api<{ paid: number }>(`/api/staff/takeaway/${o.id}/pay`, { body: { method } }); setMsg(`${o.customer_name} paid ${money(r.paid)}.`); reload() } catch (e) { setMsg((e as ApiError).message) } }}>Take {money(o.due)}</button>
            </span>)}
        </li>))}</ul>
    </Panel>
  )
}

export function Floor() {
  const { session } = useAuth()
  const { data, error, reload } = useApi<FloorTable[]>('/api/staff/floor')
  const [open, setOpen] = useState<number | null>(null)
  const [msg, setMsg] = useState('')
  useLive(() => reload())
  const currency = '₹'
  const tables = data || []
  return (
    <>
      <p className="muted">Tables with an open bill come first. Open a bill to take something off, give a discount, move it to another table or split the payment.</p>
      {error && <Notice kind="error">{error}</Notice>}
      {msg && <Notice kind="ok">{msg}</Notice>}
      <LoyaltyLookup />
      <PickupList />
      {data && !data.length && <p className="empty">No tables yet. {session?.user.role === 'admin' ? 'Add them under Tables.' : 'Ask your admin to add them.'}</p>}
      <div className="floor">
        {[...tables].sort((a, b) => (b.bill > 0 ? 1 : 0) - (a.bill > 0 ? 1 : 0) || a.number - b.number).map(t => (
          <article className={`tbl ${t.state} ${open === t.id ? 'open' : ''}`} key={t.id}>
            <header><b>Table {t.number}</b><span className="small muted">{t.seats} seats</span></header>
            <p className="small">{t.state === 'free' ? 'Free' : t.state === 'booked' && t.booking ? `Booked: ${t.booking.name}, ${t.booking.guests} at ${fmtTime(t.booking.at)}` : `Open bill ${money(t.bill, currency)}`}</p>
            {t.orders.map(o => <p className="small muted" key={o.id}>{o.items.join(', ')}, {o.status}</p>)}
            {t.bill > 0 && (open === t.id
              ? <><BillPanel t={t} tables={tables} onDone={m => { setMsg(m); reload() }} /><button className="btn quiet" onClick={() => setOpen(null)}>Close the bill</button></>
              : <button className="btn" onClick={() => setOpen(t.id)}>Open the bill, {money(t.bill, currency)}</button>)}
          </article>
        ))}
      </div>
    </>
  )
}

interface Booking { id: number; name: string; phone: string; guests: number; starts_at: string; status: string; table: number | null; deposit: number; deposit_left: number; deposit_refunded: number; account: boolean }

/** What a booking paid ahead, and what became of it. */
function depositText(b: Booking): string {
  if (!b.deposit) return b.account ? 'Has an account' : ''
  const used = b.deposit - b.deposit_left - b.deposit_refunded
  const parts = [`${money(b.deposit)} deposit`]
  if (used > 0) parts.push(`${money(used)} off the bill`)
  if (b.deposit_refunded > 0) parts.push('refunded')
  else if (b.status === 'cancelled' && b.deposit_left > 0) parts.push('kept')
  return parts.join(', ')
}

export function Bookings({ path = '/api/staff/reservations' }: { path?: string }) {
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10))
  const { data, error, reload } = useApi<Booking[]>(`${path}?day=${day}`, [day])
  useLive(e => e === 'reservation' && reload())
  async function set(b: Booking, status: string) {
    await api(`/api/staff/reservations/${b.id}/status`, { body: { status } })
    reload()
  }
  return (
    <Panel title="Bookings" actions={<div className="field"><label htmlFor="bday" className="sr-only">Day</label><input id="bday" type="date" value={day} onChange={e => setDay(e.target.value)} /></div>}>
      {error && <Notice kind="error">{error}</Notice>}
      {data && !data.length && <p className="empty">No bookings for this day.</p>}
      {!!data?.length && (
        <div className="table-wrap"><table>
          <thead><tr><th>When</th><th>Name</th><th className="num">Guests</th><th className="num">Table</th><th>Phone</th><th>Paid ahead</th><th>Status</th><th /></tr></thead>
          <tbody>{data.map(b => (
            <tr key={b.id}>
              <td>{fmtDay(b.starts_at)}, {fmtTime(b.starts_at)}</td><td>{b.name}</td><td className="num">{b.guests}</td>
              <td className="num">{b.table ?? ''}</td><td>{b.phone}</td>
              <td>{depositText(b)}</td><td>{b.status}</td>
              <td className="row">{b.status === 'booked' && <><button className="btn" onClick={() => set(b, 'seated')}>Seat</button><button className="btn quiet" onClick={() => set(b, 'cancelled')}>Cancel</button></>}</td>
            </tr>))}</tbody>
        </table></div>
      )}
    </Panel>
  )
}

interface ShiftRow { id: number; name: string; starts_at: string; ends_at: string }

export function MyShifts() {
  const { data, error } = useApi<{ mine: ShiftRow[]; today: ShiftRow[] }>('/api/staff/shifts')
  return (
    <div className="grid-2">
      <Panel title="Your next shifts">
        {error && <Notice kind="error">{error}</Notice>}
        {data && !data.mine.length && <p className="empty">No shifts in the next two weeks.</p>}
        <ul>{data?.mine.map(s => <li key={s.id}>{fmtDay(s.starts_at)}: {fmtTime(s.starts_at)} to {fmtTime(s.ends_at)}</li>)}</ul>
      </Panel>
      <Panel title="On shift today">
        {data && !data.today.length && <p className="empty">Nobody is scheduled today.</p>}
        <ul>{data?.today.map(s => <li key={s.id}>{s.name}: {fmtTime(s.starts_at)} to {fmtTime(s.ends_at)}</li>)}</ul>
      </Panel>
    </div>
  )
}

export default function StaffPortal() {
  const { session } = useAuth()
  const nav = session?.user.role === 'admin' ? [...STAFF_NAV, { to: '/admin', label: 'Back to admin', end: true }] : STAFF_NAV
  return (
    <Routes>
      <Route index element={<AppShell nav={nav} title="Kitchen"><Kitchen /></AppShell>} />
      <Route path="tables" element={<AppShell nav={nav} title="Tables and bills"><Floor /></AppShell>} />
      <Route path="bookings" element={<AppShell nav={nav} title="Bookings"><WaitlistPanel /><Bookings /></AppShell>} />
      <Route path="shifts" element={<AppShell nav={nav} title="My shifts"><ClockBar /><MyShifts /></AppShell>} />
      <Route path="close" element={<AppShell nav={nav} title="Close the day"><CloseDay /></AppShell>} />
      <Route path="stock" element={<AppShell nav={nav} title="Waste and stock count"><StockWork /></AppShell>} />
      <Route path="pay" element={<AppShell nav={nav} title="My pay"><MyPay /></AppShell>} />
      <Route path="time-off" element={<AppShell nav={nav} title="Time off and swaps"><TimeOff /></AppShell>} />
      <Route path="account" element={<AppShell nav={nav} title="My account"><MyAccount /></AppShell>} />
    </Routes>
  )
}
