import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { api, ApiError } from '../api'
import { homeFor, useAuth } from '../auth'
import type { Session } from '../types'
import './landing.css'
import './auth.css'

function Field({ id, label, hint, ...rest }: { id: string; label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="a-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={id} {...rest} aria-describedby={hint ? `${id}-hint` : undefined} />
      {hint && <p className="a-hint" id={`${id}-hint`}>{hint}</p>}
    </div>
  )
}

function Shell({ title, children, aside }: { title: string; children: React.ReactNode; aside: React.ReactNode }) {
  return (
    <div className="landing a-page" data-theme="editorial-motion">
      <header className="l-top"><Link to="/" className="l-mark" aria-label="Dopamine, home">Dopamine</Link></header>
      <main className="wrap a-main">
        <h1 className="l-h2">{title}</h1>
        <div className="a-body">{children}<div className="a-aside muted">{aside}</div></div>
      </main>
    </div>
  )
}

export function Login() {
  const { session, signIn } = useAuth()
  const nav = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (session) return <Navigate to={homeFor(session.user.role)} replace />

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true); setError('')
    try {
      const s = await api<Session>('/api/auth/login', { body: { email: f.get('email'), password: f.get('password') } })
      signIn(s)
      nav(homeFor(s.user.role))
    } catch (err) {
      setError((err as ApiError).message)
    } finally { setBusy(false) }
  }

  return (
    <Shell title="Log in" aside={<p>New to Dopamine? <Link className="link" to="/signup">Set up your cafe</Link>. Staff get their login from the cafe's admin.</p>}>
      <form className="a-form" onSubmit={submit}>
        <Field id="email" label="Email" type="email" autoComplete="email" required />
        <Field id="password" label="Password" type="password" autoComplete="current-password" required />
        {error && <p className="a-error" role="alert">{error}</p>}
        <button className="btn-main" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
    </Shell>
  )
}

export function Signup() {
  const { session, signIn } = useAuth()
  const nav = useNavigate()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [slug, setSlug] = useState('')
  if (session) return <Navigate to={homeFor(session.user.role)} replace />

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true); setError('')
    try {
      const s = await api<Session>('/api/auth/signup', {
        body: { cafe_name: f.get('cafe'), slug: slug || null, owner_name: f.get('name'), email: f.get('email'), password: f.get('password') },
      })
      nav('/admin/setup')
      signIn(s)
    } catch (err) {
      setError((err as ApiError).message)
    } finally { setBusy(false) }
  }

  return (
    <Shell title="Set up your cafe" aside={<p>You'll add your menu, tables, opening hours and photos next. Already have an account? <Link className="link" to="/login">Log in</Link>.</p>}>
      <form className="a-form" onSubmit={submit}>
        <Field id="cafe" label="Cafe name" required minLength={2} maxLength={120}
          onChange={e => !slug && e.currentTarget.form && ((e.currentTarget.form.elements.namedItem('slug') as HTMLInputElement).placeholder =
            e.currentTarget.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''))} />
        <Field id="slug" label="Web address" value={slug} pattern="[a-z0-9-]+" maxLength={60}
          onChange={e => setSlug(e.currentTarget.value.toLowerCase())}
          hint={`Your page will be at ${location.host}/c/${slug || 'your-cafe'}. Leave it empty to use your cafe's name.`} />
        <Field id="name" label="Your name" autoComplete="name" required />
        <Field id="email" label="Email" type="email" autoComplete="email" required />
        <Field id="password" label="Password" type="password" autoComplete="new-password" minLength={8} required hint="At least 8 characters." />
        {error && <p className="a-error" role="alert">{error}</p>}
        <button className="btn-main" disabled={busy}>{busy ? 'Setting up…' : 'Set up your cafe'}</button>
      </form>
    </Shell>
  )
}
