import { useState, type FormEvent } from 'react'
import { api, ApiError, money } from '../../api'
import { Notice, Panel } from '../../components/AppShell'
import { fmtTime, useApi } from '../../hooks'

interface Day {
  day: string; expected: { cash: number; upi: number; card: number; refunds: number }; total: number; payments: number
  open_bills: number; open_total: number; closed: { counted_cash: number; difference: number; note: string; by: string; at: string } | null
}

/** The end of the day: what came in by each method, then count the cash in the till. */
export function CloseDay() {
  const { data: d, setData, error } = useApi<Day>('/api/staff/close-out')
  const [fail, setFail] = useState('')
  if (error) return <Notice kind="error">{error}</Notice>
  if (!d) return <p className="muted">Loading…</p>
  async function close(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    try { setData(await api<Day>('/api/staff/close-out', { body: { counted_cash: +(f.get('cash') || 0), note: f.get('note') } })); setFail('') }
    catch (err) { setFail((err as ApiError).message) }
  }
  return (
    <>
      <Panel title="Today's takings">
        <p className="summary">{d.payments} payments came to <b>{money(d.total)}</b>: {money(d.expected.cash)} in cash, {money(d.expected.upi)} by UPI and {money(d.expected.card)} by card{d.expected.refunds ? `, after ${money(d.expected.refunds)} of refunds` : ''}.</p>
        {d.open_bills > 0 && <Notice kind="error">{d.open_bills} {d.open_bills === 1 ? 'bill is' : 'bills are'} still open, {money(d.open_total)} in all. Take payment on Tables and bills before closing.</Notice>}
      </Panel>
      {d.closed ? (
        <Panel title="Day closed">
          <p className="summary">{d.closed.by} closed the day at {fmtTime(d.closed.at)} and counted <b>{money(d.closed.counted_cash)}</b> in cash: {d.closed.difference === 0 ? 'exactly right' : d.closed.difference < 0 ? <><b>{money(-d.closed.difference)} short</b></> : <><b>{money(d.closed.difference)} over</b></>}.{d.closed.note && ` Note: ${d.closed.note}`}</p>
        </Panel>
      ) : (
        <Panel title="Count the cash">
          <form className="form-grid" onSubmit={close}>
            <div className="field"><label htmlFor="cd-cash">Cash in the till</label><input id="cd-cash" name="cash" type="number" min={0} step="any" required /><span className="hint">Expected: {money(d.expected.cash)}. Leave out the float you start the day with.</span></div>
            <div className="field"><label htmlFor="cd-note">Note (optional)</label><input id="cd-note" name="note" maxLength={240} /></div>
            <div className="row" style={{ alignSelf: 'end' }}><button className="btn primary">Close the day</button></div>
          </form>
          {fail && <Notice kind="error">{fail}</Notice>}
        </Panel>
      )}
    </>
  )
}
