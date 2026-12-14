import { Fragment, useState, type FormEvent } from 'react'
import { api, ApiError, getToken, money } from '../../api'
import { Notice, Panel } from '../../components/AppShell'
import { BarChart } from '../../components/Charts'
import { fmtDay, fmtTime, useApi } from '../../hooks'

interface Item { name: string; quantity: number; sales: number; cost: number; margin: number }
interface Report {
  start: string; end: string; orders: number; sales: number; tax: number; net_sales: number; average_bill: number; refunds: number
  profit: { ingredients: number; gross: number; wages: number; expenses: Record<string, number>; other: number; result: number }
  staff_hours: number; sales_per_staff_hour: number | null; items: Item[]
  hours: { hour: number; orders: number; sales: number }[]; days: { day: string; orders: number; sales: number }[]
}
interface Pay { id: number; at: string; amount: number; method: string; note: string; receipt: string; receipt_no: string; where: string
  lines: { id: number; name: string; quantity: number; options: string[]; amount: number; voided: boolean; paid: boolean }[] }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const ago = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d) }
const hourLabel = (h: number) => (h % 12 === 0 ? 12 : h % 12) + (h < 12 ? 'a' : 'p')

async function download(path: string, name: string) {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${getToken()}` } })
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  URL.revokeObjectURL(url)
}

/** Sales, best sellers, busiest hours, profit and loss, and CSV downloads for any period. */
export function ReportsPage() {
  const [range, setRange] = useState({ start: ago(29), end: ago(0) })
  const q = `start=${range.start}&end=${range.end}`
  const { data: r, error } = useApi<Report>(`/api/admin/report?${q}`, [q])
  const preset = (days: number) => setRange({ start: ago(days - 1), end: ago(0) })
  return (
    <>
      <Panel title="Period" actions={
        <div className="row">
          <button className="btn" onClick={() => download(`/api/admin/report.csv?${q}`, `sales-${range.start}-to-${range.end}.csv`)}>Daily sales as CSV</button>
          <button className="btn" onClick={() => download(`/api/admin/report.csv?kind=items&${q}`, `items-${range.start}-to-${range.end}.csv`)}>Items as CSV</button>
        </div>}>
        <div className="row">
          <button className="btn" onClick={() => preset(7)}>Last 7 days</button>
          <button className="btn" onClick={() => preset(30)}>Last 30 days</button>
          <button className="btn" onClick={() => preset(90)}>Last 90 days</button>
          <form className="row" onSubmit={(e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); setRange({ start: String(f.get('s')), end: String(f.get('e')) }) }}>
            <label className="sr-only" htmlFor="rp-s">From</label><input id="rp-s" name="s" type="date" className="btn" defaultValue={range.start} required />
            <label className="sr-only" htmlFor="rp-e">To</label><input id="rp-e" name="e" type="date" className="btn" defaultValue={range.end} required />
            <button className="btn">Show</button>
          </form>
        </div>
      </Panel>
      {error && <Notice kind="error">{error}</Notice>}
      {r && (
        <>
          <p className="summary">From {fmtDay(r.start)} to {fmtDay(r.end)}: <b>{r.orders.toLocaleString('en-IN')}</b> paid orders came to <b>{money(r.sales)}</b>, an average bill of {money(r.average_bill)}.
            {r.sales_per_staff_hour ? <> Each clocked staff hour brought in <b>{money(r.sales_per_staff_hour)}</b> of sales.</> : null}
            {' '}After every cost below, the cafe {r.profit.result >= 0 ? 'kept' : 'lost'} <b>{money(Math.abs(r.profit.result))}</b>.</p>
          <div className="grid-2">
            <Panel title="Profit and loss">
              <table className="pl"><tbody>
                <tr><td>Sales</td><td className="num">{money(r.sales)}</td></tr>
                <tr><td>GST collected</td><td className="num">−{money(r.tax)}</td></tr>
                <tr className="sub"><td>Sales without GST</td><td className="num">{money(r.net_sales)}</td></tr>
                <tr><td>Ingredients used</td><td className="num">−{money(r.profit.ingredients)}</td></tr>
                <tr className="sub"><td>Gross profit</td><td className="num">{money(r.profit.gross)}</td></tr>
                <tr><td>Staff pay (clocked hours)</td><td className="num">−{money(r.profit.wages)}</td></tr>
                {Object.entries(r.profit.expenses).map(([k, v]) => <tr key={k}><td>{k[0].toUpperCase() + k.slice(1)}</td><td className="num">−{money(v)}</td></tr>)}
                {r.refunds > 0 && <tr><td>Refunds</td><td className="num">−{money(r.refunds)}</td></tr>}
                <tr className="sub"><td><b>Profit</b></td><td className="num"><b>{money(r.profit.result)}</b></td></tr>
              </tbody></table>
              <p className="muted small">Add rent and other running costs under Expenses. Food thrown away is already inside ingredient cost through stock.</p>
            </Panel>
            <Panel title="Busiest hours">
              <BarChart values={r.hours.map(h => h.sales)} labels={r.hours.map(h => hourLabel(h.hour))} name="Sales" format={n => money(n)} />
              <p className="muted small">Sales by the hour the order was placed, over the whole period.</p>
            </Panel>
          </div>
          <Panel title="Best sellers">
            <div className="table-wrap"><table>
              <thead><tr><th>Item</th><th className="num">Sold</th><th className="num">Sales</th><th className="num">Ingredient cost</th><th className="num">Kept</th></tr></thead>
              <tbody>{r.items.map(it => (
                <tr key={it.name}><td>{it.name}</td><td className="num">{it.quantity.toLocaleString('en-IN')}</td><td className="num">{money(it.sales)}</td><td className="num">{money(it.cost)}</td><td className="num">{it.margin}%</td></tr>
              ))}</tbody>
            </table></div>
          </Panel>
        </>
      )}
      <PaymentsList />
    </>
  )
}

/** A day's payments and refunds. An item on a paid bill can be refunded here, with a reason. */
function PaymentsList() {
  const [day, setDay] = useState(ago(0))
  const { data, error, reload } = useApi<Pay[]>(`/api/admin/payments?day=${day}`, [day])
  const [open, setOpen] = useState<number | null>(null)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  async function refund(l: Pay['lines'][number], method: string) {
    const why = prompt(`Why refund ${l.quantity} × ${l.name}?`)
    if (!why) return
    try { const r = await api<{ refunded: number }>(`/api/staff/lines/${l.id}/void`, { body: { reason: why, method } }); setMsg({ kind: 'ok', text: `Refunded ${money(r.refunded)} by ${method.toUpperCase()}.` }); reload() }
    catch (e) { setMsg({ kind: 'error', text: (e as ApiError).message }) }
  }
  return (
    <Panel title="Payments and refunds" actions={<><label className="sr-only" htmlFor="pay-day">Day</label><input id="pay-day" className="btn" type="date" value={day} onChange={e => setDay(e.target.value)} /></>}>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      {data && !data.length && <p className="empty">No payments that day.</p>}
      {!!data?.length && <div className="table-wrap"><table>
        <thead><tr><th>Time</th><th>Receipt</th><th>Where</th><th>Method</th><th className="num">Amount</th><th /></tr></thead>
        <tbody>{data.slice(0, 80).map(p => (
          <Fragment key={p.id}>
            <tr><td>{fmtTime(p.at)}</td><td><a href={`/receipt/${p.receipt}`} target="_blank" rel="noreferrer">{p.receipt_no}</a></td><td>{p.where}{p.amount < 0 && <span className="muted small">, {p.note}</span>}</td>
              <td>{p.method.toUpperCase()}</td><td className="num">{p.amount < 0 ? <span className="tag warn">{money(p.amount)}</span> : money(p.amount)}</td>
              <td>{p.lines.length > 0 && <button className="btn quiet" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? 'Close' : 'Refund an item'}</button>}</td></tr>
            {open === p.id && <tr><td colSpan={6}><ul className="bill-lines">{p.lines.map(l => (
              <li key={l.id} className={l.voided ? 'void' : ''}><span>{l.quantity} × {l.name}{l.options.length ? ` (${l.options.join(', ')})` : ''}</span><span>{money(l.amount)}</span>
                {!l.voided && l.paid && <button className="btn quiet" onClick={() => refund(l, p.method)}>Refund by {p.method.toUpperCase()}</button>}</li>
            ))}</ul></td></tr>}
          </Fragment>
        ))}</tbody>
      </table></div>}
    </Panel>
  )
}

interface Expense { id: number; day: string; category: string; amount: number; note: string }
interface Close { day: string; expected: Record<string, number>; counted_cash: number; difference: number; note: string; by: string }
const CATS = ['rent', 'utilities', 'repairs', 'marketing', 'equipment', 'supplies', 'other']

/** Running costs that aren't stock, and the record of each day's close. */
export function ExpensesPage() {
  const ex = useApi<Expense[]>(`/api/admin/expenses?start=${ago(90)}`)
  const closes = useApi<Close[]>('/api/admin/close-outs')
  const [error, setError] = useState('')
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget  // the event lets go of the form once the request is awaited
    const f = new FormData(form)
    try { await api('/api/admin/expenses', { body: { day: f.get('day'), category: f.get('cat'), amount: +(f.get('amount') || 0), note: f.get('note') } }); form.reset(); setError(''); ex.reload() }
    catch (err) { setError((err as ApiError).message) }
  }
  return (
    <>
      <Panel title="Add an expense">
        <form className="form-grid" onSubmit={add}>
          <div className="field"><label htmlFor="ex-day">Day</label><input id="ex-day" name="day" type="date" defaultValue={ago(0)} required /></div>
          <div className="field"><label htmlFor="ex-cat">What for</label><select id="ex-cat" name="cat">{CATS.map(c => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</select></div>
          <div className="field"><label htmlFor="ex-amt">Amount</label><input id="ex-amt" name="amount" type="number" min={1} step="any" required /></div>
          <div className="field"><label htmlFor="ex-note">Note</label><input id="ex-note" name="note" maxLength={240} /></div>
          <div className="row" style={{ alignSelf: 'end' }}><button className="btn primary">Add expense</button></div>
        </form>
        {error && <Notice kind="error">{error}</Notice>}
      </Panel>
      <div className="grid-2">
        <Panel title="Last 90 days">
          {!ex.data?.length && <p className="empty">No expenses yet.</p>}
          <ul className="pairs">{(ex.data || []).map(x => (
            <li key={x.id} className="row" style={{ justifyContent: 'space-between' }}><span>{fmtDay(x.day)}: {x.category}{x.note && <span className="muted">, {x.note}</span>}</span>
              <span className="row">{money(x.amount)}<button className="btn quiet" onClick={async () => { await api(`/api/admin/expenses/${x.id}`, { method: 'DELETE' }); ex.reload() }}>Remove</button></span></li>
          ))}</ul>
        </Panel>
        <Panel title="Days closed">
          {!closes.data?.length && <p className="empty">No days closed yet. Staff close the day from their screen.</p>}
          {!!closes.data?.length && <table><thead><tr><th>Day</th><th className="num">Cash expected</th><th className="num">Counted</th><th className="num">Difference</th><th>By</th></tr></thead>
            <tbody>{closes.data.map(c => <tr key={c.day}><td>{fmtDay(c.day)}</td><td className="num">{money(c.expected.cash || 0)}</td><td className="num">{money(c.counted_cash)}</td>
              <td className="num">{c.difference === 0 ? 'None' : c.difference < 0 ? <span className="tag warn">{money(c.difference)}</span> : `+${money(c.difference)}`}</td><td>{c.by}</td></tr>)}</tbody></table>}
        </Panel>
      </div>
    </>
  )
}
