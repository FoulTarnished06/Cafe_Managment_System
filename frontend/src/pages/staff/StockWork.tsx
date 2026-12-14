import { useState, type FormEvent } from 'react'
import { api, ApiError, money } from '../../api'
import { Notice, Panel } from '../../components/AppShell'
import { fmtDay, useApi } from '../../hooks'

interface Ing { id: number; name: string; unit: string; stock: number }
interface Waste { id: number; day: string; name: string; quantity: number; unit: string; cost: number; reason: string }
interface CountResult { lines: { name: string; unit: string; expected: number; counted: number; difference: number; value: number }[]; value: number }

const REASONS = ['expired', 'spoiled', 'dropped or spilt', 'made wrong', 'unsold bake', 'other']
const fmtQty = (n: number, unit: string) => `${unit === 'pcs' ? Math.round(n) : Math.round(n * 10) / 10} ${unit}`

/** For anyone on the team: write down what was thrown away, and count what's on the shelf. */
export function StockWork() {
  const ings = useApi<Ing[]>('/api/staff/ingredients')
  const waste = useApi<Waste[]>('/api/staff/waste')
  const [counts, setCounts] = useState<Record<number, string>>({})
  const [result, setResult] = useState<CountResult | null>(null)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const list = ings.data || []

  async function logWaste(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget  // the event lets go of the form once the request is awaited
    const f = new FormData(form)
    try {
      const r = await api<{ name: string; quantity: number; unit: string; cost: number }>('/api/staff/waste', { body: { ingredient_id: +(f.get('ing') || 0), quantity: +(f.get('qty') || 0), reason: f.get('reason') } })
      setMsg({ kind: 'ok', text: `Logged ${fmtQty(r.quantity, r.unit)} of ${r.name}, worth ${money(r.cost)}. It's off the stock list.` })
      form.reset(); waste.reload(); ings.reload()
    } catch (err) { setMsg({ kind: 'error', text: (err as ApiError).message }) }
  }

  async function saveCount() {
    const body = { counts: Object.entries(counts).filter(([, v]) => v !== '').map(([id, v]) => ({ ingredient_id: +id, counted: +v })) }
    if (!body.counts.length) { setMsg({ kind: 'error', text: 'Type at least one counted amount.' }); return }
    try { setResult(await api<CountResult>('/api/staff/stock-count', { body })); setCounts({}); ings.reload(); setMsg(null) }
    catch (err) { setMsg({ kind: 'error', text: (err as ApiError).message }) }
  }

  return (
    <>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="grid-2">
        <Panel title="Log waste">
          <form className="form-grid" onSubmit={logWaste}>
            <div className="field"><label htmlFor="w-ing">What</label><select id="w-ing" name="ing" required>{list.map(g => <option key={g.id} value={g.id}>{g.name} ({g.unit})</option>)}</select></div>
            <div className="field"><label htmlFor="w-qty">How much</label><input id="w-qty" name="qty" type="number" min={0} step="any" required /></div>
            <div className="field"><label htmlFor="w-why">Why</label><select id="w-why" name="reason">{REASONS.map(r => <option key={r} value={r}>{r[0].toUpperCase() + r.slice(1)}</option>)}</select></div>
            <div className="row" style={{ alignSelf: 'end' }}><button className="btn">Log it</button></div>
          </form>
        </Panel>
        <Panel title="Thrown away this week">
          {!waste.data?.length && <p className="empty">Nothing logged this week.</p>}
          <ul className="pairs">{(waste.data || []).slice(0, 10).map(w => (
            <li key={w.id} className="row" style={{ justifyContent: 'space-between' }}><span>{fmtDay(w.day)}: {fmtQty(w.quantity, w.unit)} {w.name}, {w.reason}</span><span>{money(w.cost)}</span></li>
          ))}</ul>
        </Panel>
      </div>
      <Panel title="Count stock">
        <p className="muted small">Count what's on the shelf and type it in. Leave a row empty to skip it. The count replaces the stock figure, and any difference is kept for your manager.</p>
        <div className="table-wrap"><table>
          <thead><tr><th>Ingredient</th><th className="num">Expected</th><th>Counted</th></tr></thead>
          <tbody>{list.map(g => (
            <tr key={g.id}><td>{g.name}</td><td className="num">{fmtQty(g.stock, g.unit)}</td>
              <td><label className="sr-only" htmlFor={`c${g.id}`}>Counted {g.name}</label>
                <input id={`c${g.id}`} className="btn" type="number" min={0} step="any" style={{ width: 120 }} placeholder={g.unit} value={counts[g.id] ?? ''} onChange={e => setCounts(c => ({ ...c, [g.id]: e.target.value }))} /></td></tr>
          ))}</tbody>
        </table></div>
        <div className="row"><button className="btn primary" onClick={saveCount}>Save the count</button></div>
        {result && (
          <Notice kind="ok">
            Count saved. {result.lines.filter(l => l.difference !== 0).map(l => `${l.name}: ${l.difference > 0 ? '+' : ''}${fmtQty(l.difference, l.unit)}`).join(', ') || 'Everything matched.'}{' '}
            {result.value !== 0 && `In money, ${result.value < 0 ? 'missing' : 'extra'} stock worth ${money(Math.abs(result.value))}.`}
          </Notice>
        )}
      </Panel>
    </>
  )
}
