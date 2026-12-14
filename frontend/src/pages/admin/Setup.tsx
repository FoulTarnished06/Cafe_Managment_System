import QRCode from 'qrcode'
import { Fragment, useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../../api'
import { useAuth } from '../../auth'
import { Link } from 'react-router-dom'
import { Notice, Panel } from '../../components/AppShell'
import { DraftBar, LayoutSample, PagePreview, SectionPicker, savePageDraft } from '../../components/PageEditing'
import PhotoInput from '../../components/PhotoInput'
import { useApi } from '../../hooks'
import { LAYOUTS } from '../../themes/layouts'
import { THEMES } from '../../themes/themes'
import ThemeSample from '../../themes/ThemeSample'
import type { AdminCafe, DayHours } from '../../types'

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
    const form = e.currentTarget  // the event lets go of the form once the request is awaited
    const f = new FormData(form)
    try {
      await api('/api/admin/tables', { body: { number: +(f.get('number') || 0), seats: +(f.get('seats') || 0) } })
      form.reset(); setMsg(''); reload()
    } catch (err) { setMsg((err as ApiError).message) }
  }
  async function remove(t: Table) {
    if (!confirm(`Remove table ${t.number}? Its printed code will stop working.`)) return
    await api(`/api/admin/tables/${t.id}`, { method: 'DELETE' }); reload()
  }
  async function addMany(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    try { await api('/api/admin/tables/bulk', { body: { count: +(f.get('count') || 0), seats: +(f.get('seats') || 0) } }); setMsg(''); reload() }
    catch (err) { setMsg((err as ApiError).message) }
  }
  const next = (data?.reduce((m, t) => Math.max(m, t.number), 0) || 0) + 1
  return (
    <>
      <Panel title="Your tables" className="no-print" actions={data?.length ? <Link className="btn primary" to="/admin/tables/print">Print table cards</Link> : undefined}>
        <form className="row" onSubmit={add}>
          <div className="field"><label htmlFor="t-num">Table number</label><input id="t-num" name="number" type="number" min={1} defaultValue={next} key={next} required /></div>
          <div className="field"><label htmlFor="t-seats">Seats</label><input id="t-seats" name="seats" type="number" min={1} max={40} defaultValue={4} required /></div>
          <button className="btn" style={{ alignSelf: 'end' }}>Add one table</button>
        </form>
        <form className="row" onSubmit={addMany}>
          <div className="field"><label htmlFor="tm-count">Or add several: how many</label><input id="tm-count" name="count" type="number" min={1} max={60} defaultValue={6} required /></div>
          <div className="field"><label htmlFor="tm-seats">Seats each</label><input id="tm-seats" name="seats" type="number" min={1} max={40} defaultValue={4} required /></div>
          <button className="btn" style={{ alignSelf: 'end' }}>Add tables {next} onwards</button>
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

interface StaffRow { id: number; name: string; email: string; role: 'admin' | 'kitchen' | 'floor'; job_title: string; hourly_wage: number; active: boolean
  phone: string; invited: boolean; availability: { off: boolean; from: string; to: string }[] | null }
const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const availText = (a: StaffRow['availability']) => !a ? 'Not set' : a.map((d, i) => d.off ? null : `${DAY_SHORT[i]} ${d.from}–${d.to}`).filter(Boolean).join(', ') || 'No days'

/** A one-time link the person opens to set their own password. */
function InviteLink({ s, path }: { s: StaffRow; path?: string | null }) {
  const [link, setLink] = useState(path ? location.origin + path : '')
  const [copied, setCopied] = useState(false)
  async function make() { const r = await api<{ path: string }>(`/api/admin/staff/${s.id}/invite`, { body: {} }); setLink(location.origin + r.path); setCopied(false) }
  return link
    ? <span className="row"><input className="btn" readOnly value={link} aria-label={`Invite link for ${s.name}`} style={{ minWidth: 280 }} onFocus={e => e.target.select()} />
        <button type="button" className="btn quiet" onClick={() => { navigator.clipboard?.writeText(link); setCopied(true) }}>{copied ? 'Copied' : 'Copy'}</button></span>
    : <button type="button" className="btn quiet" onClick={make}>{s.invited ? 'Make a new invite link' : 'Make an invite link'}</button>
}
interface ShiftRow { id: number; user_id: number; name: string; starts_at: string; ends_at: string }
const ROLES = { admin: 'Admin: everything', kitchen: 'Kitchen: orders and stock use', floor: 'Floor: tables, bills, bookings' }
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function StaffForm({ s, onDone }: { s?: StaffRow; onDone: (invitePath?: string | null) => void }) {
  const [error, setError] = useState('')
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const body = { name: f.get('name'), email: f.get('email'), role: f.get('role'), job_title: f.get('title'), hourly_wage: +(f.get('wage') || 0),
      active: f.get('active') === 'on', password: f.get('password') || null }
    try { const r = await api<{ invite_path?: string | null }>(s ? `/api/admin/staff/${s.id}` : '/api/admin/staff', { method: s ? 'PUT' : 'POST', body }); onDone(r.invite_path) }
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
      <div className="field"><label htmlFor={p + 'pw'}>{s ? 'New password (optional)' : 'Password (optional)'}</label><input id={p + 'pw'} name="password" type="password" minLength={8} autoComplete="new-password" />{!s && <span className="hint">Leave it empty to send them an invite link, so they choose their own.</span>}</div>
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
  const [invite, setInvite] = useState<{ id: number; path: string } | null>(null)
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
        {open === 'new' && <StaffForm onDone={path => { setOpen(null); staff.reload().then(() => undefined); if (path) { setInvite({ id: -1, path }) } }} />}
        {invite && <Notice kind="ok">Send this link to the new person, by message or email. It lets them set their password once: {location.origin + invite.path}</Notice>}
        {staff.error && <Notice kind="error">{staff.error}</Notice>}
        <div className="table-wrap"><table>
          <thead><tr><th>Name</th><th>Job</th><th>Can use</th><th className="num">Pay per hour</th><th>Can work</th><th /></tr></thead>
          <tbody>{(staff.data || []).map(s => (
            <Fragment key={s.id}>
              <tr><td>{s.name}{!s.active && <span className="muted small"> · can't log in</span>}<br /><span className="muted small">{s.email}</span></td>
                <td>{s.job_title}</td><td>{ROLES[s.role].split(':')[0]}</td><td className="num">{s.hourly_wage}</td><td className="small">{availText(s.availability)}</td>
                <td><button className="btn quiet" onClick={() => setOpen(open === s.id ? null : s.id)} aria-label={`Edit ${s.name}`}>{open === s.id ? 'Close' : 'Edit'}</button></td></tr>
              {open === s.id && <tr><td colSpan={6}><StaffForm s={s} onDone={() => { setOpen(null); staff.reload() }} /><div className="row" style={{ marginTop: 12 }}><span className="muted small">Login link:</span><InviteLink s={s} /></div></td></tr>}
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

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/** Name, address, contacts and hours. These take effect at once: bookings depend on them. */
export function DetailsForm({ cafe, onSaved, submitLabel = 'Save details', primary = false }: { cafe: AdminCafe; onSaved: (c: AdminCafe) => void; submitLabel?: string; primary?: boolean }) {
  const [c, setC] = useState(cafe)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const { refresh } = useAuth()
  const set = <K extends keyof AdminCafe>(k: K, v: AdminCafe[K]) => setC(x => ({ ...x, [k]: v }))
  const setDay = (i: number, v: Partial<DayHours>) => set('hours', c.hours.map((d, k) => (k === i ? { ...d, ...v } : d)))
  async function save(e: FormEvent) {
    e.preventDefault()
    try {
      const saved = await api<AdminCafe>('/api/admin/cafe', { method: 'PUT', body: c })
      await refresh(); onSaved(saved)
      setMsg({ kind: 'ok', text: 'Saved. Bookings and your page use these now.' })
    } catch (err) { setMsg({ kind: 'error', text: (err as ApiError).message }) }
  }
  const input = (k: 'name' | 'address' | 'phone' | 'email' | 'currency', label: string, type = 'text') => (
    <div className="field"><label htmlFor={`d-${k}`}>{label}</label><input id={`d-${k}`} type={type} value={c[k]} onChange={e => set(k, e.target.value)} required={k === 'name'} /></div>
  )
  return (
    <form onSubmit={save} className="panel">
      <header className="panel-head"><h2>Where and when</h2></header>
      {input('name', 'Cafe name')}
      {input('address', 'Street and area')}
      <div className="form-grid">{input('phone', 'Phone')}{input('email', 'Email', 'email')}{input('currency', 'Currency symbol')}</div>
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
        <div className="row">
          <button type="button" className="btn quiet" onClick={() => set('hours', c.hours.map(() => ({ ...c.hours[0] })))}>Copy Monday to every day</button>
          <button type="button" className="btn quiet" onClick={() => set('hours', c.hours.map(() => ({ open: '08:00', close: '22:00', closed: false })))}>8 am to 10 pm, every day</button>
        </div>
      </fieldset>
      <div className="field"><label htmlFor="d-book">Each booking holds a table for (minutes)</label>
        <input id="d-book" type="number" min={30} max={300} value={c.booking_minutes} onChange={e => set('booking_minutes', +e.target.value)} /></div>
      <fieldset style={{ border: 0 }} className="form-grid">
        <legend className="label" style={{ fontWeight: 600, marginBottom: 8 }}>GST, pickup and deposits</legend>
        <div className="field"><label htmlFor="d-gst">GST rate (%)</label>
          <input id="d-gst" type="number" min={0} max={28} step="0.5" value={c.gst_rate} onChange={e => set('gst_rate', +e.target.value)} />
          <span className="hint">Most cafes charge 5%.</span></div>
        <div className="field"><label htmlFor="d-gstin">GST number (optional)</label>
          <input id="d-gstin" value={c.gstin} maxLength={20} onChange={e => set('gstin', e.target.value.toUpperCase())} />
          <span className="hint">Printed on receipts.</span></div>
        <label className="check"><input type="checkbox" checked={c.gst_included} onChange={e => set('gst_included', e.target.checked)} /> Menu prices already include GST</label>
        <label className="check"><input type="checkbox" checked={c.takeaway} onChange={e => set('takeaway', e.target.checked)} /> Take pickup orders on your page</label>
        <div className="field"><label htmlFor="d-deposit">Deposit a guest for bookings without an account ({c.currency})</label>
          <input id="d-deposit" type="number" min={0} max={5000} step={10} value={c.booking_deposit} onChange={e => set('booking_deposit', +e.target.value)} />
          <span className="hint">Guests without an account pay this a head when they book, and it comes off their bill. Pickup orders without an account are paid in full when placed. Set 0 to take no deposit.</span></div>
      </fieldset>
      <fieldset style={{ border: 0 }} className="form-grid">
        <legend className="label" style={{ fontWeight: 600, marginBottom: 8 }}>Loyalty card</legend>
        <div className="field"><label htmlFor="d-stamps">Stamps for a reward</label>
          <input id="d-stamps" type="number" min={0} max={20} value={c.loyalty_stamps} onChange={e => set('loyalty_stamps', +e.target.value)} />
          <span className="hint">0 turns the card off. Guests get one stamp per paid bill.</span></div>
        <div className="field"><label htmlFor="d-reward">The reward</label>
          <input id="d-reward" value={c.loyalty_reward} maxLength={120} placeholder="A free chai" onChange={e => set('loyalty_reward', e.target.value)} /></div>
      </fieldset>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="row"><button className={`btn ${primary ? 'primary' : ''}`}>{submitLabel}</button><span className="muted small">Takes effect straight away.</span></div>
    </form>
  )
}

/** The words and photos on the customer page. Saved as a draft until published. */
export function PageContentForm({ cafe, onSaved, submitLabel = 'Save as a draft', primary = false }: { cafe: AdminCafe; onSaved: (c: AdminCafe) => void; submitLabel?: string; primary?: boolean }) {
  const [c, setC] = useState(cafe)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  useEffect(() => setC(cafe), [cafe])
  const set = <K extends keyof AdminCafe>(k: K, v: AdminCafe[K]) => setC(x => ({ ...x, [k]: v }))
  async function save(e: FormEvent) {
    e.preventDefault()
    try { onSaved(await savePageDraft(c)); setMsg({ kind: 'ok', text: 'Saved as a draft. Publish it when you are ready.' }) }
    catch (err) { setMsg({ kind: 'error', text: (err as ApiError).message }) }
  }
  const text = (k: 'tagline' | 'about' | 'story_title' | 'story_text' | 'photo_credits', label: string, hint?: string, long = false) => (
    <div className="field"><label htmlFor={`p-${k}`}>{label}</label>
      {long ? <textarea id={`p-${k}`} value={c[k]} onChange={e => set(k, e.target.value)} />
        : <input id={`p-${k}`} value={c[k]} onChange={e => set(k, e.target.value)} />}
      {hint && <span className="hint">{hint}</span>}</div>
  )
  return (
    <form onSubmit={save} className="panel">
      <header className="panel-head"><h2>What customers read and see</h2></header>
      {text('tagline', 'One line under the name', 'Say what you serve and when, plainly. For example: Coffee, chai and small plates until 11 pm.')}
      <PhotoInput id="p-hero" label="Photos at the top of the page" value={c.hero_photos} onChange={v => set('hero_photos', v)} max={3} hint="Up to three. The first one leads." />
      {text('about', 'How ordering works here', 'Shown next to the ordering steps.', true)}
      {text('story_title', 'Your story: heading', 'Leave empty to hide the section.')}
      {text('story_text', 'Your story: text', 'Leave a blank line between paragraphs. The Magazine layout gives each paragraph its own photo.', true)}
      <PhotoInput id="p-story" label="Photos for your story" value={c.story_photos} onChange={v => set('story_photos', v)} max={8} />
      {text('photo_credits', 'Credits for your own uploads', 'Library photos are credited for you.')}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="row"><button className={`btn ${primary ? 'primary' : ''}`}>{submitLabel}</button></div>
    </form>
  )
}

export function CafePage() {
  const { data, setData, error } = useApi<AdminCafe>('/api/admin/cafe')
  if (error) return <Notice kind="error">{error}</Notice>
  if (!data) return <p className="muted">Loading…</p>
  return (
    <>
      <DraftBar cafe={data} onChange={setData} />
      <div className="grid-2">
        <PageContentForm cafe={data} onSaved={setData} />
        <DetailsForm cafe={data} onSaved={setData} />
      </div>
    </>
  )
}

// ---------- Style, layout and sections ----------

/** Pick a style and a layout, and which sections show. Every change saves a draft and refreshes the preview. */
export function LookEditor({ cafe, onChange }: { cafe: AdminCafe; onChange: (c: AdminCafe) => void }) {
  const [version, setVersion] = useState(0)
  const [phone, setPhone] = useState(false)
  const [error, setError] = useState('')
  async function change(patch: Partial<AdminCafe>) {
    try { onChange(await savePageDraft({ ...cafe, ...patch })); setVersion(v => v + 1); setError('') }
    catch (err) { setError((err as ApiError).message) }
  }
  return (
    <div className="look">
      <div className="look-pick">
        {error && <Notice kind="error">{error}</Notice>}
        <Panel title="Style">
          <p className="muted small">Colour, type and photo frames. Your staff and admin screens use a quieter version once you publish.</p>
          <div className="styles">
            {THEMES.map(t => (
              <button key={t.id} type="button" className="style-card" aria-pressed={cafe.theme === t.id} onClick={() => change({ theme: t.id })}>
                <ThemeSample theme={t} name={cafe.name} photo={cafe.hero_photos[0]} />
                <b>{t.name}</b>
                <p>{t.description}</p>
              </button>
            ))}
          </div>
        </Panel>
        <Panel title="Layout">
          <div className="styles">
            {LAYOUTS.map(l => (
              <button key={l.id} type="button" className="style-card" aria-pressed={cafe.layout === l.id} onClick={() => change({ layout: l.id })}>
                <LayoutSample layout={l.id} photo={cafe.hero_photos[0]} />
                <b>{l.name}</b>
                <p>{l.description}</p>
              </button>
            ))}
          </div>
        </Panel>
        <Panel title="Sections">
          <p className="muted small">{cafe.layout === 'one-screen' ? 'The one-screen layout shows these as buttons that open on top of the page.' : 'Tick the sections to show, and set their order.'}</p>
          <SectionPicker value={cafe.sections} onChange={sections => change({ sections })} />
        </Panel>
      </div>
      <div className="look-preview">
        <div className="row"><b>Preview</b>
          <button type="button" className="btn quiet" aria-pressed={!phone} onClick={() => setPhone(false)}>Computer</button>
          <button type="button" className="btn quiet" aria-pressed={phone} onClick={() => setPhone(true)}>Phone</button>
        </div>
        <PagePreview slug={cafe.slug} version={version} phone={phone} />
      </div>
    </div>
  )
}

export function StylePage() {
  const { data, setData, error } = useApi<AdminCafe>('/api/admin/cafe')
  if (error) return <Notice kind="error">{error}</Notice>
  if (!data) return <p className="muted">Loading…</p>
  return (
    <>
      <DraftBar cafe={data} onChange={setData} />
      <LookEditor cafe={data} onChange={setData} />
    </>
  )
}
