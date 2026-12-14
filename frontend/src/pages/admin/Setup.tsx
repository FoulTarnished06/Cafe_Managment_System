import QRCode from 'qrcode'
import { Fragment, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../../api'
import { useAuth } from '../../auth'
import { Notice, Panel } from '../../components/AppShell'
import PhotoInput from '../../components/PhotoInput'
import { useApi } from '../../hooks'
import { THEMES } from '../../themes/themes'
import ThemeSample from '../../themes/ThemeSample'
import type { Cafe, DayHours, ThemeId } from '../../types'

// ---------- Tables and their QR codes ----------

interface Table { id: number; number: number; seats: number; token: string }

function QR({ t }: { t: Table }) {
  const url = `${location.origin}/t/${t.token}`
  const [src, setSrc] = useState('')
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 320 }).then(setSrc) }, [url])
  return (
    <div className="qr">
      <b>Table {t.number}</b>
      {src && <img src={src} alt={`Code for table ${t.number}`} />}
      <span>Scan to see the menu and order</span>
      <a href={url} target="_blank" rel="noreferrer" className="no-print">Open table {t.number}'s ordering page</a>
    </div>
  )
}

export function TablesPage() {
  const { data, error, reload } = useApi<Table[]>('/api/admin/tables')
  const [msg, setMsg] = useState('')
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    try {
      await api('/api/admin/tables', { body: { number: +(f.get('number') || 0), seats: +(f.get('seats') || 0) } })
      e.currentTarget.reset(); setMsg(''); reload()
    } catch (err) { setMsg((err as ApiError).message) }
  }
  async function remove(t: Table) {
    if (!confirm(`Remove table ${t.number}? Its printed code will stop working.`)) return
    await api(`/api/admin/tables/${t.id}`, { method: 'DELETE' }); reload()
  }
  const next = (data?.reduce((m, t) => Math.max(m, t.number), 0) || 0) + 1
  return (
    <>
      <Panel title="Your tables" className="no-print" actions={<button className="btn" onClick={() => print()} disabled={!data?.length}>Print all codes</button>}>
        <form className="row" onSubmit={add}>
          <div className="field"><label htmlFor="t-num">Table number</label><input id="t-num" name="number" type="number" min={1} defaultValue={next} key={next} required /></div>
          <div className="field"><label htmlFor="t-seats">Seats</label><input id="t-seats" name="seats" type="number" min={1} max={40} defaultValue={4} required /></div>
          <button className="btn primary" style={{ alignSelf: 'end' }}>Add table</button>
        </form>
        {(error || msg) && <Notice kind="error">{error || msg}</Notice>}
        <p className="muted small">Bookings go to the smallest free table that seats everyone. Put each printed code on its table.</p>
        {!!data?.length && <div className="table-wrap"><table>
          <thead><tr><th>Table</th><th className="num">Seats</th><th /></tr></thead>
          <tbody>{data.map(t => <tr key={t.id}><td>Table {t.number}</td><td className="num">{t.seats}</td><td><button className="btn quiet" onClick={() => remove(t)} aria-label={`Remove table ${t.number}`}>Remove</button></td></tr>)}</tbody>
        </table></div>}
      </Panel>
      {!!data?.length && <div className="qr-grid">{data.map(t => <QR key={t.id} t={t} />)}</div>}
    </>
  )
}

// ---------- Staff and shifts ----------

