import { useState, type FormEvent } from 'react'
import { api, ApiError } from '../../api'
import { Notice, Panel } from '../../components/AppShell'
import { fmtDay, fmtTime, useApi, useLive } from '../../hooks'

interface Wait { id: number; name: string; phone: string; guests: number; wanted_at: string }

/** Guests waiting for a full time. "Book them in" works once a table is free; cancellations book them automatically. */
export function WaitlistPanel() {
  const { data, reload } = useApi<Wait[]>('/api/staff/waitlist')
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  useLive(event => { if (event === 'waitlist' || event === 'reservation') reload() })
  if (!data?.length) return null
  const run = async (w: Wait, action: 'book' | 'remove') => {
    try { await api(`/api/staff/waitlist/${w.id}/${action}`, { body: {} }); setMsg({ kind: 'ok', text: action === 'book' ? `${w.name} is booked in.` : `${w.name} is off the waitlist.` }); reload() }
    catch (e) { setMsg({ kind: 'error', text: (e as ApiError).message }) }
  }
  return (
    <Panel title={`Waitlist: ${data.length} waiting`}>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <ul className="pairs">{data.map(w => (
        <li key={w.id} className="row" style={{ justifyContent: 'space-between' }}>
          <span><b>{w.name}</b>, {w.guests} {w.guests === 1 ? 'guest' : 'guests'}, {fmtDay(w.wanted_at)} at {fmtTime(w.wanted_at)}<span className="muted">, {w.phone}</span></span>
          <span className="row"><button className="btn" onClick={() => run(w, 'book')}>Book them in</button><button className="btn quiet" onClick={() => run(w, 'remove')}>Remove</button></span>
        </li>))}</ul>
      <p className="muted small">When a booking is cancelled, the first guest who fits is booked in by itself.</p>
    </Panel>
  )
}

/** Look up a guest's loyalty card by phone, and use a reward they've earned. */
export function LoyaltyLookup() {
  const [phone, setPhone] = useState('')
  const [card, setCard] = useState<{ stamps: number; needed: number; toward_next: number; rewards_ready: number; reward: string } | null>(null)
  const [error, setError] = useState('')
  async function look(e: FormEvent) {
    e.preventDefault()
    try { setCard(await api(`/api/staff/loyalty/${encodeURIComponent(phone)}`)); setError('') } catch (err) { setError((err as ApiError).message); setCard(null) }
  }
  async function redeem() {
    try { setCard(await api(`/api/staff/loyalty/${encodeURIComponent(phone)}/redeem`, { body: {} })) } catch (err) { setError((err as ApiError).message) }
  }
  return (
    <form className="row loyalty" onSubmit={look}>
      <label htmlFor="ly-phone" className="small">Loyalty card</label>
      <input id="ly-phone" className="btn" type="tel" placeholder="Guest's phone" value={phone} onChange={e => setPhone(e.target.value)} required />
      <button className="btn">Look up</button>
      {card && (card.needed === 0
        ? <span className="muted small">Loyalty cards are off. The admin turns them on under Your cafe page.</span>
        : <span className="small">{card.stamps} stamps, {card.toward_next} of {card.needed} towards the next. {card.rewards_ready > 0
          ? <button type="button" className="btn" onClick={redeem}>Give {card.reward || 'the reward'} ({card.rewards_ready} ready)</button> : 'No reward ready.'}</span>)}
      {error && <span className="small" role="alert">{error}</span>}
    </form>
  )
}
