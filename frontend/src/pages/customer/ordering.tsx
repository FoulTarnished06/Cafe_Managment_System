import { useEffect, useRef, useState } from 'react'
import { money } from '../../api'
import type { Cafe, MenuItem } from '../../types'
import './layouts.css'

/** One line in a guest's order: a dish, the choices made for it, and how many. */
export interface CartLine { item_id: number; options: string[]; quantity: number }

export const cartKey = (id: number, options: string[]) => `${id}|${options.join('|')}`
export const lineLabel = (name: string | undefined, options: string[]) => (options.length ? `${name} (${options.join(', ')})` : name || '')

/** A dish's price with the chosen options' extras. */
export function priceWith(item: MenuItem | undefined, options: string[]): number {
  if (!item) return 0
  let p = item.price
  for (const g of item.options || []) for (const c of g.choices) if (options.includes(c.name)) p += c.price || 0
  return p
}

/** Choose a dish's options before it goes in the order: one choice per group, required groups first. */
export function OptionPicker({ item, cafe, onAdd, onClose }: { item: MenuItem; cafe: Cafe; onAdd: (options: string[]) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [picked, setPicked] = useState<Record<string, string>>(() =>
    Object.fromEntries((item.options || []).filter(g => g.required).map(g => [g.name, g.choices[0].name])))
  useEffect(() => { ref.current?.showModal() }, [])
  const options = (item.options || []).flatMap(g => (picked[g.name] ? [picked[g.name]] : []))
  return (
    <dialog ref={ref} className="s-sheet-dialog t-picker" aria-labelledby="pick-h" onClose={onClose} onClick={e => { if (e.target === ref.current) onClose() }}>
      <form className="s-sheet-in" method="dialog" onSubmit={e => { e.preventDefault(); onAdd(options) }}>
        <header><h2 id="pick-h" className="s-h3">{item.name}</h2><button type="button" className="s-link" onClick={onClose}>Close</button></header>
        {(item.options || []).map(g => (
          <fieldset key={g.name} className="t-methods">
            <legend>{g.name}{g.required ? '' : ' (optional)'}</legend>
            {!g.required && <label><input type="radio" name={g.name} checked={!picked[g.name]} onChange={() => setPicked(p => { const n = { ...p }; delete n[g.name]; return n })} /> None</label>}
            {g.choices.map(ch => (
              <label key={ch.name}><input type="radio" name={g.name} checked={picked[g.name] === ch.name} onChange={() => setPicked(p => ({ ...p, [g.name]: ch.name }))} />
                {ch.name}{ch.price ? <span className="s-muted">+{money(ch.price, cafe.currency)}</span> : null}</label>
            ))}
          </fieldset>
        ))}
        <button className="s-btn">Add for {money(priceWith(item, options), cafe.currency)}</button>
      </form>
    </dialog>
  )
}
