import QRCode from 'qrcode'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api, ApiError, money } from '../../api'
import { useScrollScenes } from '../../motion/useScrollScenes'
import '../../motion/motion.css'
import { themeById, type Theme } from '../../themes/themes'
import type { Cafe, MenuItem, SectionId } from '../../types'
import { BookingForm, Hours, ItemText, Photo, todayLine } from './common'
import { GuestLink } from './account'
import './site.css'
import './layouts.css'
import './styles-v2.css'

const STEPS = [
  ['Scan the code on your table', 'Your phone camera opens the menu. There is nothing to install.'],
  ['Send your order', 'It reaches the kitchen screen the moment you send it, with your table number.'],
  ['Pay at the table', 'Follow your order on your phone, and pay there when you are done.'],
]

type Page = { cafe: Cafe; menu: MenuItem[] }

/** The live page, or with ?preview=1 and an admin login, the page with the unpublished draft applied. */
export function useCafe(slug: string | undefined, preview = false) {
  const [data, setData] = useState<Page | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!slug) return
    const path = preview ? '/api/admin/cafe/preview' : `/api/public/cafes/${slug}`
    api<Page>(path).then(setData).catch((e: ApiError) => {
      if (preview) api<Page>(`/api/public/cafes/${slug}`).then(setData).catch((e2: ApiError) => setError(e2.message))
      else setError(e.message)
    })
  }, [slug, preview])
  return { data, error }
}

const groupMenu = (menu: MenuItem[]) => {
  const out: [string, MenuItem[]][] = []
  for (const m of menu) {
    const g = out.find(([c]) => c === (m.category || 'Menu'))
    if (g) g[1].push(m); else out.push([m.category || 'Menu', [m]])
  }
  return out
}

function Actions({ cafe }: { cafe: Cafe }) {
  const shows = (s: SectionId) => cafe.sections.includes(s)
  return (
    <div className="s-act">
      {shows('menu') && <a className="s-link" href="#menu">See the menu</a>}
      {shows('visit') ? <a className="s-btn" href="#visit">Book a table</a> : shows('menu') ? null : <a className="s-btn" href="#order">How to order</a>}
    </div>
  )
}

// ---------- Tops of the page ----------

/** Photo first: the hero each style was drawn with. */
function StyleHero({ cafe, theme, menu }: { cafe: Cafe; theme: Theme; menu: MenuItem[] }) {
  const photos = cafe.hero_photos
  if (theme.hero === 'bento') {
    const dish = menu.find(m => m.photo)
    return (
      <div className="wrap s-hero hero-bento">
        <div className="bento-grid">
          <div className="b-tile b-name"><h1 className="s-h1">{cafe.name}</h1><p className="s-lede">{cafe.tagline}</p><Actions cafe={cafe} /></div>
          <div className="b-tile b-photo">{photos[0] && <img src={photos[0]} alt={`At ${cafe.name}`} />}</div>
          <div className="b-tile b-hours"><b>Today</b><span>{todayLine(cafe).replace('Open today ', '') || 'See our hours'}</span></div>
          <div className="b-tile b-where"><b>Where</b><span>{cafe.address || 'Address coming soon'}</span></div>
          {photos[1] && <div className="b-tile b-photo2"><img src={photos[1]} alt={`At ${cafe.name}, photo 2`} /></div>}
          {dish && <div className="b-tile b-dish"><img src={dish.photo} alt={dish.name} /><div><span>{dish.name}</span><span>{money(dish.price, cafe.currency)}</span></div></div>}
        </div>
      </div>
    )
  }
  if (theme.hero === 'stack' && photos.length) {
    return (
      <div className="s-hero hero-stack">
        <div className="s-stack js-stack" aria-hidden="true"><div className="js-stack-in">
          {photos.slice(0, 3).map((p, i) => <div className="s-paper" key={i}><img src={p} alt="" /></div>)}
        </div></div>
        <div className="wrap">
          <h1 className="s-h1 s-giant" style={{ '--len': cafe.name.length } as React.CSSProperties}><span>{cafe.name}</span></h1>
          <div className="s-hero-foot"><p className="s-lede">{cafe.tagline}</p><Actions cafe={cafe} /></div>
        </div>
      </div>
    )
  }
  if (theme.hero === 'bleed' && photos[0]) {
    return (
      <div className="s-hero hero-bleed">
        <div className="wrap">
          <h1 className="s-h1 s-giant" style={{ '--len': cafe.name.length } as React.CSSProperties}>{cafe.name}</h1>
          <div className="s-hero-foot"><p className="s-lede">{cafe.tagline}</p><Actions cafe={cafe} /></div>
        </div>
        <div className="s-bleed"><img src={photos[0]} alt={`At ${cafe.name}`} /></div>
      </div>
    )
  }
  if (theme.hero === 'wide' && photos[0]) {
    return (
      <div className="wrap s-hero hero-wide">
        <div className="s-hero-head">
          <h1 className="s-h1">{cafe.name}</h1>
          <div><p className="s-lede">{cafe.tagline}</p><Actions cafe={cafe} /></div>
        </div>
        <div className="s-wide"><img src={photos[0]} alt={`At ${cafe.name}`} /></div>
      </div>
    )
  }
  return (
    <div className="s-hero hero-split">
      <div className={`wrap s-split ${photos[0] ? '' : 'no-photo'}`}>
        <div className="s-split-text">
          <h1 className="s-h1">{cafe.name}</h1>
          <p className="s-lede">{cafe.tagline}</p>
          <Actions cafe={cafe} />
        </div>
        {photos[0] && <Photo src={photos[0]} alt={`At ${cafe.name}`} className="s-hero-photo" />}
      </div>
    </div>
  )
}

