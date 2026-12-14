import { Link } from 'react-router-dom'
import { money } from '../../api'
import { Notice, Panel } from '../../components/AppShell'
import { BarChart } from '../../components/Charts'
import { useApi } from '../../hooks'
import type { Cafe } from '../../types'
import { PickupSummary } from '../staff/Pickups'

interface Totals { revenue: number; orders: number; avg_bill: number; margin: number }
interface Overview {
  today: Totals; same_time_last_week: Totals
  waste: { yesterday: number; week_before: number }
  hourly: { today: number[]; last_week: number[] }
  revenue_30: { date: string; revenue: number }[]
  items: { name: string; sold: number; revenue: number; margin: number }[]
  pairs: { item: string; with: string; share: number; lift: number }[]
}

function Setup() {
  const cafe = useApi<Cafe>('/api/admin/cafe')
  const menu = useApi<unknown[]>('/api/admin/menu')
  const tables = useApi<unknown[]>('/api/admin/tables')
  if (!cafe.data || !menu.data || !tables.data) return null
  const steps = [
    { done: cafe.data.hours.some(d => !d.closed && d.open), text: 'Add your address and opening hours', to: '/admin/cafe' },
    { done: menu.data.length > 0, text: 'Add your menu and prices', to: '/admin/menu' },
    { done: tables.data.length > 0, text: 'Add your tables and print their codes', to: '/admin/tables' },
    { done: cafe.data.theme !== 'editorial-motion' || cafe.data.hero_photos.length > 0, text: 'Pick a style and add photos', to: '/admin/style' },
  ]
  if (steps.every(s => s.done)) return null
  return (
    <Panel title="Set up your cafe">
      <p className="muted">Your page is at <a href={`/c/${cafe.data.slug}`}>/c/{cafe.data.slug}</a>. Finish these four steps and it's ready for customers.</p>
      <ol className="setup">
        {steps.map((s, i) => (
          <li key={i} className="row"><span className={`tag ${s.done ? '' : 'warn'}`}>{s.done ? 'Done' : `Step ${i + 1}`}</span><Link to={s.to}>{s.text}</Link></li>
        ))}
      </ol>
    </Panel>
  )
}

const pct = (a: number, b: number) => (b ? Math.round(((a - b) / b) * 100) : 0)

export default function Dashboard() {
  const { data, error } = useApi<Overview>('/api/admin/overview')
  const cafe = useApi<Cafe>('/api/admin/cafe')
  const c = cafe.data?.currency || '₹'
  const m = (n: number) => money(n, c)
  const weekday = new Date(Date.now() - 7 * 864e5).toLocaleDateString('en-IN', { weekday: 'long' })
  return (
    <>
      <Setup />
      {error && <Notice kind="error">{error}</Notice>}
      {data && (
        <>
          <Panel>
            <p className="summary">
              Today so far: <b>{m(data.today.revenue)}</b> from <b>{data.today.orders}</b> orders, an average bill of <b>{m(data.today.avg_bill)}</b>,
              keeping <b>{data.today.margin}%</b> after ingredients.{' '}
              {data.same_time_last_week.revenue > 0 && <>By this time last {weekday} it was {m(data.same_time_last_week.revenue)}, so you're <b>{Math.abs(pct(data.today.revenue, data.same_time_last_week.revenue))}% {data.today.revenue >= data.same_time_last_week.revenue ? 'up' : 'down'}</b>.</>}
            </p>
            <PickupSummary />
            <p className="muted">Food thrown away yesterday cost {m(data.waste.yesterday)}{data.waste.week_before ? `, against ${m(data.waste.week_before)} the same day the week before` : ''}. <Link to="/admin/waste">See what to use first</Link>.</p>
          </Panel>
          <div className="grid-2">
            <Panel title="Sales by hour">
              <BarChart values={data.hourly.today.slice(7)} compare={data.hourly.last_week.slice(7)} labels={Array.from({ length: 17 }, (_, i) => `${(i + 7) % 12 || 12}${i + 7 < 12 ? 'a' : 'p'}`)}
                name="Today" compareName={`Last ${weekday}`} format={m} />
            </Panel>
            <Panel title="Sales, last 30 days">
              <BarChart values={data.revenue_30.map(d => d.revenue)} labels={data.revenue_30.map(d => new Date(d.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }))}
                name="Sales per day" format={m} />
            </Panel>
          </div>
          <div className="grid-2">
            <Panel title="What sells, last 30 days">
              <div className="table-wrap"><table>
                <thead><tr><th>Item</th><th className="num">Sold</th><th className="num">Sales</th><th className="num">Kept after ingredients</th></tr></thead>
                <tbody>{data.items.map(i => <tr key={i.name}><td>{i.name}</td><td className="num">{i.sold}</td><td className="num">{m(i.revenue)}</td><td className="num">{i.margin}%</td></tr>)}</tbody>
              </table></div>
            </Panel>
            <Panel title="Ordered together">
              <p className="muted small">These pairs drive the add-on suggestions customers see when they order.</p>
              {!data.pairs.length && <p className="empty">Not enough orders yet to see patterns.</p>}
              <ul className="pairs">
                {data.pairs.map(p => <li key={p.item + p.with}><b>{p.item}</b> with <b>{p.with}</b><span className="muted"> · {p.share}% of the time, {p.lift}× more than chance</span></li>)}
              </ul>
            </Panel>
          </div>
        </>
      )}
    </>
  )
}
