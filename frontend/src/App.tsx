import { Navigate, Route, Routes } from 'react-router-dom'
import { homeFor, useAuth } from './auth'
import type { ReactNode } from 'react'

function NotFound() {
  return (
    <main className="plain">
      <h1>There's nothing at this address</h1>
      <p><a href="/">Go to the Dopamine home page</a></p>
    </main>
  )
}

export function RequireRole({ roles, children }: { roles: string[]; children: ReactNode }) {
  const { session, loading } = useAuth()
  if (loading) return <main className="plain" aria-busy="true"><p>Loading…</p></main>
  if (!session) return <Navigate to="/login" replace />
  if (!roles.includes(session.user.role)) return <Navigate to={homeFor(session.user.role)} replace />
  return <>{children}</>
}

export default function App() {
  return (
    <Routes>
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
