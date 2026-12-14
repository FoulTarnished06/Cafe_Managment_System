// Small client for the backend. Errors carry the server's own message, which is written for people.

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const TOKEN_KEY = 'dopamine.token'
export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY))

// A guest's login is kept apart from the staff one, one per cafe, so the two never mix.
const guestKey = (slug: string) => `dopamine.guest.${slug}`
export const getGuestToken = (slug: string) => localStorage.getItem(guestKey(slug))
export const setGuestToken = (slug: string, t: string | null) => (t ? localStorage.setItem(guestKey(slug), t) : localStorage.removeItem(guestKey(slug)))

function message(detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail) && detail.length) {
    const d = detail[0] as { loc?: string[]; msg?: string }
    const field = d.loc?.[d.loc.length - 1]
    return field ? `Check ${String(field).replace(/_/g, ' ')}: ${d.msg?.replace(/^Value error, /, '')}` : d.msg || 'Something is wrong with the form.'
  }
  return 'Something went wrong. Try again.'
}

/** Call the backend. Pass `guest` (a cafe's slug) to send that cafe's guest login instead of the staff one. */
export async function api<T = unknown>(path: string, options: { method?: string; body?: unknown; form?: FormData; guest?: string } = {}): Promise<T> {
  const headers: Record<string, string> = {}
  const token = options.guest ? getGuestToken(options.guest) : getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  let res: Response
  try {
    res = await fetch(path, {
      method: options.method || (options.body !== undefined || options.form ? 'POST' : 'GET'),
      headers,
      body: options.form ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
    })
  } catch {
    throw new ApiError(0, "Can't reach the server. Check that Dopamine is running.")
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401 && token) {
      if (options.guest) setGuestToken(options.guest, null)
      else setToken(null)
    }
    throw new ApiError(res.status, message((data as { detail?: unknown }).detail))
  }
  return data as T
}

export const money = (n: number, currency = '₹') => `${currency}${Math.round(n).toLocaleString('en-IN')}`
