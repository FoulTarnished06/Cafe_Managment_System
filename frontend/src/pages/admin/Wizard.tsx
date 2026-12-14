import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, ApiError } from '../../api'
import { useAuth } from '../../auth'
import { Notice, Panel } from '../../components/AppShell'
import '../../components/app.css'
import { PagePreview } from '../../components/PageEditing'
import { useApi } from '../../hooks'
import type { AdminCafe, AdminMenuItem } from '../../types'
import { DetailsForm, LookEditor, PageContentForm } from './Setup'

const STEPS = ['Where and when', 'Style and layout', 'Words and photos', 'Menu', 'Tables', 'Publish']

interface Template { id: string; name: string; items: string[] }

function MenuStep({ onNext }: { onNext: () => void }) {
  const templates = useApi<Template[]>('/api/admin/menu/templates')
  const menu = useApi<AdminMenuItem[]>('/api/admin/menu')
  const [error, setError] = useState('')
  async function add(id: string) {
    try { menu.setData(await api<AdminMenuItem[]>('/api/admin/menu/templates', { body: { template: id } })); setError('') }
    catch (e) { setError((e as ApiError).message) }
  }
  async function price(item: AdminMenuItem, value: number) {
    if (value === item.price || !(value >= 0)) return
    const body = { ...item, price: value, recipe: item.recipe.map(r => ({ ingredient_id: r.ingredient_id, quantity: r.quantity })) }
    await api(`/api/admin/menu/${item.id}`, { method: 'PUT', body }); menu.reload()
  }
  const items = menu.data || []
  return (
    <>
      <Panel title="Start from a menu">
        <p className="muted">Add a starter menu with photos, then change the prices to yours. Add, rename or remove dishes any time under Menu and recipes.</p>
        <div className="templates">
          {(templates.data || []).map(t => (
            <div className="template" key={t.id}>
              <h3>{t.name}</h3>
              <p className="muted small">{t.items.join(', ')}</p>
              <button type="button" className="btn" onClick={() => add(t.id)}>Add these {t.items.length}</button>
            </div>
          ))}
        </div>
        {error && <Notice kind="error">{error}</Notice>}
      </Panel>
      {!!items.length && (
        <Panel title={`Your menu: ${items.length} items`}>
          <div className="table-wrap"><table>
            <thead><tr><th>Item</th><th>Section</th><th className="num">Price</th></tr></thead>
            <tbody>{items.map(i => (
              <tr key={i.id}><td>{i.name}</td><td>{i.category}</td>
                <td className="num"><label className="sr-only" htmlFor={`wp-${i.id}`}>Price of {i.name}</label>
                  <input id={`wp-${i.id}`} className="btn" style={{ width: 112 }} type="number" min={0} defaultValue={i.price} onBlur={e => price(i, +e.target.value)} /></td></tr>
            ))}</tbody>
          </table></div>
        </Panel>
      )}
      <div className="row"><button type="button" className="btn primary" onClick={onNext}>{items.length ? 'Continue' : 'Skip, I will add my own'}</button></div>
    </>
  )
}

function TablesStep({ onNext }: { onNext: () => void }) {
  const tables = useApi<{ id: number; number: number }[]>('/api/admin/tables')
  const [error, setError] = useState('')
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    try { tables.setData(await api('/api/admin/tables/bulk', { body: { count: +(f.get('count') || 0), seats: +(f.get('seats') || 0) } })); setError('') }
    catch (err) { setError((err as ApiError).message) }
  }
  const n = tables.data?.length || 0
  return (
    <>
      <Panel title="Your tables">
        <p className="muted">Each table gets its own code. Guests scan it to order, and the kitchen sees the table number.</p>
        <form className="row" onSubmit={add}>
          <div className="field"><label htmlFor="w-count">How many tables</label><input id="w-count" name="count" type="number" min={1} max={60} defaultValue={8} required /></div>
          <div className="field"><label htmlFor="w-seats">Seats at each</label><input id="w-seats" name="seats" type="number" min={1} max={40} defaultValue={4} required /></div>
          <button className="btn" style={{ alignSelf: 'end' }}>{n ? 'Add more tables' : 'Add tables'}</button>
        </form>
        {n > 0 && <p>You have {n} {n === 1 ? 'table' : 'tables'}. <Link className="btn quiet" to="/admin/tables/print" target="_blank">Print their cards</Link> now or later from Tables and codes.</p>}
        {error && <Notice kind="error">{error}</Notice>}
      </Panel>
      <div className="row"><button type="button" className="btn primary" onClick={onNext}>{n ? 'Continue' : 'Skip for now'}</button></div>
    </>
  )
}

