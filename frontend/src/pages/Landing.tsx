import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useScrollScenes } from '../motion/useScrollScenes'
import '../motion/motion.css'
import { THEMES } from '../themes/themes'
import ThemeSample from '../themes/ThemeSample'
import './landing.css'

// Each step and feature is shown with a screenshot of that part of Dopamine, taken from the demo cafe Kettle Theory.
const STEPS = [
  ['Customers order from the table', 'Every table gets a code. Guests scan it, order and pay on their phone. No app to install.', '/product/order-phone.jpg', 'phone'],
  ['The kitchen sees it at once', 'Orders land on the kitchen screen the second they are sent, longest wait first.', '/product/kitchen.jpg', 'screen'],
  ['Paying closes the stock', 'When a bill is paid, the ingredients its dishes used come off your stock list.', '/product/stock.jpg', 'screen'],
  ['Tomorrow, planned', 'A forecast of every hour of the coming week, what to bake, and what to reorder.', '/product/forecast.jpg', 'screen'],
]

const FEATURES = [
  ['Add-on suggestions', 'While a guest orders, Dopamine suggests the item your customers most often add to theirs, with the share who do.', '/product/suggestion-phone.jpg', 'phone'],
  ['Hourly demand forecast', 'A model trained on your own sales predicts each item, hour by hour, for the next seven days, and shows how close it was over the last two weeks.', '/product/forecast.jpg', 'screen'],
  ['Waste warnings', 'It compares stock, use-by dates and the forecast, and tells you what to use today, what to reorder and how many to bake.', '/product/waste.jpg', 'screen'],
  ['Profit what-if', 'Try a price change, a different number of staff per shift, or a bigger stock order, and see next week’s profit before you commit.', '/product/what-if.jpg', 'screen'],
]

// A photo for each style's sample, so each one is shown with a real picture in its own frame.
const STYLE_PHOTOS: Record<string, string> = {
  'editorial-motion': '/demo/espresso-shots.jpg', editorial: '/library/photos/coffee-11.jpg',
  'editorial-green': '/library/photos/bakes-02.jpg', green: '/library/photos/rooms-01.jpg',
  homely: '/library/photos/tea-01.jpg', irani: '/demo/bun-maska.jpg', terminal: '/library/photos/counter-04.jpg',
  minimalism: '/library/photos/coffee-02.jpg', brutalism: '/library/photos/plates-01.jpg', constructivism: '/library/photos/counter-01.jpg',
  swiss: '/library/photos/coffee-12.jpg', 'editorial-style': '/library/photos/bakes-03.jpg', 'hand-drawn': '/library/photos/bakes-05.jpg',
  retro: '/library/photos/tea-03.jpg', flat: '/library/photos/plates-13.jpg', bento: '/library/photos/rooms-04.jpg',
}

/** A screenshot of Dopamine, in a phone outline or a plain screen frame. */
function Shot({ src, kind, alt }: { src: string; kind: string; alt: string }) {
  return <div className={`l-shot ${kind}`}><img src={src} alt={alt} loading="lazy" /></div>
}

const DEMOS = [
  ['kettle-theory', 'Kettle Theory', 'Editorial in motion', 'owner@kettletheory.example'],
  ['marble-table', 'The Marble Table', 'Irani cafe', 'owner@marbletable.example'],
  ['night-shift', 'Night Shift Coffee', 'Amber terminal', 'owner@nightshift.example'],
]