/** Menu first: a short top with today's hours and a strip of photos. */
function ShortTop({ cafe, plain = false }: { cafe: Cafe; plain?: boolean }) {
  return (
    <div className="s-hero hero-short">
      <div className={`wrap s-short ${plain ? 'no-strip' : ''}`}>
        <div>
          <h1 className="s-h1">{cafe.name}</h1>
          <p className="s-lede">{cafe.tagline}</p>
          <p className="s-today">{[todayLine(cafe), cafe.address].filter(Boolean).join('. ')}</p>
          <Actions cafe={cafe} />
        </div>
        {!plain && <div className="s-strip">{cafe.hero_photos.slice(0, 3).map((p, i) => <Photo key={i} src={p} alt={`At ${cafe.name}, photo ${i + 1}`} />)}</div>}
      </div>
    </div>
  )
}

/** Gallery wall: the name, then a mosaic of the cafe's own photos before anything else. */
function GalleryTop({ cafe }: { cafe: Cafe }) {
  const photos = [...cafe.hero_photos, ...cafe.story_photos].slice(0, 5)  // one large and four small make a full rectangle
  return (
    <div className="s-hero hero-gallery">
      <div className="wrap">
        <div className="s-gallery-head">
          <h1 className="s-h1">{cafe.name}</h1>
          <div><p className="s-lede">{cafe.tagline}</p><Actions cafe={cafe} /></div>
        </div>
        <div className="s-wall">{photos.map((p, i) => <Photo key={i} src={p} alt={`At ${cafe.name}, photo ${i + 1}`} />)}</div>
      </div>
    </div>
  )
}

/** Booking first: today's hours, the address and the booking form at the top, beside a photo. */
function BookingTop({ cafe }: { cafe: Cafe }) {
  return (
    <div className="s-hero hero-booking" id="visit">
      <div className="wrap s-booking-top">
        <div className="s-booking-side">
          <h1 className="s-h1">{cafe.name}</h1>
          <p className="s-lede">{cafe.tagline}</p>
          {cafe.hero_photos[0] && <Photo src={cafe.hero_photos[0]} alt={`At ${cafe.name}`} />}
        </div>
        <div className="s-booking-main">
          <p className="s-today">{[todayLine(cafe), cafe.address].filter(Boolean).join('. ')}</p>
          <BookingForm cafe={cafe} />
          <Hours hours={cafe.hours} className="s-hours" />
        </div>
      </div>
    </div>
  )
}