interface StaffRow { id: number; name: string; email: string; role: 'admin' | 'kitchen' | 'floor'; job_title: string; hourly_wage: number; active: boolean }
interface ShiftRow { id: number; user_id: number; name: string; starts_at: string; ends_at: string }
const ROLES = { admin: 'Admin: everything', kitchen: 'Kitchen: orders and stock use', floor: 'Floor: tables, bills, bookings' }
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function StaffForm({ s, onDone }: { s?: StaffRow; onDone: () => void }) {
  const [error, setError] = useState('')
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const body = { name: f.get('name'), email: f.get('email'), role: f.get('role'), job_title: f.get('title'), hourly_wage: +(f.get('wage') || 0),
      active: f.get('active') === 'on', password: f.get('password') || null }
    try { await api(s ? `/api/admin/staff/${s.id}` : '/api/admin/staff', { method: s ? 'PUT' : 'POST', body }); onDone() }
    catch (err) { setError((err as ApiError).message) }
  }
  const p = s ? `s${s.id}-` : 'ns-'
  return (
    <form className="form-grid" onSubmit={save}>
      <div className="field"><label htmlFor={p + 'name'}>Name</label><input id={p + 'name'} name="name" defaultValue={s?.name} required /></div>
      <div className="field"><label htmlFor={p + 'email'}>Email, for logging in</label><input id={p + 'email'} name="email" type="email" defaultValue={s?.email} required /></div>
      <div className="field"><label htmlFor={p + 'role'}>Can use</label><select id={p + 'role'} name="role" defaultValue={s?.role || 'floor'}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div className="field"><label htmlFor={p + 'title'}>Job title</label><input id={p + 'title'} name="title" defaultValue={s?.job_title} placeholder="Barista" /></div>
      <div className="field"><label htmlFor={p + 'wage'}>Pay per hour</label><input id={p + 'wage'} name="wage" type="number" min={0} step="any" defaultValue={s?.hourly_wage ?? 0} /></div>
      <div className="field"><label htmlFor={p + 'pw'}>{s ? 'New password (optional)' : 'Password'}</label><input id={p + 'pw'} name="password" type="password" minLength={8} required={!s} autoComplete="new-password" /></div>
      <label className="check"><input type="checkbox" name="active" defaultChecked={s?.active ?? true} /> Can log in</label>
      <div className="row"><button className="btn primary">{s ? 'Save' : 'Add person'}</button></div>
      {error && <Notice kind="error">{error}</Notice>}
    </form>
  )
}

