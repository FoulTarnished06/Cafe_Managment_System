import { useState, type FormEvent } from 'react'
import { api, ApiError, money } from '../../api'
import { Notice, Panel } from '../../components/AppShell'
import { fmtDay, fmtTime, useApi, useTick } from '../../hooks'

interface Me {
  id: number; name: string; email: string; phone: string; role: string; job_title: string; hourly_wage: number
  availability: { off: boolean; from: string; to: string }[] | null; clocked_in_at: string | null
}
interface Entry { id: number; clock_in: string; clock_out: string | null; hours: number; pay: number; approved: boolean }
interface Pay {
  start: string; end: string; hourly_wage: number; approved_hours: number; waiting_hours: number; planned_hours: number
  approved_pay: number; waiting_pay: number; expected_pay: number; entries: Entry[]
}
interface Swap { id: number; shift_id: number; status: string; from_name: string; taken_by: string | null; starts_at: string; ends_at: string; from_user_id: number }
interface Leave { id: number; start: string; end: string; days: number; reason: string; status: string }

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const hrs = (h: number) => `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')} min`
const span = (a: string, b: string) => `${fmtDay(a)}, ${fmtTime(a)} to ${fmtTime(b)}`

/** Clock in and out. Shows how long the current stretch has run. */
export function ClockBar() {
  const { data: me, setData, error } = useApi<Me>('/api/staff/me')
  const [msg, setMsg] = useState('')
  useTick(30000)
  if (error) return <Notice kind="error">{error}</Notice>
  if (!me) return null
  async function clock(action: 'in' | 'out') {
    try { setData(await api<Me>('/api/staff/clock', { body: { action } })); setMsg(action === 'in' ? 'Clocked in.' : 'Clocked out. Your hours are with your manager to approve.') }
    catch (e) { setMsg((e as ApiError).message) }
  }
  const since = me.clocked_in_at ? (Date.now() - new Date(me.clocked_in_at).getTime()) / 3600000 : 0
  return (
    <div className="clock-bar">
      {me.clocked_in_at
        ? <p><b>Clocked in since {fmtTime(me.clocked_in_at)}</b>, {hrs(since)} so far.</p>
        : <p>You're not clocked in. Clock in when your shift starts, so your hours and pay are right.</p>}
      <button className="btn primary" onClick={() => clock(me.clocked_in_at ? 'out' : 'in')}>{me.clocked_in_at ? 'Clock out' : 'Clock in'}</button>
      {msg && <span className="muted small" role="status">{msg}</span>}
    </div>
  )
}

export function MyPay() {
  const [kind, setKind] = useState<'week' | 'month'>('week')
  const { data, error } = useApi<Pay>(`/api/staff/pay?kind=${kind}`, [kind])
  return (
    <>
      <ClockBar />
      <Panel title={kind === 'week' ? 'This week' : 'This month'} actions={
        <div className="row" role="group" aria-label="Period">
          <button className="btn" aria-pressed={kind === 'week'} onClick={() => setKind('week')}>This week</button>
          <button className="btn" aria-pressed={kind === 'month'} onClick={() => setKind('month')}>This month</button>
        </div>}>
        {error && <Notice kind="error">{error}</Notice>}
        {data && (
          <>
            <p className="summary">
              From {fmtDay(data.start)} to {fmtDay(data.end)} you've worked <b>{hrs(data.approved_hours + data.waiting_hours)}</b>.
              At {money(data.hourly_wage)} an hour, that's <b>{money(data.approved_pay + data.waiting_pay)}</b>: {money(data.approved_pay)} approved
              and {money(data.waiting_pay)} waiting for your manager.
              {data.planned_hours > 0 && <> With the {hrs(data.planned_hours)} still on the rota, expect about <b>{money(data.expected_pay)}</b>.</>}
            </p>
            <p className="muted small">Pay is worked out from the hours you clock, before any deductions your employer makes.</p>
          </>
        )}
      </Panel>
      {data && (
        <Panel title="Your clocked hours">
          {!data.entries.length && <p className="empty">No clocked hours in this period yet.</p>}
          {!!data.entries.length && <div className="table-wrap"><table>
            <thead><tr><th>Day</th><th>In</th><th>Out</th><th className="num">Hours</th><th className="num">Pay</th><th>Approved</th></tr></thead>
            <tbody>{data.entries.map(e => (
              <tr key={e.id}><td>{fmtDay(e.clock_in)}</td><td>{fmtTime(e.clock_in)}</td><td>{e.clock_out ? fmtTime(e.clock_out) : 'Still clocked in'}</td>
                <td className="num">{e.hours.toFixed(2)}</td><td className="num">{money(e.pay)}</td>
                <td>{e.approved ? 'Yes' : <span className="muted">Waiting</span>}</td></tr>
            ))}</tbody>
          </table></div>}
        </Panel>
      )}
    </>
  )
}

export function TimeOff() {
  const leave = useApi<Leave[]>('/api/staff/leave')
  const swaps = useApi<{ offered: Swap[]; mine: Swap[] }>('/api/staff/swaps')
  const shifts = useApi<{ mine: { id: number; starts_at: string; ends_at: string }[] }>('/api/staff/shifts')
  const team = useApi<{ id: number; name: string }[]>('/api/staff/team')
  const me = useApi<Me>('/api/staff/me')
  const [error, setError] = useState('')
  const today = new Date().toISOString().slice(0, 10)

  async function ask(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget  // the event lets go of the form once the request is awaited
    const f = new FormData(form)
    try { await api('/api/staff/leave', { body: { start: f.get('start'), end: f.get('end'), reason: f.get('reason') } }); form.reset(); setError(''); leave.reload() }
    catch (err) { setError((err as ApiError).message) }
  }
  const run = async (fn: () => Promise<unknown>) => { try { await fn(); setError(''); swaps.reload(); leave.reload() } catch (err) { setError((err as ApiError).message) } }
  const onOffer = new Set((swaps.data?.mine || []).filter(s => s.status === 'open' || s.status === 'taken').map(s => s.shift_id))

  return (
    <>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="grid-2">
        <Panel title="Ask for time off">
          <form className="form-grid" onSubmit={ask}>
            <div className="field"><label htmlFor="lv-start">First day off</label><input id="lv-start" name="start" type="date" min={today} required /></div>
            <div className="field"><label htmlFor="lv-end">Last day off</label><input id="lv-end" name="end" type="date" min={today} required /></div>
            <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="lv-why">Reason (optional)</label><input id="lv-why" name="reason" maxLength={240} /></div>
            <div className="row"><button className="btn primary">Send the request</button></div>
          </form>
          {!!leave.data?.length && <ul className="pairs">{leave.data.map(r => (
            <li key={r.id} className="row" style={{ justifyContent: 'space-between' }}>
              <span>{fmtDay(r.start)} to {fmtDay(r.end)} ({r.days} {r.days === 1 ? 'day' : 'days'}){r.reason && <span className="muted">, {r.reason}</span>}</span>
              <span className="row"><span className={`tag ${r.status === 'declined' ? 'warn' : ''}`}>{r.status === 'pending' ? 'Waiting' : r.status === 'approved' ? 'Approved' : 'Declined'}</span>
                {r.status === 'pending' && <button className="btn quiet" onClick={() => run(() => api(`/api/staff/leave/${r.id}`, { method: 'DELETE' }))}>Withdraw</button>}</span>
            </li>))}</ul>}
        </Panel>
        <Panel title="Shifts colleagues are offering">
          {!swaps.data?.offered.length && <p className="empty">Nobody is offering a shift right now.</p>}
          <ul className="pairs">{(swaps.data?.offered || []).map(s => (
            <li key={s.id} className="row" style={{ justifyContent: 'space-between' }}>
              <span>{span(s.starts_at, s.ends_at)}, from {s.from_name}</span>
              <button className="btn" onClick={() => run(() => api(`/api/staff/swaps/${s.id}/take`, { body: {} }))}>Take this shift</button>
            </li>))}</ul>
          <p className="muted small">When you take a shift, your manager approves the change before it moves to you.</p>
        </Panel>
      </div>
      <Panel title="Offer one of your shifts">
        {!shifts.data?.mine.length && <p className="empty">You have no shifts coming up.</p>}
        <div className="table-wrap"><table>
          <tbody>{(shifts.data?.mine || []).filter(s => new Date(s.starts_at) > new Date()).map(s => (
            <tr key={s.id}><td>{span(s.starts_at, s.ends_at)}</td>
              <td>{onOffer.has(s.id)
                ? <span className="muted">On offer</span>
                : <form className="row" onSubmit={e => { e.preventDefault(); const to = new FormData(e.currentTarget).get('to'); run(() => api(`/api/staff/shifts/${s.id}/offer`, { body: { to_user_id: to ? +to : null } })) }}>
                    <label className="sr-only" htmlFor={`to-${s.id}`}>Offer to</label>
                    <select id={`to-${s.id}`} name="to" className="btn"><option value="">Anyone on the team</option>{(team.data || []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                    <button className="btn">Offer</button>
                  </form>}</td></tr>
          ))}</tbody>
        </table></div>
        {!!swaps.data?.mine.length && (<>
          <h3>Your offers</h3>
          <ul className="pairs">{swaps.data.mine.map(s => (
            <li key={s.id} className="row" style={{ justifyContent: 'space-between' }}>
              <span>{span(s.starts_at, s.ends_at)}{s.taken_by && <span className="muted">, taken by {s.taken_by}</span>}</span>
              <span className="row"><span className="tag">{{ open: 'On offer', taken: 'Waiting for approval', approved: 'Approved', declined: 'Declined', cancelled: 'Withdrawn' }[s.status]}</span>
                {(s.status === 'open' || s.status === 'taken') && s.from_user_id === me.data?.id &&
                  <button className="btn quiet" onClick={() => run(() => api(`/api/staff/swaps/${s.id}`, { method: 'DELETE' }))}>Withdraw</button>}</span>
            </li>))}</ul>
        </>)}
      </Panel>
    </>
  )
}

export function MyAccount() {
  const { data: me, setData } = useApi<Me>('/api/staff/me')
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [days, setDays] = useState<Me['availability']>(null)
  if (!me) return <p className="muted">Loading…</p>
  const avail = days || me.availability || DAYS.map(() => ({ off: false, from: '08:00', to: '17:00' }))
  const done = (text: string) => setMsg({ kind: 'ok', text })
  const fail = (e: unknown) => setMsg({ kind: 'error', text: (e as ApiError).message })

  async function saveDetails(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    try { setData(await api<Me>('/api/staff/me', { method: 'PUT', body: { name: f.get('name'), phone: f.get('phone') } })); done('Your details are saved.') } catch (err) { fail(err) }
  }
  async function savePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget  // the event lets go of the form once the request is awaited
    const f = new FormData(form)
    try { await api('/api/staff/me/password', { body: { current: f.get('current'), new: f.get('new') } }); form.reset(); done('Your password is changed.') } catch (err) { fail(err) }
  }
  async function saveDays() {
    try { setData(await api<Me>('/api/staff/me/availability', { method: 'PUT', body: avail })); setDays(null); done('Your availability is saved. Your manager sees it when planning shifts.') } catch (err) { fail(err) }
  }
  const setDay = (i: number, v: Partial<NonNullable<Me['availability']>[number]>) => setDays(avail.map((d, k) => (k === i ? { ...d, ...v } : d)))

  return (
    <>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="grid-2">
        <Panel title="Your details">
          <form className="form-grid" onSubmit={saveDetails}>
            <div className="field"><label htmlFor="me-name">Name</label><input id="me-name" name="name" defaultValue={me.name} required /></div>
            <div className="field"><label htmlFor="me-phone">Phone</label><input id="me-phone" name="phone" type="tel" defaultValue={me.phone} /></div>
            <p className="muted small" style={{ gridColumn: '1 / -1' }}>You log in as {me.email}. {me.job_title || me.role}, {money(me.hourly_wage)} an hour. Your manager changes these.</p>
            <div className="row"><button className="btn">Save details</button></div>
          </form>
        </Panel>
        <Panel title="Change your password">
          <form className="form-grid" onSubmit={savePassword}>
            <div className="field"><label htmlFor="pw-now">Current password</label><input id="pw-now" name="current" type="password" autoComplete="current-password" required /></div>
            <div className="field"><label htmlFor="pw-new">New password</label><input id="pw-new" name="new" type="password" minLength={8} autoComplete="new-password" required /></div>
            <div className="row"><button className="btn">Change password</button></div>
          </form>
        </Panel>
      </div>
      <Panel title="When you can work">
        <div className="hours-grid">
          {avail.map((d, i) => (
            <div key={i} style={{ display: 'contents' }}>
              <span>{DAYS[i]}</span>
              <input aria-label={`${DAYS[i]} from`} className="btn" type="time" value={d.from} disabled={d.off} onChange={e => setDay(i, { from: e.target.value })} />
              <input aria-label={`${DAYS[i]} to`} className="btn" type="time" value={d.to} disabled={d.off} onChange={e => setDay(i, { to: e.target.value })} />
              <label className="check"><input type="checkbox" checked={d.off} onChange={e => setDay(i, { off: e.target.checked })} /> Can't work</label>
            </div>
          ))}
        </div>
        <div className="row"><button className="btn primary" onClick={saveDays}>Save availability</button></div>
      </Panel>
    </>
  )
}
