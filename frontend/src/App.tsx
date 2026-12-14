import { Navigate, Route, Routes } from 'react-router-dom'
import { homeFor, useAuth } from './auth'
import type { ReactNode } from 'react'
import Landing from './pages/Landing'
import { Invite, Login, Signup } from './pages/Auth'
import Site from './pages/customer/Site'
import TableOrder from './pages/customer/TableOrder'
import { PickupOrder, PickupStatus } from './pages/customer/Pickup'
import { GuestAccount, GuestLogin } from './pages/customer/account'
import Receipt from './pages/customer/Receipt'
import { BookingPage, WaitlistPage } from './pages/customer/Guest'
import StaffPortal from './pages/staff/Staff'
import AdminPortal from './pages/admin/Admin'
import './themes/themes'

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
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />
      <Route path="/invite/:token" element={<Invite />} />
      <Route path="/c/:slug" element={<Site />} />
      <Route path="/t/:token" element={<TableOrder />} />
      <Route path="/c/:slug/pickup" element={<PickupOrder />} />
      <Route path="/c/:slug/login" element={<GuestLogin />} />
      <Route path="/c/:slug/account" element={<GuestAccount />} />
      <Route path="/pickup/:token" element={<PickupStatus />} />
      <Route path="/receipt/:token" element={<Receipt />} />
      <Route path="/booking/:token" element={<BookingPage />} />
      <Route path="/waitlist/:token" element={<WaitlistPage />} />
      <Route path="/admin/*" element={<RequireRole roles={['admin']}><AdminPortal /></RequireRole>} />
      <Route path="/staff/*" element={<RequireRole roles={['admin', 'kitchen', 'floor']}><StaffPortal /></RequireRole>} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
