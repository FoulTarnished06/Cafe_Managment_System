import { useEffect, type ReactNode } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import '../themes/themes'
import './app.css'

export interface NavItem { to: string; label: string; end?: boolean; group?: string }

/** The staff and admin frame. It wears the quiet version of the style the cafe picked. */
export default function AppShell({ nav, children, title }: { nav: NavItem[]; children: ReactNode; title: string }) {
  const { session, signOut } = useAuth()
  const go = useNavigate()
  useEffect(() => { document.title = `${title} · ${session?.cafe.name ?? 'Dopamine'}` }, [title, session])
  if (!session) return null
  return (
    <div className="app" data-theme={session.cafe.theme}>
      <a className="skip" href="#app-main">Skip to content</a>
      <aside className="app-side">
        <div className="app-brand">
          <span className="app-cafe">{session.cafe.name}</span>
          <a className="app-page-link" href={`/c/${session.cafe.slug}`} target="_blank" rel="noreferrer">Open your customer page</a>
        </div>
        <nav aria-label="Sections">
          {nav.map((n, i) => (
            <div key={n.to} style={{ display: 'contents' }}>
              {n.group && n.group !== nav[i - 1]?.group && <span className="app-group">{n.group}</span>}
              <NavLink to={n.to} end={n.end}>{n.label}</NavLink>
            </div>
          ))}
        </nav>
        <div className="app-user">
          <span>{session.user.name}</span>
          <button onClick={() => { signOut(); go('/login') }}>Log out</button>
        </div>
      </aside>
      <main className="app-main" id="app-main">
        <h1 className="app-title">{title}</h1>
        {children}
      </main>
    </div>
  )
}

export function Panel({ title, children, actions, className }: { title?: string; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={`panel ${className || ''}`}>
      {(title || actions) && <header className="panel-head">{title && <h2>{title}</h2>}{actions}</header>}
      {children}
    </section>
  )
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'error' | 'ok'; children: ReactNode }) {
  return <p className={`notice ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</p>
}
