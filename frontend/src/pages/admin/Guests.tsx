import { Panel } from '../../components/AppShell'
import { fmtDay, useApi } from '../../hooks'

interface FB { days: number; count: number; average: number | null; counts: Record<string, number>; items: { id: number; at: string; rating: number; comment: string; table: number | null }[] }
interface Loyalty { cards: number; rewards_used: number; top: { phone: string; stamps: number; rewards_ready: number }[] }

/** What guests said after paying, only for the admin, and how the loyalty card is used. */
export function GuestsPage() {
  const fb = useApi<FB>('/api/admin/feedback?days=30')
  const ly = useApi<Loyalty>('/api/admin/loyalty')
  const f = fb.data
  return (
    <>
      <Panel title="Feedback, last 30 days">
        {f && !f.count && <p className="empty">No feedback yet. Guests are asked after they pay.</p>}
        {f && f.count > 0 && (
          <>
            <p className="summary">{f.count} {f.count === 1 ? 'guest' : 'guests'} rated their visit <b>{f.average} out of 5</b> on average. Only you see this; it isn't shown on your page.</p>
            <div className="chart-legend">{[5, 4, 3, 2, 1].map(n => <span key={n}>{n} stars: <b>{f.counts[n] || 0}</b></span>)}</div>
            <ul className="pairs">{f.items.filter(x => x.comment).map(x => (
              <li key={x.id}><b>{x.rating} of 5</b>, {fmtDay(x.at)}{x.table ? `, table ${x.table}` : ''}: {x.comment}</li>
            ))}</ul>
          </>
        )}
      </Panel>
      <Panel title="Loyalty card">
        {ly.data && !ly.data.cards && <p className="empty">No stamps collected yet. Turn the card on under Your cafe page, then guests collect a stamp after paying.</p>}
        {ly.data && ly.data.cards > 0 && (
          <>
            <p className="summary">{ly.data.cards} guests have a card, and {ly.data.rewards_used} rewards have been given out.</p>
            <table><thead><tr><th>Guest</th><th className="num">Stamps</th><th className="num">Rewards ready</th></tr></thead>
              <tbody>{ly.data.top.map(c => <tr key={c.phone}><td>{c.phone}</td><td className="num">{c.stamps}</td><td className="num">{c.rewards_ready}</td></tr>)}</tbody></table>
          </>
        )}
      </Panel>
    </>
  )
}