/** The first run after sign-up: the details, the look, the words and photos, a menu and tables, then publish. */
export default function SetupWizard() {
  const { session, refresh } = useAuth()
  const { data: cafe, setData, error } = useApi<AdminCafe>('/api/admin/cafe')
  const [step, setStep] = useState(0)
  const [publishError, setPublishError] = useState('')
  const go = useNavigate()
  useEffect(() => { document.title = `Set up ${session?.cafe.name ?? 'your cafe'}` }, [session])
  useEffect(() => { window.scrollTo(0, 0) }, [step])
  const next = () => setStep(s => Math.min(STEPS.length - 1, s + 1))

  async function publish() {
    try {
      await api('/api/admin/cafe/publish', { body: {} })
      await api('/api/admin/setup/done', { body: {} })
      await refresh(); go('/admin')
    } catch (e) { setPublishError((e as ApiError).message) }
  }

  if (!session) return null
  return (
    <div className="app wizard" data-theme={session.cafe.theme}>
      <aside className="app-side">
        <div className="app-brand"><span className="app-cafe">{session.cafe.name}</span><span className="small">Setting up, step {step + 1} of {STEPS.length}</span></div>
        <nav aria-label="Setup steps"><ol className="steps">
          {STEPS.map((s, i) => (
            <li key={s}><button type="button" className={i === step ? 'active' : ''} aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}>{s}</button></li>
          ))}
        </ol></nav>
        <div className="app-user"><Link to="/admin">Finish later</Link></div>
      </aside>
      <main className="app-main" id="app-main">
        <h1 className="app-title">{STEPS[step]}</h1>
        {error && <Notice kind="error">{error}</Notice>}
        {cafe && step === 0 && (
          <>
            <p className="muted">Bookings use your opening hours, so set them first. All of this can change later.</p>
            <DetailsForm cafe={cafe} submitLabel="Save and continue" primary onSaved={c => { setData(c); next() }} />
          </>
        )}
        {cafe && step === 1 && (
          <>
            <p className="muted">Pick how your customer page looks. The preview is your real page with your choices. Nothing is public until the last step.</p>
            <LookEditor cafe={cafe} onChange={setData} />
            <div className="row"><button type="button" className="btn primary" onClick={next}>Continue</button></div>
          </>
        )}
        {cafe && step === 2 && (
          <>
            <p className="muted">We started you with photos from the library. Swap them for your own, or pick others from the library.</p>
            <PageContentForm cafe={cafe} submitLabel="Save and continue" primary onSaved={c => { setData(c); next() }} />
          </>
        )}
        {step === 3 && <MenuStep onNext={next} />}
        {step === 4 && <TablesStep onNext={next} />}
        {cafe && step === 5 && (
          <>
            <p className="muted">This is your page as customers will see it at {location.host}/c/{cafe.slug}. Publishing puts it live. You can change anything afterwards.</p>
            <PagePreview slug={cafe.slug} version={step} />
            {publishError && <Notice kind="error">{publishError}</Notice>}
            <div className="row"><button type="button" className="btn primary" onClick={publish}>Publish and open your dashboard</button></div>
          </>
        )}
      </main>
    </div>
  )
}
