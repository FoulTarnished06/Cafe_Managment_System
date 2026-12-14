import { useState } from 'react'
import { Route, Routes } from 'react-router-dom'
import { api, ApiError, money } from '../../api'
import { useAuth } from '../../auth'
import AppShell, { Notice, Panel } from '../../components/AppShell'
import { fmtDay, fmtTime, minutesSince, useApi, useLive, useTick } from '../../hooks'
import type { Order, OrderStatus } from '../../types'
import { ClockBar, MyAccount, MyPay, TimeOff } from './People'

const NEXT: Record<OrderStatus, OrderStatus | null> = { new: 'preparing', preparing: 'ready', ready: 'served', served: null }
const ACTION: Record<OrderStatus, string> = { new: 'Start preparing', preparing: 'Mark ready', ready: 'Mark served', served: '' }
const COLUMNS: [OrderStatus, string][] = [['new', 'New'], ['preparing', 'Preparing'], ['ready', 'Ready to serve']]
const LATE_MIN = 12

export const STAFF_NAV = [
  { to: '/staff', label: 'Kitchen', end: true },
  { to: '/staff/tables', label: 'Tables and bills' },
  { to: '/staff/bookings', label: 'Bookings' },
  { to: '/staff/shifts', label: 'My shifts' },
  { to: '/staff/pay', label: 'My pay' },
  { to: '/staff/time-off', label: 'Time off and swaps' },
  { to: '/staff/account', label: 'My account' },
]

export function Kitchen() {
  const { data, setData, error, reload } = useApi<Order[]>('/api/staff/orders')
  const [fail, setFail] = useState('')
  useTick()
  const live = useLive((event, payload) => {
    if (event === 'order' && payload) {
      const o = payload as Order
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
      <p className="muted">{live ? 'New orders appear here as soon as they are sent.' : 'Reconnecting… the list refreshes every 20 seconds meanwhile.'} Longest wait first.</p>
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
                    <header><b>{o.table ? `Table ${o.table}` : 'Counter'}</b><span className="small muted">Order {o.id}</span></header>
                    <p className="small">{late ? <span className="tag warn">Waiting {waited} min</span> : `Waiting ${waited} min`}</p>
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

interface FloorTable {
  id: number; number: number; seats: number; state: 'free' | 'eating' | 'booked'; bill: number
  orders: { id: number; status: OrderStatus; total: number; items: string[] }[]
  booking: { name: string; guests: number; at: string } | null
}

export function Floor() {
  const { session } = useAuth()
  const { data, error, reload } = useApi<FloorTable[]>('/api/staff/floor')
  const [method, setMethod] = useState<Record<number, string>>({})
  const [msg, setMsg] = useState('')
  useLive(() => reload())
  const currency = '₹'

  async function pay(t: FloorTable) {
    try {
      const r = await api<{ paid: number }>(`/api/staff/tables/${t.id}/pay`, { body: { method: method[t.id] || 'cash' } })
      setMsg(`Table ${t.number} paid ${money(r.paid, currency)}. Its stock use is recorded.`)
      reload()
    } catch (e) { setMsg((e as ApiError).message) }
  }

  return (
    <>
      <p className="muted">Tables with an open bill come first. Taking payment closes the bill and takes the ingredients out of stock.</p>
      {error && <Notice kind="error">{error}</Notice>}
      {msg && <Notice kind="ok">{msg}</Notice>}
      {data && !data.length && <p className="empty">No tables yet. {session?.user.role === 'admin' ? 'Add them under Tables.' : 'Ask your admin to add them.'}</p>}
      <div className="floor">
        {[...(data || [])].sort((a, b) => (b.bill > 0 ? 1 : 0) - (a.bill > 0 ? 1 : 0) || a.number - b.number).map(t => (
          <article className={`tbl ${t.state}`} key={t.id}>
            <header><b>Table {t.number}</b><span className="small muted">{t.seats} seats</span></header>
            <p className="small">{t.state === 'free' ? 'Free' : t.state === 'booked' && t.booking ? `Booked: ${t.booking.name}, ${t.booking.guests} at ${fmtTime(t.booking.at)}` : `Open bill ${money(t.bill, currency)}`}</p>
            {t.orders.map(o => <p className="small muted" key={o.id}>{o.items.join(', ')} · {o.status}</p>)}
            {t.bill > 0 && (
              <div className="row">
                <label className="sr-only" htmlFor={`m${t.id}`}>Payment method for table {t.number}</label>
                <select id={`m${t.id}`} className="btn" value={method[t.id] || 'cash'} onChange={e => setMethod(m => ({ ...m, [t.id]: e.target.value }))}>
                  <option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option>
                </select>
                <button className="btn primary" onClick={() => pay(t)}>Take {money(t.bill, currency)}</button>
              </div>
            )}
          </article>
        ))}
      </div>
    </>
  )
}

interface Booking { id: number; name: string; phone: string; guests: number; starts_at: string; status: string; table: number | null }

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
          <thead><tr><th>When</th><th>Name</th><th className="num">Guests</th><th className="num">Table</th><th>Phone</th><th>Status</th><th /></tr></thead>
          <tbody>{data.map(b => (
            <tr key={b.id}>
              <td>{fmtDay(b.starts_at)}, {fmtTime(b.starts_at)}</td><td>{b.name}</td><td className="num">{b.guests}</td>
              <td className="num">{b.table ?? ''}</td><td>{b.phone}</td><td>{b.status}</td>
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
      <Route path="bookings" element={<AppShell nav={nav} title="Bookings"><Bookings /></AppShell>} />
      <Route path="shifts" element={<AppShell nav={nav} title="My shifts"><ClockBar /><MyShifts /></AppShell>} />
      <Route path="pay" element={<AppShell nav={nav} title="My pay"><MyPay /></AppShell>} />
      <Route path="time-off" element={<AppShell nav={nav} title="Time off and swaps"><TimeOff /></AppShell>} />
      <Route path="account" element={<AppShell nav={nav} title="My account"><MyAccount /></AppShell>} />
    </Routes>
  )
}