export default function Landing() {
  const root = useRef<HTMLDivElement>(null)
  // The landing page comes in two looks: Editorial in motion, or Green coffee house. The visitor's pick is remembered.
  const [look, setLook] = useState(() => (localStorage.getItem('dopamine.landing-look') === 'green' ? 'green' : 'editorial-motion'))
  const switchLook = () => { const next = look === 'green' ? 'editorial-motion' : 'green'; localStorage.setItem('dopamine.landing-look', next); setLook(next) }
  useScrollScenes(root, true, [look])

  return (
    <div className="landing" data-theme={look} ref={root}>
      <a className="skip" href="#main">Skip to content</a>
      <header className="l-top">
        <Link to="/" className="l-mark" aria-label="Dopamine, home">Dopamine</Link>
        <nav aria-label="Main"><a href="#how">How it works</a><a href="#styles">Styles</a><span className="l-look" role="group" aria-label="Page colours">
          <button type="button" aria-pressed={look !== 'green'} onClick={() => look === 'green' && switchLook()}>Black</button>
          <button type="button" aria-pressed={look === 'green'} onClick={() => look !== 'green' && switchLook()}>Green</button>
        </span><Link to="/login">Log in</Link></nav>
      </header>
      <main id="main">
        <div className="l-hero">
          <div className="l-stack js-stack" aria-hidden="true">
            <div className="js-stack-in">
              <div className="paper"><img src="/demo/pour-over.jpg" alt="" /></div>
              <div className="paper"><img src="/demo/bun-maska.jpg" alt="" /></div>
              <div className="paper"><img src="/demo/espresso-shots.jpg" alt="" /></div>
            </div>
          </div>
          <div className="wrap">
            <h1 className="l-title"><span>Dopamine</span></h1>
            <div className="l-hero-foot">
              <p>Software that runs a cafe. Customers order from their table, the kitchen sees it straight away, and you get a forecast of tomorrow.</p>
              <div className="l-act">
                <Link className="link" to="/c/kettle-theory">Open a demo cafe</Link>
                <Link className="btn-main" to="/signup">Set up your cafe</Link>
              </div>
            </div>
          </div>
        </div>

        <section id="how" className="js-pin l-how" style={{ '--cards': STEPS.length } as React.CSSProperties}>
          <div className="wrap pin-in l-pin">
            <div>
              <h2 className="l-h2">How it works</h2>
              <p className="muted">One system for the front of house, the kitchen and the back office. Everything a guest does updates the rest.</p>
              <div className="progress" aria-hidden="true">{STEPS.map((_, i) => <i key={i}><b className="js-bar" /></i>)}</div>
            </div>
            <ol className="cards">
              {STEPS.map(([title, text, src, kind], i) => (
                <li className="l-card js-card" key={title}>
                  <Shot src={src} kind={kind} alt={`Dopamine: ${title.toLowerCase()}`} />
                  <div className="l-card-text"><b>{i + 1}</b><div><h3>{title}</h3><p>{text}</p></div></div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="l-features">
          <div className="wrap l-feat-grid js-swap">
            <div className="l-feat-side">
              <h2 className="l-h2">Built on your own sales</h2>
              <div className="l-feat-frame" aria-hidden="true">
                {FEATURES.map(([title, , src, kind], i) => (
                  <div className={`js-shot ${i === 0 ? 'on' : ''}`} data-swap={title} key={title}><Shot src={src} kind={kind} alt="" /></div>
                ))}
              </div>
            </div>
            <ul>
              {FEATURES.map(([title, text, src, kind]) => (
                <li key={title} data-swap={title}>
                  <h3>{title}</h3><p className="muted">{text}</p>
                  <div className="l-feat-inline"><Shot src={src} kind={kind} alt={`Dopamine: ${title.toLowerCase()}`} /></div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="styles" className="js-gallery">
          <div className="gallery-in">
            <div className="wrap l-gallery-head">
              <h2 className="l-h2">Sixteen styles</h2>
              <p className="muted">Pick how your customer page looks. Your staff and admin screens follow it in a calmer version.</p>
            </div>
            <div className="js-rail l-rail">
              {THEMES.map(t => (
                <figure className="js-frame l-style" key={t.id}>
                  <ThemeSample theme={t} name={t.name} photo={STYLE_PHOTOS[t.id]} />
                  <figcaption>{t.description}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        <section className="l-demos">
          <div className="wrap">
            <h2 className="l-h2" data-reveal>Try the demo cafes</h2>
            <p className="muted l-demo-note">Each has four months of made-up sales, so the forecasts work. Log in to any of them with the password <b>dopamine123</b>.</p>
            <ul className="l-demo-list">
              {DEMOS.map(([slug, name, style, email]) => (
                <li key={slug}>
                  <Link to={`/c/${slug}`}><span className="l-demo-name">{name}</span><span className="muted">{style}</span></Link>
                  <span className="muted l-demo-login">{email}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="l-close">
          <div className="wrap l-close-in">
            <h2 className="l-h2">Set up your cafe</h2>
            <div>
              <p className="muted">Add your opening hours, pick a style and a layout, start from a ready-made menu with photos, and print your table cards. Your page goes live when you publish it.</p>
              <Link className="btn-main" to="/signup">Set up your cafe</Link>
            </div>
          </div>
        </section>
      </main>
      <footer className="wrap l-foot">
        <p>Dopamine</p>
        <p className="muted">Photographs from Wikimedia Commons, each credited in frontend/public/library/CREDITS.md.</p>
      </footer>
    </div>
  )
}
