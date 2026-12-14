import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../api'
import type { LibraryPhoto } from '../types'

interface Library { categories: { id: string; name: string }[]; photos: LibraryPhoto[] }
let libraryLoad: Promise<Library> | null = null
/** The bundled photo library: freely licensed photographs, credited on the page automatically. */
export function loadLibrary(): Promise<Library> {
  libraryLoad ??= fetch('/library/library.json').then(r => r.json())
  return libraryLoad
}

async function upload(file: File): Promise<string> {
  const form = new FormData()
  form.append('file', file)
  return (await api<{ url: string }>('/api/admin/uploads', { form })).url
}

/** A dialog of library photos, filtered by group. Picks up to `room` photos and hands them back. */
function LibraryDialog({ open, room, taken, onClose, onPick }: {
  open: boolean; room: number; taken: string[]; onClose: () => void; onPick: (srcs: string[]) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [lib, setLib] = useState<Library | null>(null)
  const [cat, setCat] = useState('all')
  const [chosen, setChosen] = useState<string[]>([])
  useEffect(() => { if (open) { loadLibrary().then(setLib); setChosen([]) } }, [open])
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  const shown = (lib?.photos || []).filter(p => cat === 'all' || p.category === cat)
  const toggle = (src: string) => setChosen(c => c.includes(src) ? c.filter(x => x !== src) : room === 1 ? [src] : c.length < room ? [...c, src] : c)
  return (
    <dialog ref={ref} className="lib" onClose={onClose} aria-labelledby="lib-title">
      <header className="lib-head">
        <h2 id="lib-title">Photo library</h2>
        <p className="muted small">Free to use. Your page credits the photographers in its footer. You can pick {room === 1 ? 'one photo' : `up to ${room}`}.</p>
        <div className="lib-cats" role="group" aria-label="Show">
          {[{ id: 'all', name: 'All' }, ...(lib?.categories || [])].map(c => (
            <button key={c.id} type="button" className="btn" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>
          ))}
        </div>
      </header>
      <div className="lib-grid">
        {!lib && <p className="muted">Loading the library…</p>}
        {shown.map(p => {
          const on = chosen.includes(p.src)
          const used = taken.includes(p.src)
          return (
            <button key={p.id} type="button" className="lib-ph" aria-pressed={on} disabled={used} onClick={() => toggle(p.src)}>
              <img src={p.thumb} alt={p.alt} loading="lazy" />
              {on && <span className="lib-n">{chosen.indexOf(p.src) + 1}</span>}
              {used && <span className="lib-used">On your page</span>}
            </button>
          )
        })}
      </div>
      <footer className="lib-foot">
        <span className="muted small">{chosen.length ? `${chosen.length} chosen` : 'Nothing chosen yet'}</span>
        <button type="button" className="btn quiet" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" disabled={!chosen.length} onClick={() => { onPick(chosen); onClose() }}>Use {chosen.length > 1 ? 'these photos' : 'this photo'}</button>
      </footer>
    </dialog>
  )
}

/** Up to `max` photos: uploaded, or chosen from the library. The first one leads. */
export default function PhotoInput({ id, label, value, onChange, max = 1, hint }: {
  id: string; label: string; value: string[]; onChange: (v: string[]) => void; max?: number; hint?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [browsing, setBrowsing] = useState(false)
  async function pick(files: FileList | null) {
    if (!files?.length) return
    setBusy(true); setError('')
    try {
      const urls: string[] = []
      for (const f of Array.from(files).slice(0, max - value.length)) urls.push(await upload(f))
      onChange([...value, ...urls].slice(0, max))
    } catch (e) { setError((e as ApiError).message) } finally { setBusy(false) }
  }
  const room = max === 1 ? 1 : max - value.length
  return (
    <div className="field">
      <span className="label" id={`${id}-label`}>{label}</span>
      <div className="photo-pick">
        {value.map((src, i) => (
          <div className="ph" key={src + i}>
            <img src={src} alt={`${label}, photo ${i + 1}`} />
            <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(value.filter((_, k) => k !== i))}>×</button>
            {i > 0 && <button type="button" className="ph-first" onClick={() => onChange([src, ...value.filter((_, k) => k !== i)])}>Put first</button>}
          </div>
        ))}
        {(value.length < max || max === 1) && (
          <div className="photo-add">
            <button type="button" className="btn" onClick={() => setBrowsing(true)}>{max === 1 && value.length ? 'Swap for a library photo' : 'Choose from the library'}</button>
            {value.length < max && (
              <label className="btn quiet" htmlFor={id}>{busy ? 'Uploading…' : 'Upload your own'}
                <input id={id} type="file" accept="image/jpeg,image/png,image/webp" multiple={max > 1} hidden onChange={e => pick(e.currentTarget.files)} aria-labelledby={`${id}-label`} />
              </label>
            )}
          </div>
        )}
      </div>
      {hint && <span className="hint">{hint}</span>}
      {error && <span className="hint" role="alert">{error}</span>}
      <LibraryDialog open={browsing} room={room} taken={max === 1 ? [] : value} onClose={() => setBrowsing(false)}
        onPick={srcs => onChange(max === 1 ? srcs.slice(0, 1) : [...value, ...srcs].slice(0, max))} />
    </div>
  )
}
