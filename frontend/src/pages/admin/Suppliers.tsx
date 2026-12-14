import { useState, type FormEvent } from 'react'
import { api, ApiError, money } from '../../api'
import { Notice, Panel } from '../../components/AppShell'
import { fmtDay, useApi } from '../../hooks'

interface Supplier { id: number; name: string; phone: string; email: string; notes: string }
interface POLine { ingredient_id: number; name: string; unit: string; quantity: number; cost: number }
interface PO { id: number; supplier_id: number | null; supplier: string | null; supplier_phone: string; status: string; lines: POLine[]; total: number; created_at: string }
interface Count { id: number; at: string; name: string; unit: string; expected: number; counted: number; difference: number; value: number; by: string }

const STATUS: Record<string, string> = { draft: 'Draft', sent: 'Sent', received: 'Received', cancelled: 'Cancelled' }

/** The text of an order, to paste into a message or email to the supplier. */
const orderText = (p: PO, cafe: string) => `Order from ${cafe}:\n${p.lines.map(l => `- ${l.quantity} ${l.unit} ${l.name}`).join('\n')}\nThank you.`

export function SuppliersPage() {
  const sups = useApi<Supplier[]>('/api/admin/suppliers')
  const pos = useApi<PO[]>('/api/admin/purchase-orders')
  const counts = useApi<Count[]>('/api/admin/stock-counts')
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [copied, setCopied] = useState<number | null>(null)
  const fail = (e: unknown) => setMsg({ kind: 'error', text: (e as ApiError).message })

  async function draft() {
    try { const made = await api<PO[]>('/api/admin/purchase-orders/from-reorders', { body: {} }); setMsg({ kind: 'ok', text: `Drafted ${made.length} ${made.length === 1 ? 'order' : 'orders'} from today's reorder list. Check the amounts, then send.` }); pos.reload() }
    catch (e) { fail(e) }
  }
  async function status(p: PO, s: string) {
    try { await api(`/api/admin/purchase-orders/${p.id}/status`, { body: { status: s } }); pos.reload(); if (s === 'received') setMsg({ kind: 'ok', text: `Received. ${p.lines.length} ${p.lines.length === 1 ? 'ingredient is' : 'ingredients are'} back in stock with fresh use-by dates.` }) }
    catch (e) { fail(e) }
  }
  async function setSupplier(p: PO, supplier_id: number) {
    try { await api(`/api/admin/purchase-orders/${p.id}`, { method: 'PUT', body: { supplier_id, lines: p.lines.map(l => ({ ingredient_id: l.ingredient_id, quantity: l.quantity })) } }); pos.reload() }
    catch (e) { fail(e) }
  }
  async function setQty(p: PO, id: number, quantity: number) {
    if (!(quantity > 0)) return
    try { await api(`/api/admin/purchase-orders/${p.id}`, { method: 'PUT', body: { supplier_id: p.supplier_id, lines: p.lines.map(l => ({ ingredient_id: l.ingredient_id, quantity: l.ingredient_id === id ? quantity : l.quantity })) } }); pos.reload() }
    catch (e) { fail(e) }
  }
  async function addSupplier(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget  // the event lets go of the form once the request is awaited
    const f = new FormData(form)
    try { await api('/api/admin/suppliers', { body: { name: f.get('name'), phone: f.get('phone'), email: f.get('email') } }); form.reset(); sups.reload() }
    catch (err) { fail(err) }
  }

  return (
    <>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Panel title="Purchase orders" actions={<button className="btn primary" onClick={draft}>Draft orders from today's reorder list</button>}>
        <p className="muted small">Drafts group ingredients by supplier. Send the order text to your supplier yourself, then mark it received when it arrives: that puts it in stock.</p>
        {!pos.data?.length && <p className="empty">No purchase orders in the last 60 days.</p>}
        <div className="po-list">{(pos.data || []).map(p => (
          <article className="po" key={p.id}>
            <header className="row" style={{ justifyContent: 'space-between' }}>
              <b>{p.supplier || 'No supplier yet'}</b>
              <span className="row"><span className="tag">{STATUS[p.status]}</span><span className="muted small">{fmtDay(p.created_at)}</span></span>
            </header>
            {p.status === 'draft' && (
              <label className="row small">Supplier
                <select className="btn" value={p.supplier_id ?? ''} onChange={e => setSupplier(p, +e.target.value)}>
                  <option value="" disabled>Pick one</option>{(sups.data || []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select></label>
            )}
            <table><tbody>{p.lines.map(l => (
              <tr key={l.ingredient_id}><td>{l.name}</td>
                <td className="num">{p.status === 'draft'
                  ? <><label className="sr-only" htmlFor={`q${p.id}-${l.ingredient_id}`}>Quantity of {l.name}</label><input id={`q${p.id}-${l.ingredient_id}`} className="btn" type="number" min={0} step="any" style={{ width: 100 }} defaultValue={l.quantity} onBlur={e => setQty(p, l.ingredient_id, +e.target.value)} /> {l.unit}</>
                  : `${l.quantity} ${l.unit}`}</td>
                <td className="num">{money(l.cost)}</td></tr>
            ))}</tbody></table>
            <p className="row" style={{ justifyContent: 'space-between' }}><b>{money(p.total)}</b>
              <span className="row">
                {(p.status === 'draft' || p.status === 'sent') && <button className="btn quiet" onClick={() => { navigator.clipboard?.writeText(orderText(p, document.title.split('·').pop()?.trim() || '')); setCopied(p.id) }}>{copied === p.id ? 'Copied' : 'Copy order text'}</button>}
                {p.status === 'draft' && <button className="btn" onClick={() => status(p, 'sent')}>Mark sent</button>}
                {(p.status === 'draft' || p.status === 'sent') && <button className="btn" onClick={() => status(p, 'received')}>Mark received</button>}
                {(p.status === 'draft' || p.status === 'sent') && <button className="btn quiet" onClick={() => status(p, 'cancelled')}>Cancel</button>}
              </span></p>
          </article>
        ))}</div>
      </Panel>
      <div className="grid-2">
        <Panel title="Suppliers">
          <ul className="pairs">{(sups.data || []).map(s => <li key={s.id}><b>{s.name}</b><br /><span className="muted small">{[s.phone, s.email].filter(Boolean).join(', ')}</span></li>)}</ul>
          <form className="form-grid" onSubmit={addSupplier}>
            <div className="field"><label htmlFor="s-name">Name</label><input id="s-name" name="name" required /></div>
            <div className="field"><label htmlFor="s-phone">Phone</label><input id="s-phone" name="phone" /></div>
            <div className="field"><label htmlFor="s-email">Email</label><input id="s-email" name="email" type="email" /></div>
            <div className="row" style={{ alignSelf: 'end' }}><button className="btn">Add supplier</button></div>
          </form>
          <p className="muted small">Set each ingredient's supplier on the Stock page, so drafts go to the right place.</p>
        </Panel>
        <Panel title="Stock counts">
          {!counts.data?.length && <p className="empty">No counts yet. Staff count stock from their screen.</p>}
          {!!counts.data?.length && <div className="table-wrap"><table>
            <thead><tr><th>When</th><th>What</th><th className="num">Difference</th><th className="num">Value</th><th>By</th></tr></thead>
            <tbody>{counts.data.slice(0, 20).map(c => (
              <tr key={c.id}><td>{fmtDay(c.at)}</td><td>{c.name}</td><td className="num">{c.difference > 0 ? '+' : ''}{c.difference} {c.unit}</td>
                <td className="num">{c.value < 0 ? <span className="tag warn">{money(c.value)}</span> : money(c.value)}</td><td>{c.by}</td></tr>
            ))}</tbody>
          </table></div>}
        </Panel>
      </div>
    </>
  )
}