/** Broadsheet: a newspaper front page, with the menu, the story and the visit in columns. */
function Broadsheet({ cafe, menu }: { cafe: Cafe; menu: MenuItem[] }) {
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const shows = (s: SectionId) => cafe.sections.includes(s)
  return (
    <div className="s-broadsheet">
      <div className="wrap">
        <header className="s-masthead s-hero">
          <p className="s-dateline"><span>{today}</span><span>{todayLine(cafe)}</span></p>
          <h1 className="s-h1">{cafe.name}</h1>
          <p className="s-lede">{cafe.tagline}</p>
        </header>
        <div className="s-columns">
          {shows('menu') && <section id="menu" className="s-col"><h2 className="s-h3">Menu and prices</h2><MenuList cafe={cafe} menu={menu} /></section>}
          <section id="story" className="s-col">
            {cafe.hero_photos[0] && <Photo src={cafe.hero_photos[0]} alt={`At ${cafe.name}`} />}
            {shows('story') && cafe.story_title && <><h2 className="s-h3">{cafe.story_title}</h2>{cafe.story_text.split(/\n\s*\n/).map((p, i) => <p key={i} className="s-col-text">{p}</p>)}</>}
            {shows('order') && <div id="order"><h2 className="s-h3">Order from your table</h2>
              <ol className="s-step-list">{STEPS.map(([t, p], i) => <li key={t}><b>{i + 1}</b><div><b>{t}</b><p className="s-muted">{p}</p></div></li>)}</ol></div>}
          </section>
          {shows('visit') && <section id="visit" className="s-col"><h2 className="s-h3">Visit</h2>{cafe.address && <p>{cafe.address}</p>}<Hours hours={cafe.hours} className="s-hours" /><BookingForm cafe={cafe} /></section>}
        </div>
      </div>
    </div>
  )
}

/** Magazine: one photo across the whole page, the name set large beneath it. */
function CoverTop({ cafe }: { cafe: Cafe }) {
  return (
    <div className="s-hero hero-cover">
      {cafe.hero_photos[0] && <div className="s-cover"><img src={cafe.hero_photos[0]} alt={`At ${cafe.name}`} /></div>}
      <div className="wrap s-cover-text">
        <h1 className="s-h1 s-giant" style={{ '--len': cafe.name.length } as React.CSSProperties}>{cafe.name}</h1>
        <div className="s-hero-foot"><p className="s-lede">{cafe.tagline}</p><Actions cafe={cafe} /></div>
      </div>
    </div>
  )
}

// ---------- Sections ----------

function StepVisual({ i, cafe, menu }: { i: number; cafe: Cafe; menu: MenuItem[] }) {
  const [qr, setQr] = useState('')
  useEffect(() => { if (i === 0) QRCode.toDataURL(`${location.origin}/c/${cafe.slug}`, { margin: 1, width: 280 }).then(setQr) }, [i, cafe.slug])
  const two = menu.slice(0, 2)
  if (i === 0) return <div className="sv sv-code">{qr && <img src={qr} alt="" />}<b>Table 4</b><span>Scan to order</span></div>
  if (i === 1) return (
    <div className="sv sv-ticket"><header><b>Table 4</b><span>Just now</span></header>
      <ul>{two.length ? two.map((m, k) => <li key={m.id}>{k + 1} × {m.name}</li>) : <li>1 × Your order</li>}</ul><em>New order</em></div>
  )
  const total = two.reduce((s, m, k) => s + m.price * (k + 1), 0)
  return (
    <div className="sv sv-bill"><header><b>Your bill</b><span>Table 4</span></header>
      <ul>{two.map((m, k) => <li key={m.id}><span>{k + 1} × {m.name}</span><span>{money(m.price * (k + 1), cafe.currency)}</span></li>)}</ul>
      <p><span>To pay</span><b>{money(total, cafe.currency)}</b></p><em>Pay by UPI, card or cash</em></div>
  )
}

