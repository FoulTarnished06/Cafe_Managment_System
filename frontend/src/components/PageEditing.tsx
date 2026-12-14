import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../api'
import { useAuth } from '../auth'
import { SECTION_NAMES } from '../themes/layouts'
import type { AdminCafe, LayoutId, SectionId } from '../types'
import { Notice } from './AppShell'

const PAGE_KEYS = ['tagline', 'about', 'story_title', 'story_text', 'hero_photos', 'story_photos', 'photo_credits', 'theme', 'layout', 'sections'] as const

/** Saves the page settings as a draft. The live page doesn't change until they are published. */
export function savePageDraft(c: AdminCafe): Promise<AdminCafe> {
  const body = Object.fromEntries(PAGE_KEYS.map(k => [k, c[k]]))
  return api<AdminCafe>('/api/admin/cafe/page', { method: 'PUT', body })
}

/** Says whether the page has unpublished changes, with Publish as the screen's main action. */
export function DraftBar({ cafe, onChange }: { cafe: AdminCafe; onChange: (c: AdminCafe) => void }) {
  const { refresh } = useAuth()
  const [error, setError] = useState('')
  async function run(path: string) {
    try { onChange(await api<AdminCafe>(path, { body: {} })); await refresh(); setError('') }
    catch (e) { setError((e as ApiError).message) }
  }
  return (
    <div className={`draft-bar ${cafe.has_draft ? 'pending' : ''}`} role="status">
      {cafe.has_draft
        ? <p><b>Your page has changes that aren't live yet.</b> Customers still see the last published version.</p>
        : <p>Your page is up to date. Changes you make here wait until you publish them.</p>}
      <div className="row">
        <a className="btn quiet" href={`/c/${cafe.slug}${cafe.has_draft ? '?preview=1' : ''}`} target="_blank" rel="noreferrer">{cafe.has_draft ? 'Open the preview' : 'Open your page'}</a>
        {cafe.has_draft && <button type="button" className="btn quiet" onClick={() => run('/api/admin/cafe/discard')}>Discard changes</button>}
        {cafe.has_draft && <button type="button" className="btn primary" onClick={() => run('/api/admin/cafe/publish')}>Publish changes</button>}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
    </div>
  )
}

/** The real customer page with the draft applied, shrunk to fit. Reloads when `version` changes. */
export function PagePreview({ slug, version, phone = false }: { slug: string; version: number; phone?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [boxWidth, setBoxWidth] = useState(640)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setBoxWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // A computer preview is at least 1280 wide, shrunk to fit, or as wide as the box when the box is wider.
  const width = phone ? 390 : Math.max(1280, boxWidth)
  const height = phone ? 760 : 820
  const scale = Math.min(1, boxWidth / width)
  return (
    <div className={`preview ${phone ? 'phone' : ''}`} ref={box} style={{ height: height * scale }}>
      <iframe title="Preview of your customer page" src={`/c/${slug}?preview=1&v=${version}`} tabIndex={-1}
        style={{ width, height, transform: `scale(${scale})` }} />
    </div>
  )
}

/** A schematic of a layout, drawn with the cafe's own lead photo. */
export function LayoutSample({ layout, photo }: { layout: LayoutId; photo?: string }) {
  const img = photo ? <img src={photo} alt="" /> : <span className="ls-img" />
  return (
    <div className={`ls ls-${layout}`} aria-hidden="true">
      {layout === 'photo-first' && <><div className="ls-photo">{img}</div><i className="ls-h" /><i /><i className="short" /></>}
      {layout === 'menu-first' && <><i className="ls-h" /><div className="ls-cards"><span>{img}</span><span>{img}</span><span>{img}</span></div><i /><i className="short" /></>}
      {layout === 'magazine' && <><div className="ls-photo tall">{img}</div><i className="ls-h" /><div className="ls-two"><span>{img}</span><span><i /><i /><i className="short" /></span></div></>}
      {layout === 'split' && <div className="ls-two whole"><span>{img}</span><span><i className="ls-h" /><i /><i /><i className="short" /><i /><i className="short" /></span></div>}
      {layout === 'one-screen' && <div className="ls-two whole"><span>{img}</span><span><i className="ls-h" /><i className="short" /><i className="short" /><b /></span></div>}
      {layout === 'gallery' && <><i className="ls-h" /><div className="ls-wall"><span>{img}</span><span>{img}</span><span>{img}</span><span>{img}</span><span>{img}</span></div></>}
      {layout === 'booking-first' && <div className="ls-two whole"><span><i className="ls-h" /><div className="ls-photo">{img}</div><i className="short" /></span><span className="ls-form"><i /><i /><i /><b /></span></div>}
      {layout === 'story-first' && <><i className="ls-h" /><i /><div className="ls-two"><span>{img}</span><span><i /><i /><i className="short" /></span></div><div className="ls-two"><span><i /><i className="short" /></span><span>{img}</span></div></>}
      {layout === 'broadsheet' && <><i className="ls-h" style={{ width: '100%' }} /><div className="ls-cols"><span><i /><i /><i /><i className="short" /><i /></span><span>{img}<i /><i className="short" /></span><span><i /><i className="short" /><b /></span></div></>}
    </div>
  )
}

/** Which sections show, and in what order. */
export function SectionPicker({ value, onChange, disabled }: { value: SectionId[]; onChange: (v: SectionId[]) => void; disabled?: boolean }) {
  const all = Object.keys(SECTION_NAMES) as SectionId[]
  const rows = [...value, ...all.filter(s => !value.includes(s))]
  const move = (s: SectionId, d: number) => {
    const i = value.indexOf(s), j = i + d
    if (i < 0 || j < 0 || j >= value.length) return
    const next = [...value]; [next[i], next[j]] = [next[j], next[i]]; onChange(next)
  }
  return (
    <ol className="sections">
      {rows.map(s => {
        const on = value.includes(s)
        const i = value.indexOf(s)
        return (
          <li key={s} className={on ? '' : 'off'}>
            <label className="check"><input type="checkbox" checked={on} disabled={disabled || (on && value.length === 1)}
              onChange={e => onChange(e.target.checked ? [...value, s] : value.filter(x => x !== s))} /> {SECTION_NAMES[s]}</label>
            {on && <span className="row">
              <button type="button" className="btn quiet" disabled={disabled || i === 0} onClick={() => move(s, -1)} aria-label={`Move ${SECTION_NAMES[s]} up`}>Up</button>
              <button type="button" className="btn quiet" disabled={disabled || i === value.length - 1} onClick={() => move(s, 1)} aria-label={`Move ${SECTION_NAMES[s]} down`}>Down</button>
            </span>}
          </li>
        )
      })}
    </ol>
  )
}
