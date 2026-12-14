import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, getToken } from './api'

/** Load from the API, with a reload function and the error message if it failed. */
export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(!!path)
  const reload = useCallback(async () => {
    if (!path) return
    setLoading(true)
    try { setData(await api<T>(path)); setError('') }
    catch (e) { setError((e as ApiError).message) }
    finally { setLoading(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps])
  useEffect(() => { reload() }, [reload])
  return { data, setData, error, loading, reload }
}

/** Live order events for this cafe. Reconnects on its own; `onEvent` also runs every 20 s as a safety net. */
export function useLive(onEvent: (event: string, data: unknown) => void) {
  const handler = useRef(onEvent)
  handler.current = onEvent
  const [connected, setConnected] = useState(false)
  useEffect(() => {
    let ws: WebSocket | null = null
    let closed = false
    let retry: ReturnType<typeof setTimeout>
    const open = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      ws = new WebSocket(`${proto}://${location.host}/api/staff/live?token=${encodeURIComponent(getToken() || '')}`)
      ws.onopen = () => setConnected(true)
      ws.onmessage = m => { try { const d = JSON.parse(m.data); handler.current(d.event, d.data) } catch { /* ignore */ } }
      ws.onclose = () => { setConnected(false); if (!closed) retry = setTimeout(open, 3000) }
    }
    open()
    const poll = setInterval(() => handler.current('poll', null), 20000)
    return () => { closed = true; clearTimeout(retry); clearInterval(poll); ws?.close() }
  }, [])
  return connected
}

/** Re-renders every `ms`, for "waiting 7 min" style labels. */
export function useTick(ms = 30000) {
  const [, set] = useState(0)
  useEffect(() => { const t = setInterval(() => set(n => n + 1), ms); return () => clearInterval(t) }, [ms])
}

export const minutesSince = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
export const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
export const fmtDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
