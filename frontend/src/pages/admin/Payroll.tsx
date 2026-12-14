import { useState } from 'react'
import { api, ApiError, getToken, money } from '../../api'
import { Notice, Panel } from '../../components/AppShell'
import { fmtDay, fmtTime, useApi } from '../../hooks'

interface Entry { id: number; name: string; clock_in: string; clock_out: string; hours: number; pay: number }
interface Leave { id: number; name: string; start: string; end: string; days: number; reason: string }
interface Swap { id: number; from_name: string; taken_by: string; starts_at: string; ends_at: string }
interface Row { user_id: number; name: string; job_title: string; hourly_wage: number; approved_hours: number; waiting_hours: number; pay: number; waiting_pay: number }

/** Everything waiting for the admin: clocked hours, time off and shift swaps. */
export function ApprovalsPage() {
  const { data, error, reload } = useApi<{ time: Entry[]; leave: Leave[]; swaps: Swap[] }>('/api/admin/approvals')
  const [fail, setFail] = useState('')
  const run = async (path: string, body: unknown) => { try { await api(path, { body }); setFail(''); reload() } catch (e) { setFail((e as ApiError).message) } }
  if (!data) return error ? <Notice kind="error">{error}</Notice> : <p className="muted">Loading…</p>
  const total = data.time.length + data.leave.length + data.swaps.length
  return (
    <>
      {fail && <Notice kind="error">{fail}</Notice>}
      <p className="summary">{total ? <>Waiting for you: <b>{data.time.length}</b> clocked {data.time.length === 1 ? 'shift' : 'shifts'}, <b>{data.leave.length}</b> time-off {data.leave.length === 1 ? 'request' : 'requests'} and <b>{data.swaps.length}</b> shift {data.swaps.length === 1 ? 'swap' : 'swaps'}.</> : 'Nothing is waiting for you.'}</p>
      <Panel title="Time off" >
        {!data.leave.length && <p className="empty">No requests.</p>}
        <ul className="pairs">{data.leave.map(r => (
          <li key={r.id} className="row" style={{ justifyContent: 'space-between' }}>
            <span><b>{r.name}</b>: {fmtDay(r.start)} to {fmtDay(r.end)} ({r.days} {r.days === 1 ? 'day' : 'days'}){r.reason && <span className="muted">, {r.reason}</span>}</span>
            <span className="row"><button className="btn" onClick={() => run(`/api/admin/leave/${r.id}`, { approve: true })}>Approve</button>
              <button className="btn quiet" onClick={() => run(`/api/admin/leave/${r.id}`, { approve: false })}>Decline</button></span>
          </li>))}</ul>
        {!!data.leave.length && <p className="muted small">Approving takes that person's shifts in those days off the rota.</p>}
      </Panel>
      <Panel title="Shift swaps">
        {!data.swaps.length && <p className="empty">No swaps waiting.</p>}
        <ul className="pairs">{data.swaps.map(s => (
          <li key={s.id} className="row" style={{ justifyContent: 'space-between' }}>
            <span><b>{s.taken_by}</b> takes {s.from_name}'s shift on {fmtDay(s.starts_at)}, {fmtTime(s.starts_at)} to {fmtTime(s.ends_at)}</span>
            <span className="row"><button className="btn" onClick={() => run(`/api/admin/swaps/${s.id}`, { approve: true })}>Approve</button>
              <button className="btn quiet" onClick={() => run(`/api/admin/swaps/${s.id}`, { approve: false })}>Decline</button></span>
          </li>))}</ul>
      </Panel>
      <Panel title="Clocked hours" actions={data.time.length ? <button className="btn primary" onClick={() => run('/api/admin/time/approve-all', {})}>Approve all {data.time.length}</button> : undefined}>
        {!data.time.length && <p className="empty">Every clocked shift is approved.</p>}
        {!!data.time.length && <div className="table-wrap"><table>
          <thead><tr><th>Who</th><th>Day</th><th>In</th><th>Out</th><th className="num">Hours</th><th className="num">Pay</th><th /></tr></thead>
          <tbody>{data.time.map(e => (
            <tr key={e.id}><td>{e.name}</td><td>{fmtDay(e.clock_in)}</td><td>{fmtTime(e.clock_in)}</td><td>{fmtTime(e.clock_out)}</td>
              <td className="num">{e.hours.toFixed(2)}</td><td className="num">{money(e.pay)}</td>
              <td><button className="btn quiet" onClick={() => run(`/api/admin/time/${e.id}`, { approved: true })}>Approve</button></td></tr>
          ))}</tbody>
        </table></div>}
      </Panel>
    </>
  )
}

/** Hours and pay per person for a week, a month or any dates, with a CSV download. */
export function PayrollPage() {
  const [range, setRange] = useState<{ kind: string; start?: string; end?: string }>({ kind: 'week' })
  const q = range.start && range.end ? `start=${range.start}&end=${range.end}` : `kind=${range.kind}`
  const { data, error } = useApi<{ start: string; end: string; people: Row[]; total_pay: number; total_waiting: number }>(`/api/admin/payroll?${q}`, [q])
  async function download() {
    const res = await fetch(`/api/admin/payroll.csv?${q}`, { headers: { Authorization: `Bearer ${getToken()}` } })
    const url = URL.createObjectURL(await res.blob())
    const a = document.createElement('a')
    a.href = url; a.download = `payroll-${data?.start}-to-${data?.end}.csv`; a.click()
    URL.revokeObjectURL(url)
  }
  return (
    <>
      <Panel title="Period" actions={<button className="btn" onClick={download} disabled={!data}>Download as CSV</button>}>
        <div className="row">
          <button className="btn" aria-pressed={range.kind === 'week' && !range.start} onClick={() => setRange({ kind: 'week' })}>This week</button>
          <button className="btn" aria-pressed={range.kind === 'month' && !range.start} onClick={() => setRange({ kind: 'month' })}>This month</button>
          <form className="row" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); setRange({ kind: 'custom', start: String(f.get('start')), end: String(f.get('end')) }) }}>
            <label className="sr-only" htmlFor="pr-start">From</label><input id="pr-start" name="start" type="date" className="btn" required />
            <label className="sr-only" htmlFor="pr-end">To</label><input id="pr-end" name="end" type="date" className="btn" required />
            <button className="btn">Show these dates</button>
          </form>
        </div>
      </Panel>
      {error && <Notice kind="error">{error}</Notice>}
      {data && (
        <Panel title={`${fmtDay(data.start)} to ${fmtDay(data.end)}`}>
          <p className="summary">Approved pay for this period comes to <b>{money(data.total_pay)}</b>. Another <b>{money(data.total_waiting)}</b> is in clocked hours you haven't approved yet.</p>
          <div className="table-wrap"><table>
            <thead><tr><th>Name</th><th>Job</th><th className="num">Per hour</th><th className="num">Approved hours</th><th className="num">Pay</th><th className="num">Waiting hours</th></tr></thead>
            <tbody>{data.people.map(r => (
              <tr key={r.user_id}><td>{r.name}</td><td>{r.job_title}</td><td className="num">{money(r.hourly_wage)}</td>
                <td className="num">{r.approved_hours.toFixed(2)}</td><td className="num"><b>{money(r.pay)}</b></td>
                <td className="num">{r.waiting_hours ? r.waiting_hours.toFixed(2) : ''}</td></tr>
            ))}</tbody>
          </table></div>
          <p className="muted small">Pay is clocked hours times each person's hourly rate, before deductions. Approve hours under Approvals.</p>
        </Panel>
      )}
    </>
  )
}
