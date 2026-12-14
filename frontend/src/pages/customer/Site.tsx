import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, ApiError, money } from '../../api'
import { useScrollScenes } from '../../motion/useScrollScenes'
import '../../motion/motion.css'
import { themeById } from '../../themes/themes'
import type { Cafe, MenuItem } from '../../types'
import { BookingForm, Hours, Photo } from './common'
import './site.css'

const STEPS = [
  ['Scan the code on your table', 'Your phone camera opens the menu. There is nothing to install.'],
  ['Send your order', 'It reaches the kitchen screen the moment you send it, with your table number.'],
  ['Pay at the table', 'Follow your order on your phone, and pay there when you are done.'],
]

export function useCafe(slug: string | undefined) {
  const [data, setData] = useState<{ cafe: Cafe; menu: MenuItem[] } | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!slug) return
    api<{ cafe: Cafe; menu: MenuItem[] }>(`/api/public/cafes/${slug}`).then(setData).catch((e: ApiError) => setError(e.message))
  }, [slug])
  return { data, error }
}

function Hero({ cafe }: { cafe: Cafe }) {
  const theme = themeById(cafe.theme)
  const photos = cafe.hero_photos
  const actions = (
    <div className="s-act">
      <a className="s-link" href="#menu">See the menu</a>
      <a className="s-btn" href="#visit">Book a table</a>
    </div>
  )
  if (theme.hero === 'stack') {
    return (
      <div className="s-hero hero-stack">
        {photos.length > 0 && (
          <div className="s-stack js-stack" aria-hidden="true"><div className="js-stack-in">
            {photos.slice(0, 3).map((p, i) => <div className="s-paper" key={i}><img src={p} alt="" /></div>)}
          </div></div>
        )}
        <div className="wrap">
          <h1 className="s-h1 s-giant"><span>{cafe.name}</span></h1>
          <div className="s-hero-foot"><p className="s-lede">{cafe.tagline}</p>{actions}</div>
        </div>
      </div>
    )
  }
  if (theme.hero === 'bleed') {
    return (
      <div className="s-hero hero-bleed">
        <div className="wrap">
          <h1 className="s-h1 s-giant">{cafe.name}</h1>
          <div className="s-hero-foot"><p className="s-lede">{cafe.tagline}</p>{actions}</div>
        </div>
        {photos[0] && <div className="s-bleed"><img src={photos[0]} alt={`At ${cafe.name}`} /></div>}
      </div>
    )
  }
  if (theme.hero === 'wide') {
    return (
      <div className="wrap s-hero hero-wide">
        <div className="s-hero-head">
          <h1 className="s-h1">{cafe.name}</h1>
          <div><p className="s-lede">{cafe.tagline}</p>{actions}</div>
        </div>
        {photos[0] && <div className="s-wide"><img src={photos[0]} alt={`At ${cafe.name}`} /></div>}
      </div>
    )
  }
  return (
    <div className="s-hero hero-split">
      <div className="wrap s-split">
        <div className="s-split-text">
          <h1 className="s-h1">{cafe.name}</h1>
          <p className="s-lede">{cafe.tagline}</p>
          {actions}
        </div>
        {photos[0] && <Photo src={photos[0]} alt={`At ${cafe.name}`} className="s-hero-photo" />}
      </div>
    </div>
  )
}

