import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, getToken, setToken } from './api'
import type { Session } from './types'

interface AuthState {
  session: Omit<Session, 'token'> | null
  loading: boolean
  signIn: (s: Session) => void
  signOut: () => void
  refresh: () => Promise<void>
}

const Ctx = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Omit<Session, 'token'> | null>(null)
  const [loading, setLoading] = useState(!!getToken())

  const refresh = useCallback(async () => {
    if (!getToken()) { setSession(null); setLoading(false); return }
    try {
      setSession(await api<Omit<Session, 'token'>>('/api/auth/me'))
    } catch {
      setToken(null)
      setSession(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const signIn = (s: Session) => {
    setToken(s.token)
    setSession({ user: s.user, cafe: s.cafe })
  }
  const signOut = () => { setToken(null); setSession(null) }

  return <Ctx.Provider value={{ session, loading, signIn, signOut, refresh }}>{children}</Ctx.Provider>
}

export function useAuth() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useAuth outside AuthProvider')
  return v
}

export const homeFor = (role: string) => (role === 'admin' ? '/admin' : '/staff')
