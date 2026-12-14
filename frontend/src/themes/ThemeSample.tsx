import type { Theme } from './themes'
import './sample.css'

// A small live sample of a style, drawn with its own colours and fonts, for the style picker.
export default function ThemeSample({ theme, name }: { theme: Theme; name: string }) {
  return (
    <div className="theme-sample" data-theme={theme.id} aria-hidden="true">
      <div className="ts-name">{name}</div>
      <div className="ts-row">
        <span className="ts-line" />
        <span className="ts-btn">Book a table</span>
      </div>
    </div>
  )
}
