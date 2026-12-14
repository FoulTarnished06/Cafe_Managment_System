import { Fragment, useState, type FormEvent } from 'react'
import { api, ApiError, money } from '../../api'
import { Notice, Panel } from '../../components/AppShell'
import PhotoInput from '../../components/PhotoInput'
import { fmtDay, useApi } from '../../hooks'
import type { AdminMenuItem, Diet, Ingredient, OptionGroup } from '../../types'

type Draft = Omit<AdminMenuItem, 'id' | 'cost'> & { id?: number }
const blank: Draft = { name: '', description: '', category: '', price: 0, photo: '', available: true, batch_baked: false, sort: 0, recipe: [], diet: '', allergens: [], options: [] }
export const DIETS: [Diet, string][] = [['veg', 'Vegetarian'], ['egg', 'Contains egg'], ['non-veg', 'Non-vegetarian'], ['', 'Not marked']]
export const ALLERGENS = ['milk', 'gluten', 'nuts', 'peanuts', 'egg', 'soy', 'sesame', 'mustard']

/** Choices guests make for a dish, such as size or milk, each with an extra price. One choice per group. */
function OptionsEditor({ value, onChange }: { value: OptionGroup[]; onChange: (v: OptionGroup[]) => void }) {
  const setGroup = (i: number, g: Partial<OptionGroup>) => onChange(value.map((x, k) => (k === i ? { ...x, ...g } : x)))
  return (
    <fieldset className="field" style={{ border: 0 }}>
      <legend className="label">Options guests choose</legend>
      <p className="hint">For example a Size group with Regular and Large (+40). Guests pick one choice in each group.</p>
      {value.map((g, i) => (
        <div className="opt-group" key={i}>
          <div className="row">
            <label className="sr-only" htmlFor={`og-${i}`}>Group name</label>
            <input id={`og-${i}`} className="btn" value={g.name} placeholder="Size" onChange={e => setGroup(i, { name: e.target.value })} />
            <label className="check"><input type="checkbox" checked={!!g.required} onChange={e => setGroup(i, { required: e.target.checked })} /> Must choose</label>
            <button type="button" className="btn quiet" onClick={() => onChange(value.filter((_, k) => k !== i))}>Remove group</button>
          </div>
          {g.choices.map((c, j) => (
            <div className="row" key={j}>
              <label className="sr-only" htmlFor={`oc-${i}-${j}`}>Choice</label>
              <input id={`oc-${i}-${j}`} className="btn" value={c.name} placeholder="Large" onChange={e => setGroup(i, { choices: g.choices.map((x, k) => (k === j ? { ...x, name: e.target.value } : x)) })} />
              <label className="sr-only" htmlFor={`op-${i}-${j}`}>Extra price</label>
              <input id={`op-${i}-${j}`} className="btn" type="number" min={0} step="any" style={{ width: 96 }} value={c.price} onChange={e => setGroup(i, { choices: g.choices.map((x, k) => (k === j ? { ...x, price: +e.target.value } : x)) })} />
              <button type="button" className="btn quiet" onClick={() => setGroup(i, { choices: g.choices.filter((_, k) => k !== j) })} disabled={g.choices.length === 1}>Remove</button>
            </div>
          ))}
          <button type="button" className="btn quiet" onClick={() => setGroup(i, { choices: [...g.choices, { name: '', price: 0 }] })}>Add a choice</button>
        </div>
      ))}
      <button type="button" className="btn" onClick={() => onChange([...value, { name: '', required: false, choices: [{ name: '', price: 0 }] }])}>Add an option group</button>
    </fieldset>
  )
}

