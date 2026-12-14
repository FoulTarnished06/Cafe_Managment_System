import { useEffect, type RefObject } from 'react'

/*
  The editorial-in-motion scenes, used by the landing page and by cafes that pick that style.
  Inside `root` it looks for:
    [data-reveal]                      headings that wipe in once
    .js-stack > .js-stack-in           a photo stack that turns towards the pointer and drifts on scroll
    .js-pin  (.js-card, .js-bar)       a pinned section where cards swing in one by one
    .js-gallery (.js-rail, .js-frame)  a pinned rail that slides sideways while each frame turns to face you
  Everything eases out; nothing bounces. With reduced motion on, nothing runs and the page stays still.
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
    }), { threshold: 0.3 })
    $$('[data-reveal]').forEach(n => io.observe(n))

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
        stack.style.transform = `rotateY(${px * 10}deg) rotateX(${-py * 8}deg) translateY(${-h * 120}px)`
        stackCards.forEach((c, i) => { c.style.translate = `0 ${-h * (i + 1) * 60}px` })
      }
      pins.forEach(pin => {
        const p = progress(pin)
        const cards = [...pin.querySelectorAll<HTMLElement>('.js-card')]
        const bars = [...pin.querySelectorAll<HTMLElement>('.js-bar')]
        const n = cards.length || 1
        const step = (i: number) => ease(clamp(p * (n + 0.2) - i * 1.05))
        cards.forEach((c, i) => {
          const t = step(i)
          const after = cards.slice(i + 1).reduce((s, _, k) => s + step(i + 1 + k), 0)
          c.style.transform = `translateX(${(1 - t) * 60}%) rotateY(${(1 - t) * -70}deg) translateZ(${-after * 80}px) translateY(${-after * 28}px)`
          c.style.opacity = String(i === 0 ? 1 : clamp(t * 1.4))
          c.style.filter = `brightness(${1 - after * 0.18})`
          if (bars[i]) bars[i].style.transform = `scaleX(${clamp(p * (n + 0.2) - i * 1.05)})`
        })
      })
      galleries.forEach(g => {
        const rail = g.querySelector<HTMLElement>('.js-rail')
        if (!rail) return
        const travel = Math.max(0, rail.scrollWidth - vw + 48)
        rail.style.transform = `translateX(${-progress(g) * travel}px)`
        rail.querySelectorAll<HTMLElement>('.js-frame').forEach(f => {
          const r = f.getBoundingClientRect()
          const d = clamp((r.left + r.width / 2 - vw / 2) / (vw / 2), -1.4, 1.4)
          f.style.transform = `rotateY(${-d * 38}deg) translateZ(${-Math.abs(d) * 140}px) scale(${1 - Math.abs(d) * 0.06})`
        })
      })
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      removeEventListener('pointermove', onMove)
      io.disconnect()
      el.classList.remove('motion-on')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ...deps])
}
