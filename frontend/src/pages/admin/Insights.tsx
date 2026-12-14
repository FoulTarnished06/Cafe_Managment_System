import { useEffect, useState } from 'react'
import { api, ApiError, money } from '../../api'
import { Notice, Panel } from '../../components/AppShell'
import { BarChart, Heatmap } from '../../components/Charts'
import { fmtDay, useApi } from '../../hooks'

interface Forecast {
  ready: boolean; reason?: string
  days: { date: string; hours: number[]; orders_by_hour: number[]; items: Record<string, number> }[]
  accuracy: { model_error: number; naive_error: number; days_checked: number; trained_on_days: number }
}

const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`

export function ForecastPage() {
  const { data, error, reload } = useApi<Forecast>('/api/admin/forecast')
  const [busy, setBusy] = useState(false)
  if (error) return <Notice kind="error">{error}</Notice>
  if (!data) return <p className="muted">Training the forecast on your sales…</p>
  if (!data.ready) return <Panel title="Forecast"><p>{data.reason}</p></Panel>
  const hours = [...new Set(data.days.flatMap(d => d.hours))].sort((a, b) => a - b)
  const items = Object.keys(data.days.find(d => Object.keys(d.items).length)?.items || {})
  const a = data.accuracy
  const better = a.model_error < a.naive_error
  return (
    <>
      <Panel title="How busy the next seven days will be" actions={
        <button className="btn" disabled={busy} onClick={async () => { setBusy(true); await api('/api/admin/forecast/refresh', { method: 'POST' }); await reload(); setBusy(false) }}>
          {busy ? 'Retraining…' : 'Retrain on the latest sales'}</button>}>
        <p className="muted">Items sold per hour, predicted from {a.trained_on_days} days of your sales. Darker means busier. Hover a square for the number.</p>
        <Heatmap columns={hours.map(hourLabel)} format={n => `about ${Math.round(n)} items`}
          rows={data.days.map(d => ({ label: fmtDay(d.date), values: hours.map(h => { const i = d.hours.indexOf(h); return i < 0 ? null : d.orders_by_hour[i] }) }))} />
      </Panel>
      <div className="grid-2">
        <Panel title="How accurate it is">
          <p className="summary">Over the last {a.days_checked} days, kept back from training, the forecast was off by <b>{a.model_error}%</b> of items sold per day.
            Guessing "the same as that weekday last week" was off by <b>{a.naive_error}%</b>.</p>
          <p className="muted">{better ? 'So the model is the better guide for planning.' : 'Right now last week is as good a guide; the model improves as more sales come in.'}</p>
        </Panel>
        <Panel title="Tomorrow by hour">
          <BarChart values={data.days[0].orders_by_hour} labels={data.days[0].hours.map(hourLabel)} name="Items expected" format={n => String(Math.round(n))} height={180} />
        </Panel>
      </div>
      <Panel title="Each item, day by day">
        <div className="table-wrap"><table>
          <thead><tr><th>Item</th>{data.days.map(d => <th className="num" key={d.date}>{fmtDay(d.date)}</th>)}<th className="num">Week</th></tr></thead>
          <tbody>{items.map(name => (
            <tr key={name}><td>{name}</td>{data.days.map(d => <td className="num" key={d.date}>{d.items[name] ?? '–'}</td>)}
              <td className="num"><b>{data.days.reduce((s, d) => s + (d.items[name] || 0), 0)}</b></td></tr>
          ))}</tbody>
        </table></div>
      </Panel>
    </>
  )
}

interface Waste {
  ready: boolean; reason?: string
  history: { date: string; cost: number }[]
  by_ingredient: { name: string; cost: number }[]
  at_risk: { name: string; unit: string; quantity: number; value: number; expires: string; days_left: number; advice: string }[]
  reorder: { name: string; unit: string; stock: number; need_3_days: number; order: number; cost: number }[]
  bakes: { name: string; morning: number; afternoon: number; total: number }[]
}

export function WastePage() {
  const { data, error } = useApi<Waste>('/api/admin/waste')
  const m = (n: number) => money(n)
  if (error) return <Notice kind="error">{error}</Notice>
  if (!data) return <p className="muted">Checking stock against the forecast…</p>
  const month = data.history.reduce((s, d) => s + d.cost, 0)
  return (
    <>
      {!data.ready && <Notice>{data.reason}</Notice>}
      <div className="grid-2">
        <Panel title="Use these first">
          <p className="muted small">Stock that will pass its date before the forecast says you'll use it.</p>
          {!data.at_risk.length && <p className="empty">Nothing is at risk of spoiling.</p>}
          {!!data.at_risk.length && <div className="table-wrap"><table>
            <thead><tr><th>Ingredient</th><th className="num">Spare</th><th className="num">Worth</th><th>Use by</th><th /></tr></thead>
            <tbody>{data.at_risk.map(r => <tr key={r.name}><td>{r.name}</td><td className="num">{r.quantity} {r.unit}</td><td className="num">{m(r.value)}</td>
              <td>{fmtDay(r.expires)}</td><td><span className="tag warn">{r.advice}</span></td></tr>)}</tbody>
          </table></div>}
        </Panel>
        <Panel title="Bake tomorrow">
          <p className="muted small">From the forecast, split into the morning and afternoon batches.</p>
          {!data.bakes.length && <p className="empty">Mark menu items as baked in batches to plan them here.</p>}
          {!!data.bakes.length && <table>
            <thead><tr><th>Item</th><th className="num">Morning</th><th className="num">Afternoon</th><th className="num">Total</th></tr></thead>
            <tbody>{data.bakes.map(b => <tr key={b.name}><td>{b.name}</td><td className="num">{b.morning}</td><td className="num">{b.afternoon}</td><td className="num"><b>{b.total}</b></td></tr>)}</tbody>
          </table>}
        </Panel>
      </div>
      <Panel title="Reorder">
        <p className="muted small">Stock that won't last three days at the forecast rate. The order covers four days.</p>
        {!data.reorder.length && <p className="empty">Everything lasts at least three days.</p>}
        {!!data.reorder.length && <div className="table-wrap"><table>
          <thead><tr><th>Ingredient</th><th className="num">In stock</th><th className="num">Needed, 3 days</th><th className="num">Order</th><th className="num">Cost</th></tr></thead>
          <tbody>{data.reorder.map(r => <tr key={r.name}><td>{r.name}</td><td className="num">{r.stock} {r.unit}</td><td className="num">{r.need_3_days} {r.unit}</td>
            <td className="num"><b>{r.order} {r.unit}</b></td><td className="num">{m(r.cost)}</td></tr>)}</tbody>
        </table></div>}
      </Panel>
      <div className="grid-2">
        <Panel title="Waste, last 30 days">
          <p className="muted small">{m(month)} thrown away in total.</p>
          <BarChart values={data.history.map(d => d.cost)} labels={data.history.map(d => new Date(d.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }))} name="Waste per day" format={m} height={180} />
        </Panel>
        <Panel title="What gets thrown away">
          <table><tbody>{data.by_ingredient.map(r => <tr key={r.name}><td>{r.name}</td><td className="num">{m(r.cost)}</td></tr>)}</tbody></table>
        </Panel>
      </div>
    </>
  )
}

interface SimResult { orders: number; lost_orders: number; revenue: number; food_cost: number; wages: number; waste: number; profit: number }
interface Sim { ready: boolean; reason?: string; elasticity: { value: number; estimated: boolean; items?: number }; orders_per_staff_hour: number; current_staff: number; current: SimResult; scenario: SimResult }

export function WhatIfPage() {
  const [price, setPrice] = useState(0)
  const [staff, setStaff] = useState<number | null>(null)
  const [buffer, setBuffer] = useState(0)
  const [sim, setSim] = useState<Sim | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const t = setTimeout(() => {
      api<Sim>('/api/admin/simulate', { body: { price_change: price, staff_per_shift: staff ?? 3, stock_buffer: buffer } })
        .then(s => { setSim(s); if (staff === null && s.ready) setStaff(s.current_staff) })
        .catch(e => setError((e as ApiError).message))
    }, 200)
    return () => clearTimeout(t)
  }, [price, staff, buffer])

  if (error) return <Notice kind="error">{error}</Notice>
  if (!sim) return <p className="muted">Running the numbers…</p>
  if (!sim.ready) return <Panel title="Profit what-if"><p>{sim.reason}</p></Panel>
  const rows: [keyof SimResult, string][] = [['revenue', 'Sales'], ['food_cost', 'Ingredients'], ['wages', 'Wages'], ['waste', 'Waste'], ['profit', 'Left after these costs'], ['orders', 'Orders served'], ['lost_orders', 'Orders missed']]
  const money_rows = new Set(['revenue', 'food_cost', 'wages', 'waste', 'profit'])
  const diff = sim.scenario.profit - sim.current.profit
  return (
    <div className="grid-2">
      <Panel title="Change something">
        <div className="slider">
          <label htmlFor="price">Menu prices <span className="val">{price > 0 ? '+' : ''}{price}%</span></label>
          <input id="price" type="range" min={-20} max={30} step={1} value={price} onChange={e => setPrice(+e.target.value)} />
        </div>
        <div className="slider">
          <label htmlFor="staff">People on each shift <span className="val">{staff ?? sim.current_staff}</span></label>
          <input id="staff" type="range" min={1} max={10} value={staff ?? sim.current_staff} onChange={e => setStaff(+e.target.value)} />
        </div>
        <div className="slider">
          <label htmlFor="buffer">Stock ordered, compared with now <span className="val">{buffer > 0 ? '+' : ''}{buffer}%</span></label>
          <input id="buffer" type="range" min={-30} max={50} step={5} value={buffer} onChange={e => setBuffer(+e.target.value)} />
        </div>
        <button className="btn quiet" onClick={() => { setPrice(0); setStaff(sim.current_staff); setBuffer(0) }}>Back to how things are</button>
        <div className="muted small">
          <p>How this works:</p>
          <ul>
            <li>Demand is next week's forecast.</li>
            <li>{sim.elasticity.estimated
              ? `From your own price changes on ${sim.elasticity.items} items, a 1% price rise loses about ${Math.abs(sim.elasticity.value)}% of those sales.`
              : `With no price changes in your history yet, it assumes a 1% rise loses 1% of sales.`}</li>
            <li>Each person on shift serves up to {sim.orders_per_staff_hour} orders an hour.</li>
            <li>Ordering less stock than now risks running out; more adds waste.</li>
            <li>Rent, power and other fixed costs aren't included.</li>
          </ul>
        </div>
      </Panel>
      <Panel title="Next week">
        <p className="summary">{diff === 0 ? 'No change from how things are now.' : <>That would leave <b>{money(Math.abs(diff))} {diff > 0 ? 'more' : 'less'}</b> next week than now.</>}</p>
        <div className="table-wrap"><table className="sim-out">
          <thead><tr><th /><th className="num">Now</th><th className="num">With your change</th></tr></thead>
          <tbody>{rows.map(([k, label]) => (
            <tr key={k}><td>{label}</td>
              <td className="num">{money_rows.has(k) ? money(sim.current[k]) : sim.current[k]}</td>
              <td className="num">{k === 'profit' ? <b>{money(sim.scenario[k])}</b> : money_rows.has(k) ? money(sim.scenario[k]) : sim.scenario[k]}</td></tr>
          ))}</tbody>
        </table></div>
      </Panel>
    </div>
  )
}