function OrderSection({ cafe, menu, motion }: { cafe: Cafe; menu: MenuItem[]; motion: boolean }) {
  return (
    <section id="order" className={`s-section s-order ${motion ? 'js-pin' : ''}`} style={{ '--cards': STEPS.length } as React.CSSProperties}>
      <div className="wrap pin-in s-order-grid">
        <div>
          <h2 className="s-h2">Order from your table</h2>
          <p className="s-muted s-wide-text">{cafe.about || 'Every table has a code. Your order goes from your phone straight to the kitchen.'}</p>
          {motion && <div className="progress" aria-hidden="true">{STEPS.map((_, i) => <i key={i}><b className="js-bar" /></i>)}</div>}
        </div>
        <ol className="cards s-steps">
          {STEPS.map(([t, p], i) => (
            <li className="s-card js-card" key={t}>
              <div className="s-card-visual" aria-hidden="true"><StepVisual i={i} cafe={cafe} menu={menu} /></div>
              <div className="s-card-text"><b>{i + 1}</b><div><h3>{t}</h3><p>{p}</p></div></div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

function MenuList({ cafe, menu }: { cafe: Cafe; menu: MenuItem[] }) {
  const groups = useMemo(() => groupMenu(menu), [menu])
  return (
    <>
      {!menu.length && <p className="s-muted">The menu is being added. Check back soon.</p>}
      {groups.map(([cat, items]) => (
        <div className="s-menu-group" key={cat}>
          {groups.length > 1 && <h3 className="s-h3">{cat}</h3>}
          <ul className="s-menu-list">
            {items.map(m => (
              <li key={m.id} data-photo={m.photo ? m.id : undefined}>
                <ItemText m={m} />
                <em>{money(m.price, cafe.currency)}</em>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  )
}

function MenuSection({ cafe, menu, cards = false }: { cafe: Cafe; menu: MenuItem[]; cards?: boolean }) {
  const withPhoto = menu.filter(m => m.photo)
  const [shown, setShown] = useState(withPhoto[0]?.id)
  const groups = useMemo(() => groupMenu(menu), [menu])
  if (cards) {
    return (
      <section id="menu" className="s-section s-menu s-menu-cards">
        <div className="wrap">
          <h2 className="s-h2" data-reveal>Menu and prices</h2>
          {!menu.length && <p className="s-muted">The menu is being added. Check back soon.</p>}
          {groups.map(([cat, items]) => (
            <div className="s-menu-group" key={cat}>
              {groups.length > 1 && <h3 className="s-h3">{cat}</h3>}
              <ul className="s-dishes">
                {items.map(m => (
                  <li key={m.id} className={m.photo ? '' : 'no-photo'}>
                    {m.photo && <Photo src={m.photo} alt={m.name} />}
                    <div className="s-dish-row"><ItemText m={m} /><em>{money(m.price, cafe.currency)}</em></div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    )
  }
  return (
    <section id="menu" className="s-section s-menu">
      <div className={`wrap ${withPhoto.length ? 's-menu-grid' : ''}`}>
        {withPhoto.length > 0 && (
          <div className="s-photo s-menu-photo"><div className="s-frame s-swap">
            {withPhoto.map(m => <img key={m.id} src={m.photo} alt={m.name} className={m.id === shown ? 'on' : ''} loading="lazy" />)}
          </div></div>
        )}
        <div onPointerOver={e => { const id = (e.target as HTMLElement).closest<HTMLElement>('[data-photo]')?.dataset.photo; if (id) setShown(+id) }}>
          <h2 className="s-h2" data-reveal>Menu and prices</h2>
          <MenuList cafe={cafe} menu={menu} />
        </div>
      </div>
    </section>
  )
}

function StorySection({ cafe, motion, chapters = false }: { cafe: Cafe; motion: boolean; chapters?: boolean }) {
  if (!cafe.story_title && !cafe.story_text) return null
  const photos = cafe.story_photos
  if (chapters) {
    const paras = cafe.story_text.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean)
    const rows = Math.max(paras.length, Math.min(photos.length, 4))
    return (
      <section id="story" className="s-section s-story s-chapters">
        <div className="wrap">
          <h2 className="s-h2" data-reveal>{cafe.story_title}</h2>
          {Array.from({ length: rows }, (_, i) => (
            <div className={`s-chapter ${i % 2 ? 'flip' : ''}`} key={i}>
              {photos[i] ? <Photo src={photos[i]} alt={`${cafe.story_title}, photo ${i + 1}`} /> : <span />}
              {paras[i] ? <p className="s-chapter-text">{paras[i]}</p> : <span />}
            </div>
          ))}
        </div>
      </section>
    )
  }
  const rail = motion && photos.length > 2
  return (
    <section id="story" className={`s-section s-story ${rail ? 'js-gallery' : ''}`}>
      <div className="gallery-in">
        <div className="wrap s-story-head">
          <h2 className="s-h2">{cafe.story_title}</h2>
          <p className="s-muted">{cafe.story_text}</p>
        </div>
        {photos.length > 0 && (
          <div className={`js-rail s-rail ${rail ? '' : 'wrap'}`}>
            {photos.map((p, i) => <Photo key={i} src={p} alt={`${cafe.story_title}, photo ${i + 1}`} className="js-frame" />)}
          </div>
        )}
      </div>
    </section>
  )
}

function VisitSection({ cafe }: { cafe: Cafe }) {
  return (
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
  )
}

// ---------- Split and one-screen layouts ----------

/** Split: a sticky photo on the left changes to match the section on the right. */
function SplitPage({ cafe, menu }: { cafe: Cafe; menu: MenuItem[] }) {
  const firstMenuPhoto = menu.find(m => m.photo)?.photo
  const pick = (...c: (string | undefined)[]) => c.find(Boolean) || cafe.hero_photos[0]
  const shot: Record<string, string | undefined> = {
    top: cafe.hero_photos[0], order: pick(cafe.hero_photos[1]), menu: pick(firstMenuPhoto),
    story: pick(cafe.story_photos[0]), visit: pick(cafe.hero_photos[2], cafe.story_photos[1]),
  }
  const keys = ['top', ...cafe.sections]
  return (
    <div className="s-splitpage js-swap">
      <div className="s-splitpage-photo" aria-hidden="true">
        <div className="s-photo"><div className="s-frame">
          {keys.map((k, i) => shot[k] && <img key={k} src={shot[k]} alt="" className={`js-shot ${i === 0 ? 'on' : ''}`} data-swap={k} />)}
        </div></div>
      </div>
      <div className="s-splitpage-text">
        <div className="s-hero hero-splitpage" data-swap="top">
          <h1 className="s-h1">{cafe.name}</h1>
          <p className="s-lede">{cafe.tagline}</p>
          <p className="s-today">{todayLine(cafe)}</p>
          <Actions cafe={cafe} />
        </div>
        {cafe.sections.map(s => (
          <div key={s} data-swap={s}>
            {s === 'order' && <section id="order" className="s-section s-compact">
              <h2 className="s-h2">Order from your table</h2>
              <p className="s-muted">{cafe.about || 'Every table has a code. Your order goes from your phone straight to the kitchen.'}</p>
              <ol className="s-step-list">{STEPS.map(([t, p], i) => <li key={t}><b>{i + 1}</b><div><h3 className="s-h3">{t}</h3><p className="s-muted">{p}</p></div></li>)}</ol>
            </section>}
            {s === 'menu' && <section id="menu" className="s-section s-compact"><h2 className="s-h2">Menu and prices</h2><MenuList cafe={cafe} menu={menu} /></section>}
            {s === 'story' && (cafe.story_title || cafe.story_text) && <section id="story" className="s-section s-compact">
              <h2 className="s-h2">{cafe.story_title}</h2>
              {cafe.story_text.split(/\n\s*\n/).map((p, i) => <p className="s-lede" key={i}>{p}</p>)}
            </section>}
            {s === 'visit' && <section id="visit" className="s-section s-compact">
              <h2 className="s-h2">Visit and opening hours</h2>
              {cafe.address && <p className="s-lede">{cafe.address}</p>}
              <Hours hours={cafe.hours} className="s-hours" />
              <BookingForm cafe={cafe} />
            </section>}
          </div>
        ))}
      </div>
    </div>
  )
}

function Sheet({ id, title, open, onClose, children }: { id: string; title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (open && d && !d.open) d.showModal()
    if (!open && d?.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className="s-sheet-dialog" aria-labelledby={`${id}-h`} onClose={onClose} onClick={e => { if (e.target === ref.current) onClose() }}>
      <div className="s-sheet-in">
        <header><h2 id={`${id}-h`} className="s-h3">{title}</h2><button type="button" className="s-link" onClick={onClose}>Close</button></header>
        {children}
      </div>
    </dialog>
  )
}

/** One screen: everything a visitor needs on one screen; the menu, ordering steps and story open on top. */
function OneScreen({ cafe, menu }: { cafe: Cafe; menu: MenuItem[] }) {
  const [open, setOpen] = useState<SectionId | null>(null)
  const shows = (s: SectionId) => cafe.sections.includes(s)
  return (
    <div className="s-one">
      <div className="s-one-photo">{cafe.hero_photos[0] && <Photo src={cafe.hero_photos[0]} alt={`At ${cafe.name}`} />}</div>
      <div className="s-one-text s-hero">
        <h1 className="s-h1">{cafe.name}</h1>
        <p className="s-lede">{cafe.tagline}</p>
        <dl className="s-one-facts">
          <dt>Today</dt><dd>{todayLine(cafe).replace('Open today ', '') || 'See hours'}</dd>
          {cafe.address && <><dt>Where</dt><dd>{cafe.address}</dd></>}
          {cafe.phone && <><dt>Phone</dt><dd>{cafe.phone}</dd></>}
        </dl>
        <div className="s-act">
          {shows('visit') && <button type="button" className="s-btn" onClick={() => setOpen('visit')}>Book a table</button>}
          {shows('menu') && <button type="button" className="s-link" onClick={() => setOpen('menu')}>See the menu</button>}
          {shows('order') && <button type="button" className="s-link" onClick={() => setOpen('order')}>How to order</button>}
          {cafe.takeaway && <Link className="s-link" to={`/c/${cafe.slug}/pickup`}>Order for pickup</Link>}
          {shows('story') && cafe.story_title && <button type="button" className="s-link" onClick={() => setOpen('story')}>{cafe.story_title}</button>}
        </div>
      </div>
      <Sheet id="menu" title="Menu and prices" open={open === 'menu'} onClose={() => setOpen(null)}><MenuList cafe={cafe} menu={menu} /></Sheet>
      <Sheet id="visit" title="Book a table" open={open === 'visit'} onClose={() => setOpen(null)}>
        <Hours hours={cafe.hours} className="s-hours" /><BookingForm cafe={cafe} title="Pick a time" />
      </Sheet>
      <Sheet id="order" title="Order from your table" open={open === 'order'} onClose={() => setOpen(null)}>
        <ol className="s-step-list">{STEPS.map(([t, p], i) => <li key={t}><b>{i + 1}</b><div><h3 className="s-h3">{t}</h3><p className="s-muted">{p}</p></div></li>)}</ol>
      </Sheet>
      <Sheet id="story" title={cafe.story_title} open={open === 'story'} onClose={() => setOpen(null)}>
        {cafe.story_text.split(/\n\s*\n/).map((p, i) => <p key={i}>{p}</p>)}
        {cafe.story_photos.length > 0 && <div className="s-sheet-photos">{cafe.story_photos.slice(0, 4).map((p, i) => <Photo key={i} src={p} alt={`${cafe.story_title}, photo ${i + 1}`} />)}</div>}
      </Sheet>
    </div>
  )
}

// ---------- The page ----------

const NAV: Record<SectionId, string> = { menu: 'Menu', order: 'How to order', story: 'Our story', visit: 'Book a table' }

export default function Site() {
  const { slug } = useParams()
  const [params] = useSearchParams()
  const preview = params.get('preview') === '1'
  const { data, error } = useCafe(slug, preview)
  const root = useRef<HTMLDivElement>(null)
  const theme = data ? themeById(data.cafe.theme) : null
  const layout = data?.cafe.layout || 'photo-first'
  // The split layout's photo swap runs in every style; the other scenes belong to the motion style.
  useScrollScenes(root, layout === 'split' || (!!theme?.motion && layout !== 'one-screen'), [data])

  useEffect(() => { if (data) document.title = preview ? `Preview: ${data.cafe.name}` : data.cafe.name }, [data, preview])

  if (error) return <main className="plain"><h1>{error}</h1><p><Link to="/">Go to Dopamine</Link></p></main>
  if (!data || !theme) return <main className="plain" aria-busy="true"><p>Loading…</p></main>
  const { cafe, menu } = data
  const motion = theme.motion
  // Some layouts move one section to the front, or take it into the top of the page.
  const lead = (first: SectionId) => (cafe.sections.includes(first) ? [first, ...cafe.sections.filter(s => s !== first)] : cafe.sections)
  const order = layout === 'menu-first' ? lead('menu') : layout === 'story-first' ? lead('story')
    : layout === 'booking-first' ? cafe.sections.filter(s => s !== 'visit') : cafe.sections
  const credits = [cafe.library_credits, cafe.photo_credits].filter(Boolean).join(' ')

  const section = (s: SectionId) => {
    if (s === 'order') return <OrderSection key={s} cafe={cafe} menu={menu} motion={motion && layout !== 'magazine'} />
    if (s === 'menu') return <MenuSection key={s} cafe={cafe} menu={menu} cards={layout === 'menu-first'} />
    if (s === 'story') return <StorySection key={s} cafe={cafe} motion={motion} chapters={layout === 'magazine' || layout === 'story-first'} />
    return <VisitSection key={s} cafe={cafe} />
  }

  return (
    <div className="site" data-theme={cafe.theme} data-layout={layout} ref={root}>
      <a className="skip" href="#main">Skip to content</a>
      <div className="s-sheet">
        <header className="s-top-bar">
          <div className="wrap s-top">
            <a href="#main" className="s-mark">{cafe.name}</a>
            {layout !== 'one-screen'
              ? <nav aria-label="Main">{cafe.sections.filter(s => s !== 'story' || cafe.story_title).map(s => <a key={s} href={`#${s}`}>{NAV[s]}</a>)}{cafe.takeaway && <Link to={`/c/${cafe.slug}/pickup`}>Order for pickup</Link>}{!preview && <GuestLink slug={cafe.slug} />}</nav>
              : !preview && <nav aria-label="Account"><GuestLink slug={cafe.slug} /></nav>}
          </div>
        </header>
        <main id="main">
          {layout === 'one-screen' && <OneScreen cafe={cafe} menu={menu} />}
          {layout === 'split' && <SplitPage cafe={cafe} menu={menu} />}
          {layout === 'broadsheet' && <Broadsheet cafe={cafe} menu={menu} />}
          {(layout === 'photo-first' || layout === 'menu-first' || layout === 'magazine' || layout === 'gallery' || layout === 'booking-first' || layout === 'story-first') && (
            <>
              {layout === 'photo-first' && <StyleHero cafe={cafe} theme={theme} menu={menu} />}
              {layout === 'menu-first' && <ShortTop cafe={cafe} />}
              {layout === 'magazine' && <CoverTop cafe={cafe} />}
              {layout === 'gallery' && <GalleryTop cafe={cafe} />}
              {layout === 'booking-first' && <BookingTop cafe={cafe} />}
              {layout === 'story-first' && <ShortTop cafe={cafe} plain />}
              <div className="s-tiles" aria-hidden="true" />
              {order.map(section)}
            </>
          )}
        </main>
        <footer className="wrap s-foot">
          <p>{cafe.name}{cafe.address ? `, ${cafe.address}` : ''}</p>
          {credits && <p className="s-muted s-credits">{credits}</p>}
          <p className="s-muted">Runs on <Link to="/">Dopamine</Link></p>
        </footer>
      </div>
      {preview && <p className="s-preview-note" role="status">Preview with your unpublished changes</p>}
    </div>
  )
}