export function TeamPage() {
  const staff = useApi<StaffRow[]>('/api/admin/staff')
  const [week, setWeek] = useState(() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return iso(d) })
  const shifts = useApi<ShiftRow[]>(`/api/admin/shifts?start=${week}`, [week])
  const [open, setOpen] = useState<number | 'new' | null>(null)
  const [error, setError] = useState('')
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(`${week}T00:00`); d.setDate(d.getDate() + i); return d })
  const t = (s: string) => new Date(s).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
  const move = (n: number) => { const d = new Date(`${week}T00:00`); d.setDate(d.getDate() + n * 7); setWeek(iso(d)) }

  async function addShift(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const day = f.get('day') as string
    try {
      let end = `${day}T${f.get('end')}`
      if ((f.get('end') as string) <= (f.get('start') as string)) { const d = new Date(`${day}T00:00`); d.setDate(d.getDate() + 1); end = `${iso(d)}T${f.get('end')}` }
      await api('/api/admin/shifts', { body: { user_id: +(f.get('who') || 0), starts_at: `${day}T${f.get('start')}`, ends_at: end } })
      setError(''); shifts.reload()
    } catch (err) { setError((err as ApiError).message) }
  }
  async function removeShift(id: number) { await api(`/api/admin/shifts/${id}`, { method: 'DELETE' }); shifts.reload() }

  const people = (staff.data || []).filter(s => s.active)
  return (
    <>
      <Panel title="Your team" actions={<button className="btn primary" onClick={() => setOpen(open === 'new' ? null : 'new')}>Add a person</button>}>
        {open === 'new' && <StaffForm onDone={() => { setOpen(null); staff.reload() }} />}
        {staff.error && <Notice kind="error">{staff.error}</Notice>}
        <div className="table-wrap"><table>
          <thead><tr><th>Name</th><th>Job</th><th>Can use</th><th className="num">Pay per hour</th><th /></tr></thead>
          <tbody>{(staff.data || []).map(s => (
            <Fragment key={s.id}>
              <tr><td>{s.name}{!s.active && <span className="muted small"> · can't log in</span>}<br /><span className="muted small">{s.email}</span></td>
                <td>{s.job_title}</td><td>{ROLES[s.role].split(':')[0]}</td><td className="num">{s.hourly_wage}</td>
                <td><button className="btn quiet" onClick={() => setOpen(open === s.id ? null : s.id)} aria-label={`Edit ${s.name}`}>{open === s.id ? 'Close' : 'Edit'}</button></td></tr>
              {open === s.id && <tr><td colSpan={5}><StaffForm s={s} onDone={() => { setOpen(null); staff.reload() }} /></td></tr>}
            </Fragment>
          ))}</tbody>
        </table></div>
      </Panel>
      <Panel title="Shifts" actions={<div className="row"><button className="btn" onClick={() => move(-1)}>Previous week</button><button className="btn" onClick={() => move(1)}>Next week</button></div>}>
        <form className="row" onSubmit={addShift}>
          <div className="field"><label htmlFor="sh-who">Who</label><select id="sh-who" name="who" required>{people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
          <div className="field"><label htmlFor="sh-day">Day</label><select id="sh-day" name="day">{days.map(d => <option key={iso(d)} value={iso(d)}>{d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</option>)}</select></div>
          <div className="field"><label htmlFor="sh-start">From</label><input id="sh-start" name="start" type="time" defaultValue="08:00" required /></div>
          <div className="field"><label htmlFor="sh-end">To</label><input id="sh-end" name="end" type="time" defaultValue="16:00" required /></div>
          <button className="btn primary" style={{ alignSelf: 'end' }}>Add shift</button>
        </form>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="table-wrap">
          <div className="week">
            <div className="head">Person</div>
            {days.map(d => <div className="head" key={iso(d)}>{d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' })}</div>)}
            {people.map(p => (
              <div key={p.id} style={{ display: 'contents' }}>
                <div>{p.name}</div>
                {days.map(d => {
                  const mine = (shifts.data || []).filter(s => s.user_id === p.id && s.starts_at.slice(0, 10) === iso(d))
                  return <div key={iso(d)}>{mine.map(s => (
                    <div className="shift" key={s.id}>{t(s.starts_at)}–{t(s.ends_at)}<button onClick={() => removeShift(s.id)} aria-label={`Remove ${p.name}'s shift on ${d.toDateString()}`}>×</button></div>
                  ))}</div>
                })}
              </div>
            ))}
          </div>
        </div>
      </Panel>
    </>
  )
}

// ---------- The cafe's page ----------

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export function CafePage() {
  const { data, setData, error } = useApi<Cafe>('/api/admin/cafe')
  const { refresh } = useAuth()
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  if (error) return <Notice kind="error">{error}</Notice>
  if (!data) return <p className="muted">Loading…</p>
  const c = data
  const set = <K extends keyof Cafe>(k: K, v: Cafe[K]) => setData({ ...c, [k]: v })
  const setDay = (i: number, v: Partial<DayHours>) => set('hours', c.hours.map((d, k) => (k === i ? { ...d, ...v } : d)))

  async function save(e: FormEvent) {
    e.preventDefault()
    try {
      setData(await api<Cafe>('/api/admin/cafe', { method: 'PUT', body: c }))
      await refresh()
      setMsg({ kind: 'ok', text: 'Saved. Your page shows the changes now.' })
    } catch (err) { setMsg({ kind: 'error', text: (err as ApiError).message }) }
  }

  const text = (k: keyof Cafe, label: string, hint?: string, long = false) => (
    <div className="field"><label htmlFor={`c-${k}`}>{label}</label>
      {long ? <textarea id={`c-${k}`} value={c[k] as string} onChange={e => set(k, e.target.value as never)} />
        : <input id={`c-${k}`} value={c[k] as string} onChange={e => set(k, e.target.value as never)} />}
      {hint && <span className="hint">{hint}</span>}</div>
  )

  return (
    <form onSubmit={save} className="grid-2">
      <Panel title="What customers read">
        {text('name', 'Cafe name')}
        {text('tagline', 'One line under the name', 'Say what you serve and when, plainly. For example: Coffee, chai and small plates until 11 pm.')}
        {text('about', 'How ordering works here', 'Shown next to the three ordering steps.', true)}
        {text('story_title', 'A short section about you: heading', 'Leave empty to hide the section.')}
        {text('story_text', 'A short section about you: text', undefined, true)}
        <PhotoInput id="c-hero" label="Photos at the top of the page" value={c.hero_photos} onChange={v => set('hero_photos', v)} max={3} hint="Up to three. Your own photos of the room, the counter and the food work best." />
        <PhotoInput id="c-story" label="Photos for the section about you" value={c.story_photos} onChange={v => set('story_photos', v)} max={8} />
        {text('photo_credits', 'Photo credits', 'Only needed if you use someone else\'s photos.')}
      </Panel>
      <div style={{ display: 'grid', gap: 24 }}>
        <Panel title="Where and when">
          {text('address', 'Address')}
          <div className="form-grid">{text('phone', 'Phone')}{text('email', 'Email')}{text('currency', 'Currency symbol')}</div>
          <fieldset style={{ border: 0 }}>
            <legend className="label" style={{ fontWeight: 600, marginBottom: 8 }}>Opening hours</legend>
            <div className="hours-grid">
              {c.hours.map((d, i) => (
                <div key={i} style={{ display: 'contents' }}>
                  <span>{DAYS[i]}</span>
                  <input aria-label={`${DAYS[i]} opens`} className="btn" type="time" value={d.open} disabled={d.closed} onChange={e => setDay(i, { open: e.target.value })} />
                  <input aria-label={`${DAYS[i]} closes`} className="btn" type="time" value={d.close} disabled={d.closed} onChange={e => setDay(i, { close: e.target.value })} />
                  <label className="check"><input type="checkbox" checked={d.closed} onChange={e => setDay(i, { closed: e.target.checked })} /> Closed</label>
                </div>
              ))}
            </div>
            <button type="button" className="btn quiet" onClick={() => set('hours', c.hours.map(() => ({ ...c.hours[0] })))}>Copy Monday to every day</button>
          </fieldset>
          <div className="field"><label htmlFor="c-book">Each booking holds a table for (minutes)</label>
            <input id="c-book" type="number" min={30} max={300} value={c.booking_minutes} onChange={e => set('booking_minutes', +e.target.value)} /></div>
        </Panel>
        <Panel>
          {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
          <div className="row"><button className="btn primary">Save your page</button><a className="btn quiet" href={`/c/${c.slug}`} target="_blank" rel="noreferrer">See your page</a></div>
        </Panel>
      </div>
    </form>
  )
}

// ---------- Style ----------

export function StylePage() {
  const { data, setData, error } = useApi<Cafe>('/api/admin/cafe')
  const { refresh } = useAuth()
  const [msg, setMsg] = useState('')
  if (error) return <Notice kind="error">{error}</Notice>
  if (!data) return <p className="muted">Loading…</p>
  async function pick(theme: ThemeId) {
    try {
      setData(await api<Cafe>('/api/admin/cafe', { method: 'PUT', body: { ...data!, theme } }))
      await refresh()
      setMsg(`Switched to ${THEMES.find(t => t.id === theme)?.name}. Your customer page and these screens now use it.`)
    } catch (err) { setMsg((err as ApiError).message) }
  }
  return (
    <>
      <p className="muted">Your customer page uses the full style. The staff and admin screens, like this one, use a quieter version of it.</p>
      {msg && <Notice kind="ok">{msg}</Notice>}
      <div className="styles">
        {THEMES.map(t => (
          <button key={t.id} className="style-card" aria-pressed={data.theme === t.id} onClick={() => pick(t.id)}>
            <ThemeSample theme={t} name={data.name} />
            <b>{t.name}{data.theme === t.id ? ' (in use)' : ''}</b>
            <p>{t.description}</p>
          </button>
        ))}
      </div>
      <p><a className="btn quiet" href={`/c/${data.slug}`} target="_blank" rel="noreferrer">See your page</a></p>
    </>
  )
}
