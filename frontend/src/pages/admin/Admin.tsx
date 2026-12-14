import type { ReactNode } from 'react'
import { Route, Routes } from 'react-router-dom'
import AppShell from '../../components/AppShell'
import Dashboard from './Dashboard'
import { ForecastPage, WastePage, WhatIfPage } from './Insights'
import { MenuPage, StockPage } from './Editors'
import { CafePage, StylePage, TablesPage, TeamPage } from './Setup'
import SetupWizard from './Wizard'
import TableCards from './TableCards'
import { ApprovalsPage, PayrollPage } from './Payroll'
import { SuppliersPage } from './Suppliers'
import { GuestsPage } from './Guests'
import { ExpensesPage, ReportsPage } from './Reports'
import { WaitlistPanel } from '../staff/GuestTools'
import { Bookings } from '../staff/Staff'
import { PickupOrders } from '../staff/Pickups'
import './admin.css'

export const ADMIN_NAV = [
  { to: '/admin', label: 'Today', end: true, group: 'Today' },
  { to: '/admin/approvals', label: 'Approvals', group: 'Today' },
  { to: '/admin/bookings', label: 'Bookings', group: 'Today' },
  { to: '/admin/pickups', label: 'Pickup orders', group: 'Today' },
  { to: '/staff', label: 'Kitchen screen', group: 'Today' },
  { to: '/admin/reports', label: 'Reports', group: 'Money' },
  { to: '/admin/forecast', label: 'Forecast', group: 'Money' },
  { to: '/admin/what-if', label: 'Profit what-if', group: 'Money' },
  { to: '/admin/payroll', label: 'Payroll', group: 'Money' },
  { to: '/admin/expenses', label: 'Expenses and closing', group: 'Money' },
  { to: '/admin/menu', label: 'Menu and recipes', group: 'Kitchen and stock' },
  { to: '/admin/stock', label: 'Stock', group: 'Kitchen and stock' },
  { to: '/admin/waste', label: 'Waste and reorders', group: 'Kitchen and stock' },
  { to: '/admin/suppliers', label: 'Suppliers and orders', group: 'Kitchen and stock' },
  { to: '/admin/team', label: 'Staff and shifts', group: 'People and guests' },
  { to: '/admin/guests', label: 'Guests and feedback', group: 'People and guests' },
  { to: '/admin/tables', label: 'Tables and codes', group: 'Your page' },
  { to: '/admin/cafe', label: 'Your cafe page', group: 'Your page' },
  { to: '/admin/style', label: 'Style and layout', group: 'Your page' },
]

export const page = (title: string, el: ReactNode) => <AppShell nav={ADMIN_NAV} title={title}>{el}</AppShell>

export default function AdminPortal() {
  return (
    <Routes>
      <Route index element={page('Today', <Dashboard />)} />
      <Route path="forecast" element={page('Forecast', <ForecastPage />)} />
      <Route path="waste" element={page('Waste and reorders', <WastePage />)} />
      <Route path="what-if" element={page('Profit what-if', <WhatIfPage />)} />
      <Route path="menu" element={page('Menu and recipes', <MenuPage />)} />
      <Route path="stock" element={page('Stock', <StockPage />)} />
      <Route path="suppliers" element={page('Suppliers and orders', <SuppliersPage />)} />
      <Route path="setup" element={<SetupWizard />} />
      <Route path="tables" element={page('Tables and codes', <TablesPage />)} />
      <Route path="tables/print" element={<TableCards />} />
      <Route path="team" element={page('Staff and shifts', <TeamPage />)} />
      <Route path="approvals" element={page('Approvals', <ApprovalsPage />)} />
      <Route path="payroll" element={page('Payroll', <PayrollPage />)} />
      <Route path="bookings" element={page('Bookings', <><WaitlistPanel /><Bookings /></>)} />
      <Route path="pickups" element={page('Pickup orders', <PickupOrders />)} />
      <Route path="reports" element={page('Reports', <ReportsPage />)} />
      <Route path="expenses" element={page('Expenses and closing', <ExpensesPage />)} />
      <Route path="guests" element={page('Guests and feedback', <GuestsPage />)} />
      <Route path="cafe" element={page('Your cafe page', <CafePage />)} />
      <Route path="style" element={page('Style and layout', <StylePage />)} />
    </Routes>
  )
}
