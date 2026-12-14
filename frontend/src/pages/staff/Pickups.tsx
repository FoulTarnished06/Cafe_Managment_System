import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, ApiError, money } from '../../api'
import { Notice, Panel } from '../../components/AppShell'
import { fmtTime, useApi, useLive } from '../../hooks'
import type { Order, OrderStatus } from '../../types'

const STATUS: Record<OrderStatus, string> = { new: 'New', preparing: 'Being made', ready: 'Ready to collect', served: 'Collected' }
const NEXT: Record<OrderStatus, [OrderStatus, string] | null> = {
  new: ['preparing', 'Start preparing'], preparing: ['ready', 'Mark ready'], ready: ['served', 'Mark collected'], served: null,
}

/** Pickup orders placed on the cafe page, soonest pickup first. They stay here until collected and paid. */
export function PickupOrders() {
  const { data, error, reload } = useApi<Order[]>('/api/staff/takeaway')
  const [method, setMethod] = useState<Record<number, string>>({})
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  useLive(() => reload())
  const orders = data || []
  const unpaid = orders.filter(o => !o.paid).length

  const step = async (o: Order, to: OrderStatus) => {
    try { await api(`/api/staff/orders/${o.id}/status`, { body: { status: to } }); setMsg(null); reload() }
    catch (e) { setMsg({ kind: 'error', text: (e as ApiError).message }) }
  }
  const pay = async (o: Order) => {
    try {
      const r = await api<{ paid: number }>(`/api/staff/takeaway/${o.id}/pay`, { body: { method: method[o.id] || 'cash' } })
      setMsg({ kind: 'ok', text: `${o.customer_name} paid ${money(r.paid)}.` }); reload()
    } catch (e) { setMsg({ kind: 'error', text: (e as ApiError).message }) }
  }

  return (
    <Panel title="Waiting to be collected">
      <p className="muted">Orders guests placed on your page to collect at the counter, soonest first. The kitchen sees them on its screen too.
        {orders.length > 0 && ` ${orders.length} waiting${unpaid ? `, ${unpaid} still to pay at the counter` : ', all paid'}.`}</p>
      {error && <Notice kind="error">{error}</Notice>}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {data && !orders.length && <p className="empty">No pickup orders waiting. A new one shows here as soon as a guest places it.</p>}
      {orders.length > 0 && (
        <div className="table-wrap"><table>
          <thead><tr><th>Collect at</th><th>Guest</th><th>Phone</th><th>Order</th><th className="num">Total</th><th>Payment</th><th>Status</th><th /></tr></thead>
          <tbody>{orders.map(o => {
            const next = NEXT[o.status]
            return (
              <tr key={o.id}>
                <td>{o.pickup_at ? fmtTime(o.pickup_at) : 'Now'}</td>
                <td>{o.customer_name}</td>
                <td>{o.customer_phone ? <a href={`tel:${o.customer_phone.replace(/\s/g, '')}`}>{o.customer_phone}</a> : ''}</td>
                <td>{o.lines.filter(l => !l.voided).map(l => `${l.quantity} × ${l.name}${l.options?.length ? ` (${l.options.join(', ')})` : ''}`).join(', ')}
                  {o.note && <span className="small muted"><br />Note: {o.note}</span>}</td>
                <td className="num">{money(o.total)}</td>
                <td>{o.paid ? 'Paid online' : (
                  <span className="row">
                    <label className="sr-only" htmlFor={`pm${o.id}`}>How {o.customer_name} pays</label>
                    <select id={`pm${o.id}`} className="btn" value={method[o.id] || 'cash'} onChange={e => setMethod(m => ({ ...m, [o.id]: e.target.value }))}>
                      <option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option></select>
                    <button className="btn" onClick={() => pay(o)}>Take {money(o.due)}</button>
                  </span>)}</td>
                <td>{STATUS[o.status]}</td>
                <td>{next && <button className="btn quiet" onClick={() => step(o, next[0])}>{next[1]}</button>}</td>
              </tr>
            )
          })}</tbody>
        </table></div>
      )}
    </Panel>
  )
}

/** One line for the admin's Today page: how many pickups are waiting and when the next is due. */
export function PickupSummary() {
  const { data, reload } = useApi<Order[]>('/api/staff/takeaway')
  useLive(() => reload())
  if (!data) return null
  const waiting = data.filter(o => o.status !== 'served')
  const next = waiting.find(o => o.pickup_at)
  const unpaid = data.filter(o => !o.paid).length
  return (
    <p className="muted">
      {waiting.length
        ? <>Pickup orders: <b>{waiting.length} waiting</b>{next?.pickup_at ? `, the next to collect at ${fmtTime(next.pickup_at)}` : ''}{unpaid ? `, ${unpaid} to pay at the counter` : ''}. </>
        : 'No pickup orders waiting. '}
      <Link to="/admin/pickups">See pickup orders</Link>.
    </p>
  )
}
