import { useState } from 'react'
import { api, ApiError } from '../api'

async function upload(file: File): Promise<string> {
  const form = new FormData()
  form.append('file', file)
  return (await api<{ url: string }>('/api/admin/uploads', { form })).url
}

/** Upload and arrange up to `max` photos. Shows each with a button to remove it. */
export default function PhotoInput({ id, label, value, onChange, max = 1, hint }: {
  id: string; label: string; value: string[]; onChange: (v: string[]) => void; max?: number; hint?: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function pick(files: FileList | null) {
    if (!files?.length) return
    setBusy(true); setError('')
    try {
      const urls: string[] = []
      for (const f of Array.from(files).slice(0, max - value.length)) urls.push(await upload(f))
      onChange([...value, ...urls].slice(0, max))
    } catch (e) { setError((e as ApiError).message) } finally { setBusy(false) }
  }
  return (
    <div className="field">
      <span className="label" id={`${id}-label`}>{label}</span>
      <div className="photo-pick">
        {value.map((src, i) => (
          <div className="ph" key={src + i}>
            <img src={src} alt={`${label} ${i + 1}`} />
            <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(value.filter((_, k) => k !== i))}>×</button>
          </div>
        ))}
        {value.length < max && (
          <label className="btn" htmlFor={id}>{busy ? 'Uploading…' : value.length ? 'Add another photo' : 'Upload a photo'}
            <input id={id} type="file" accept="image/jpeg,image/png,image/webp" multiple={max > 1} hidden onChange={e => pick(e.currentTarget.files)} aria-labelledby={`${id}-label`} />
          </label>
        )}
      </div>
      {hint && <span className="hint">{hint}</span>}
      {error && <span className="hint" role="alert">{error}</span>}
    </div>
  )
}