function ItemForm({ draft, ingredients, onSaved, onCancel }: { draft: Draft; ingredients: Ingredient[]; onSaved: () => void; onCancel: () => void }) {
  const [d, setD] = useState<Draft>(draft)
  const [error, setError] = useState('')
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD(x => ({ ...x, [k]: v }))
  const cost = d.recipe.reduce((s, r) => s + r.quantity * (ingredients.find(g => g.id === r.ingredient_id)?.cost_per_unit || 0), 0)

  async function save(e: FormEvent) {
    e.preventDefault()
    try {
      const body = { ...d, recipe: d.recipe.filter(r => r.ingredient_id && r.quantity > 0).map(r => ({ ingredient_id: r.ingredient_id, quantity: r.quantity })) }
      await api(d.id ? `/api/admin/menu/${d.id}` : '/api/admin/menu', { method: d.id ? 'PUT' : 'POST', body })
      onSaved()
    } catch (err) { setError((err as ApiError).message) }
  }
  async function remove() {
    if (!d.id || !confirm(`Delete ${d.name} from the menu? Past orders keep their record.`)) return
    await api(`/api/admin/menu/${d.id}`, { method: 'DELETE' })
    onSaved()
  }

  return (
    <Panel title={d.id ? `Edit ${draft.name}` : 'New menu item'}>
      <form className="form-grid" onSubmit={save} style={{ gridTemplateColumns: '1fr' }}>
        <div className="form-grid">
          <div className="field"><label htmlFor="i-name">Name</label><input id="i-name" value={d.name} onChange={e => set('name', e.target.value)} required maxLength={120} /></div>
          <div className="field"><label htmlFor="i-cat">Section of the menu</label><input id="i-cat" value={d.category} onChange={e => set('category', e.target.value)} placeholder="Coffee, Food…" maxLength={60} /></div>
          <div className="field"><label htmlFor="i-price">Price</label><input id="i-price" type="number" min={0} step="any" value={d.price} onChange={e => set('price', +e.target.value)} required /></div>
          <div className="field"><label htmlFor="i-sort">Position</label><input id="i-sort" type="number" value={d.sort} onChange={e => set('sort', +e.target.value)} /><span className="hint">Lower numbers show first.</span></div>
        </div>
        <div className="field"><label htmlFor="i-desc">Short description</label><input id="i-desc" value={d.description} onChange={e => set('description', e.target.value)} maxLength={240} /></div>
        <PhotoInput id="i-photo" label="Photo" value={d.photo ? [d.photo] : []} onChange={v => set('photo', v[0] || '')} />
        <fieldset className="field" style={{ border: 0 }}>
          <legend className="label">Diet mark on the menu</legend>
          <div className="row">{DIETS.map(([v, l]) => (
            <label className="check" key={v || 'none'}><input type="radio" name="diet" checked={d.diet === v} onChange={() => set('diet', v)} /> {v && <i className={`diet ${v}`} aria-hidden="true" />}{l}</label>
          ))}</div>
        </fieldset>
        <OptionsEditor value={d.options} onChange={v => set('options', v)} />
        <fieldset className="field" style={{ border: 0 }}>
          <legend className="label">Allergens</legend>
          <div className="row">{ALLERGENS.map(a => (
            <label className="check" key={a}><input type="checkbox" checked={d.allergens.includes(a)} onChange={e => set('allergens', e.target.checked ? [...d.allergens, a] : d.allergens.filter(x => x !== a))} /> {a[0].toUpperCase() + a.slice(1)}</label>
          ))}</div>
        </fieldset>
        <div className="row">
          <label className="check"><input type="checkbox" checked={d.available} onChange={e => set('available', e.target.checked)} /> On the menu now</label>
          <label className="check"><input type="checkbox" checked={d.batch_baked} onChange={e => set('batch_baked', e.target.checked)} /> Baked or made ahead in batches</label>
        </div>
        <fieldset className="field" style={{ border: 0 }}>
          <legend className="label">Recipe, for one serving</legend>
          <p className="hint">Used to take stock out when a bill is paid, to cost the dish, and to plan orders. Costs {money(cost)} to make, so you keep {d.price ? Math.round((1 - cost / d.price) * 100) : 0}% of the price.</p>
          {d.recipe.map((r, i) => {
            const g = ingredients.find(x => x.id === r.ingredient_id)
            return (
              <div className="recipe-row" key={i}>
                <div className="field"><label htmlFor={`r-ing-${i}`} className="sr-only">Ingredient</label>
                  <select id={`r-ing-${i}`} value={r.ingredient_id} onChange={e => set('recipe', d.recipe.map((x, k) => k === i ? { ...x, ingredient_id: +e.target.value } : x))}>
                    <option value={0}>Pick an ingredient</option>
                    {ingredients.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                  </select></div>
                <div className="field"><label htmlFor={`r-q-${i}`} className="sr-only">Quantity</label>
                  <input id={`r-q-${i}`} type="number" min={0} step="any" value={r.quantity} onChange={e => set('recipe', d.recipe.map((x, k) => k === i ? { ...x, quantity: +e.target.value } : x))} aria-describedby={`r-u-${i}`} /></div>
                <span className="muted small" id={`r-u-${i}`}>{g?.unit}</span>
                <button type="button" className="btn quiet" onClick={() => set('recipe', d.recipe.filter((_, k) => k !== i))}>Remove</button>
              </div>
            )
          })}
          <button type="button" className="btn" onClick={() => set('recipe', [...d.recipe, { ingredient_id: 0, name: '', unit: '', quantity: 0 }])}>Add an ingredient</button>
          {!ingredients.length && <p className="hint">Add ingredients on the Stock page first.</p>}
        </fieldset>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="row">
          <button className="btn primary">Save item</button>
          <button type="button" className="btn quiet" onClick={onCancel}>Cancel</button>
          {d.id && <button type="button" className="btn quiet" onClick={remove}>Delete item</button>}
        </div>
      </form>
    </Panel>
  )
}

export function MenuPage() {
  const menu = useApi<AdminMenuItem[]>('/api/admin/menu')
  const ings = useApi<Ingredient[]>('/api/admin/ingredients')
  const [editing, setEditing] = useState<Draft | null>(null)
  const items = menu.data || []
  return (
    <div className="grid-2">
      <Panel title="Your menu" actions={<button className="btn primary" onClick={() => setEditing({ ...blank, sort: items.length })}>Add an item</button>}>
        {menu.error && <Notice kind="error">{menu.error}</Notice>}
        {menu.data && !items.length && <p className="empty">No items yet. Add your first dish or drink.</p>}
        {!!items.length && <div className="table-wrap"><table>
          <thead><tr><th>Item</th><th>Section</th><th className="num">Price</th><th className="num">Kept</th><th /></tr></thead>
          <tbody>{items.map(i => (
            <tr key={i.id}>
              <td>{i.diet && <i className={`diet ${i.diet}`} title={DIETS.find(([v]) => v === i.diet)?.[1]} />} {i.name}{!i.available && <span className="muted small">, off the menu</span>}</td><td>{i.category}</td>
              <td className="num">{money(i.price)}</td><td className="num">{i.price ? Math.round((1 - i.cost / i.price) * 100) : 0}%</td>
              <td><button className="btn quiet" onClick={() => setEditing(i)} aria-label={`Edit ${i.name}`}>Edit</button></td>
            </tr>))}</tbody>
        </table></div>}
      </Panel>
      {editing && <ItemForm key={editing.id ?? 'new'} draft={editing} ingredients={ings.data || []} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); menu.reload() }} />}
    </div>
  )
}

