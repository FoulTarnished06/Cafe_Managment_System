import type { Theme } from './themes'
import './sample.css'

// A small live sample of a style, drawn with its own colours, fonts and photo frame.
export default function ThemeSample({ theme, name, photo }: { theme: Theme; name: string; photo?: string }) {
  return (
    <div className="theme-sample" data-theme={theme.id} aria-hidden="true">
      <div className="ts-text">
        <div className="ts-name">{name}</div>
        <div className="ts-row">
          <span className="ts-line" />
          <span className="ts-btn">Book a table</span>
        </div>
      </div>
      {photo && <div className="ts-photo"><img src={photo} alt="" loading="lazy" /></div>}
    </div>
  )
}