function Menu({ cafe, menu }: { cafe: Cafe; menu: MenuItem[] }) {
  const withPhoto = menu.filter(m => m.photo)
  const [shown, setShown] = useState(withPhoto[0]?.id)
  const groups = useMemo(() => {
    const out: [string, MenuItem[]][] = []
    for (const m of menu) {
      const g = out.find(([c]) => c === (m.category || 'Menu'))
      if (g) g[1].push(m); else out.push([m.category || 'Menu', [m]])
    }
    return out
  }, [menu])
  return (
    <section id="menu" className="s-section s-menu">
      <div className={`wrap ${withPhoto.length ? 's-menu-grid' : ''}`}>
        {withPhoto.length > 0 && (
          <div className="s-photo s-menu-photo"><div className="s-frame s-swap">
            {withPhoto.map(m => <img key={m.id} src={m.photo} alt={m.name} className={m.id === shown ? 'on' : ''} loading="lazy" />)}
          </div></div>
        )}
        <div>
          <h2 className="s-h2" data-reveal>Menu and prices</h2>
          {!menu.length && <p className="s-muted">The menu is being added. Check back soon.</p>}
          {groups.map(([cat, items]) => (
            <div className="s-menu-group" key={cat}>
              {groups.length > 1 && <h3 className="s-h3">{cat}</h3>}
              <ul className="s-menu-list">
                {items.map(m => (
                  <li key={m.id} onPointerEnter={() => m.photo && setShown(m.id)}>
                    <div className="s-item"><b>{m.name}</b>{m.description && <span>{m.description}</span>}</div>
                    <em>{money(m.price, cafe.currency)}</em>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

export default function Site() {
  const { slug } = useParams()
  const { data, error } = useCafe(slug)
  const root = useRef<HTMLDivElement>(null)
  const theme = data ? themeById(data.cafe.theme) : null
  useScrollScenes(root, !!theme?.motion, [data])

  useEffect(() => { if (data) document.title = data.cafe.name }, [data])

  if (error) return <main className="plain"><h1>{error}</h1><p><Link to="/">Go to Dopamine</Link></p></main>
  if (!data || !theme) return <main className="plain" aria-busy="true"><p>Loading…</p></main>
  const { cafe, menu } = data

  return (
    <div className="site" data-theme={cafe.theme} ref={root}>
      <a className="skip" href="#main">Skip to content</a>
      <div className="s-sheet">
        <header className="s-top-bar">
          <div className="wrap s-top">
            <a href="#main" className="s-mark">{cafe.name}</a>
            <nav aria-label="Main"><a href="#menu">Menu</a><a href="#order">How to order</a><a href="#visit">Book a table</a></nav>
          </div>
        </header>
        <main id="main">
          <Hero cafe={cafe} />
          <div className="s-tiles" aria-hidden="true" />

          <section id="order" className={`s-section s-order ${theme.motion ? 'js-pin' : ''}`} style={{ '--cards': STEPS.length } as React.CSSProperties}>
            <div className="wrap pin-in s-order-grid">
              <div>
                <h2 className="s-h2">Order from your table</h2>
                <p className="s-muted s-wide-text">{cafe.about || 'Every table has a code. Your order goes from your phone straight to the kitchen.'}</p>
                {theme.motion && <div className="progress" aria-hidden="true">{STEPS.map((_, i) => <i key={i}><b className="js-bar" /></i>)}</div>}
              </div>
              <ol className="cards s-steps">
                {STEPS.map(([t, p], i) => <li className="s-card js-card" key={t}><b>{i + 1}</b><div><h3>{t}</h3><p>{p}</p></div></li>)}
              </ol>
            </div>
          </section>

          <Menu cafe={cafe} menu={menu} />

          {cafe.story_title && (
            <section className={`s-section s-story ${theme.motion && cafe.story_photos.length > 2 ? 'js-gallery' : ''}`}>
              <div className="gallery-in">
                <div className="wrap s-story-head">
                  <h2 className="s-h2">{cafe.story_title}</h2>
                  <p className="s-muted">{cafe.story_text}</p>
                </div>
                {cafe.story_photos.length > 0 && (
                  <div className={`js-rail s-rail ${theme.motion ? '' : 'wrap'}`}>
                    {cafe.story_photos.map((p, i) => <Photo key={i} src={p} alt={`${cafe.story_title}, photo ${i + 1}`} className="js-frame" />)}
                  </div>
                )}
              </div>
            </section>
          )}

          <div className="s-tiles" aria-hidden="true" />
          <section id="visit" className="s-section s-visit">
            <div className="wrap s-visit-grid">
              <div>
                <h2 className="s-h2" data-reveal>Visit and opening hours</h2>
                {cafe.address && <p className="s-lede">{cafe.address}</p>}
                <Hours hours={cafe.hours} className="s-hours" />
                {(cafe.email || cafe.phone) && <p className="s-muted s-contact">{[cafe.phone, cafe.email].filter(Boolean).join(', ')}</p>}
              </div>
              <BookingForm cafe={cafe} />
            </div>
          </section>
        </main>
        <footer className="wrap s-foot">
          <p>{cafe.name}{cafe.address ? `, ${cafe.address}` : ''}</p>
          {cafe.photo_credits && <p className="s-muted s-credits">{cafe.photo_credits}</p>}
          <p className="s-muted">Runs on <Link to="/">Dopamine</Link></p>
        </footer>
      </div>
    </div>
  )
}