const UNITS = { g: 'grams', ml: 'millilitres', pcs: 'pieces' }

function IngredientForm({ g, onDone }: { g?: Ingredient; onDone: () => void }) {
  const [error, setError] = useState('')
  const sups = useApi<{ id: number; name: string }[]>('/api/admin/suppliers')
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const body = {
      name: f.get('name'), unit: f.get('unit'), stock: +(f.get('stock') || 0), reorder_level: +(f.get('reorder') || 0),
      cost_per_unit: +(f.get('cost') || 0), shelf_life_days: +(f.get('life') || 1), batch_expires: f.get('expires') || null,
      supplier_id: f.get('supplier') ? +(f.get('supplier') as string) : null,
    }
    try { await api(g ? `/api/admin/ingredients/${g.id}` : '/api/admin/ingredients', { method: g ? 'PUT' : 'POST', body }); onDone() }
    catch (err) { setError((err as ApiError).message) }
  }
  const p = g ? `g${g.id}-` : 'new-'
  return (
    <form onSubmit={save} className="form-grid">
      <div className="field"><label htmlFor={p + 'name'}>Name</label><input id={p + 'name'} name="name" defaultValue={g?.name} required /></div>
      <div className="field"><label htmlFor={p + 'unit'}>Counted in</label><select id={p + 'unit'} name="unit" defaultValue={g?.unit || 'g'}>{Object.entries(UNITS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      <div className="field"><label htmlFor={p + 'stock'}>In stock</label><input id={p + 'stock'} name="stock" type="number" step="any" min={0} defaultValue={g?.stock ?? 0} /></div>
      <div className="field"><label htmlFor={p + 'reorder'}>Reorder below</label><input id={p + 'reorder'} name="reorder" type="number" step="any" min={0} defaultValue={g?.reorder_level ?? 0} /></div>
      <div className="field"><label htmlFor={p + 'cost'}>Cost per unit</label><input id={p + 'cost'} name="cost" type="number" step="any" min={0} defaultValue={g?.cost_per_unit ?? 0} /></div>
      <div className="field"><label htmlFor={p + 'life'}>Keeps for (days)</label><input id={p + 'life'} name="life" type="number" min={1} defaultValue={g?.shelf_life_days ?? 7} /></div>
      <div className="field"><label htmlFor={p + 'sup'}>Supplier</label><select id={p + 'sup'} name="supplier" defaultValue={g?.supplier_id ?? ''}><option value="">None</option>{(sups.data || []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      <div className="field"><label htmlFor={p + 'expires'}>Current batch use-by</label><input id={p + 'expires'} name="expires" type="date" defaultValue={g?.batch_expires ?? ''} /></div>
      <div className="row" style={{ alignSelf: 'end' }}><button className="btn primary">{g ? 'Save' : 'Add ingredient'}</button></div>
      {error && <Notice kind="error">{error}</Notice>}
    </form>
  )
}

export function StockPage() {
  const { data, error, reload } = useApi<Ingredient[]>('/api/admin/ingredients')
  const [open, setOpen] = useState<number | 'new' | null>(null)
  const [restock, setRestock] = useState<Record<number, string>>({})
  async function doRestock(g: Ingredient) {
    const q = Number(restock[g.id])
    if (!q) return
    await api(`/api/admin/ingredients/${g.id}/restock`, { body: { quantity: q } })
    setRestock(r => ({ ...r, [g.id]: '' }))
    reload()
  }
  return (
    <>
      <Panel title="Ingredients" actions={<button className="btn primary" onClick={() => setOpen(open === 'new' ? null : 'new')}>Add an ingredient</button>}>
        <p className="muted small">Stock goes down by each dish's recipe when its bill is paid. Restocking starts a fresh use-by date.</p>
        {open === 'new' && <IngredientForm onDone={() => { setOpen(null); reload() }} />}
        {error && <Notice kind="error">{error}</Notice>}
        {data && !data.length && <p className="empty">No ingredients yet.</p>}
        {!!data?.length && <div className="table-wrap"><table>
          <thead><tr><th>Ingredient</th><th className="num">In stock</th><th className="num">Reorder below</th><th className="num">Cost</th><th>Use by</th><th>Restock</th><th /></tr></thead>
          <tbody>{data.map(g => (
            <Fragment key={g.id}>
              <tr>
                <td>{g.name} {g.low && <span className="tag warn">Low</span>}</td>
                <td className="num">{g.unit === 'pcs' ? Math.round(g.stock) : g.stock} {g.unit}</td><td className="num">{g.reorder_level} {g.unit}</td>
                <td className="num">{money(g.cost_per_unit * (g.unit === 'pcs' ? 1 : 1000))}/{g.unit === 'pcs' ? 'pc' : g.unit === 'g' ? 'kg' : 'L'}</td>
                <td>{g.batch_expires ? fmtDay(g.batch_expires) : ''}</td>
                <td><div className="row">
                  <label className="sr-only" htmlFor={`rs${g.id}`}>Amount of {g.name} to add</label>
                  <input id={`rs${g.id}`} className="btn" style={{ width: 96 }} type="number" min={0} placeholder={g.unit} value={restock[g.id] || ''} onChange={e => setRestock(r => ({ ...r, [g.id]: e.target.value }))} />
                  <button className="btn" onClick={() => doRestock(g)}>Add</button></div></td>
                <td><button className="btn quiet" onClick={() => setOpen(open === g.id ? null : g.id)} aria-label={`${open === g.id ? 'Close' : 'Edit'} ${g.name}`}>{open === g.id ? 'Close' : 'Edit'}</button></td>
              </tr>
              {open === g.id && <tr><td colSpan={7}><IngredientForm g={g} onDone={() => { setOpen(null); reload() }} /></td></tr>}
            </Fragment>
          ))}</tbody>
        </table></div>}
      </Panel>
    </>
  )
}
