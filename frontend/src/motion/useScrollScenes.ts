import { useEffect, type RefObject } from 'react'

/*
  The editorial-in-motion scenes, used by the landing page and by cafes that pick that style.
  Inside `root` it looks for:
    [data-reveal]                      headings that wipe in once
    .js-stack > .js-stack-in           a photo stack that turns towards the pointer and drifts on scroll
    .js-pin  (.js-card, .js-bar)       a pinned section where each card slides up and covers the one before
    .js-gallery (.js-rail)             a pinned section whose row of frames slides sideways as you scroll
    .js-swap [data-swap] + .js-shot    a sticky picture that changes to match the paragraph in view
  Everything eases out; nothing bounces or turns past flat. With reduced motion on, nothing runs and the page stays still.
*/
export function useScrollScenes(root: RefObject<HTMLElement>, enabled = true, deps: unknown[] = []) {
  useEffect(() => {
    const el = root.current
    if (!el || !enabled || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    el.classList.add('motion-on')
    const $ = <T extends Element>(s: string) => el.querySelector<T>(s)
    const $$ = <T extends Element>(s: string) => [...el.querySelectorAll<T>(s)]
    const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
    const ease = (t: number) => 1 - Math.pow(1 - t, 3)

    const io = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) }
    }), { rootMargin: '0px 0px -12% 0px' })
    $$('[data-reveal]').forEach(n => io.observe(n))

    // A sticky picture beside a list: the item nearest the middle of the screen picks the picture.
    const swaps = $$<HTMLElement>('.js-swap')
    const swapIO = new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting) return
      const host = (e.target as HTMLElement).closest('.js-swap')
      const key = (e.target as HTMLElement).dataset.swap
      host?.querySelectorAll<HTMLElement>('.js-shot').forEach(s => s.classList.toggle('on', s.dataset.swap === key))
      host?.querySelectorAll<HTMLElement>('[data-swap]:not(.js-shot)').forEach(s => s.classList.toggle('on', s.dataset.swap === key))
    }), { rootMargin: '-45% 0px -45% 0px' })
    swaps.forEach(s => s.querySelectorAll('[data-swap]:not(.js-shot)').forEach(n => swapIO.observe(n)))

    const stack = $<HTMLElement>('.js-stack-in')
    const stackCards = $$<HTMLElement>('.js-stack-in > *')
    const pins = $$<HTMLElement>('.js-pin')
    const galleries = $$<HTMLElement>('.js-gallery')

    let px = 0, py = 0, tx = 0, ty = 0, raf = 0
    const onMove = (e: PointerEvent) => { tx = (e.clientX / innerWidth - 0.5) * 2; ty = (e.clientY / innerHeight - 0.5) * 2 }
    addEventListener('pointermove', onMove, { passive: true })

    const progress = (n: HTMLElement) => {
      const r = n.getBoundingClientRect()
      return clamp(-r.top / Math.max(1, r.height - innerHeight))
    }

    const frame = () => {
      const vh = innerHeight, vw = innerWidth
      px += (tx - px) * 0.08; py += (ty - py) * 0.08
      if (stack) {
        const h = clamp(scrollY / vh)
        stack.style.transform = `rotateY(${px * 8}deg) rotateX(${-py * 6}deg) translateY(${-h * 120}px)`
        stackCards.forEach((c, i) => { c.style.translate = `0 ${-h * (i + 1) * 60}px` })
      }
      pins.forEach(pin => {
        const cards = [...pin.querySelectorAll<HTMLElement>('.js-card')]
        const bars = [...pin.querySelectorAll<HTMLElement>('.js-bar')]
        const n = cards.length
        if (!n) return
        // Card 0 starts in place; each later card slides up from below the frame and covers the one before.
        // Each card arrives over the first 60% of its stretch of scrolling and rests, fully readable, for the rest.
        const stage = progress(pin) * (n - 1) * 1.08
        const arrive = (i: number) => (i === 0 ? 1 : ease(clamp((stage - (i - 1)) / 0.6)))
        cards.forEach((c, i) => {
          const t = arrive(i)
          const covered = i + 1 < n ? arrive(i + 1) : 0
          c.style.transform = `translateY(${(1 - t) * 104}%) scale(${1 - covered * 0.06})`
          c.style.filter = covered ? `brightness(${1 - covered * 0.35})` : ''
          c.style.zIndex = String(i + 1)
          c.style.visibility = t <= 0.001 || (i + 2 < n && arrive(i + 2) >= 0.999) ? 'hidden' : 'visible'
          if (bars[i]) bars[i].style.transform = `scaleX(${i === 0 ? 1 : clamp((stage - (i - 1)) / 0.6)})`
        })
      })
      galleries.forEach(g => {
        const rail = g.querySelector<HTMLElement>('.js-rail')
        if (!rail) return
        const travel = Math.max(0, rail.scrollWidth - vw + 48)
        const tall = `${Math.round(travel + vh)}px`
        if (g.style.height !== tall) g.style.height = tall
        rail.style.transform = `translateX(${-progress(g) * travel}px)`
      })
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      removeEventListener('pointermove', onMove)
      io.disconnect()
      swapIO.disconnect()
      galleries.forEach(g => { g.style.height = '' })
      el.classList.remove('motion-on')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps])
}
