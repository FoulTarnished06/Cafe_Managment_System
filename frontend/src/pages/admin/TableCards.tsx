import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../../hooks'
import '../../themes/themes'
import type { AdminCafe } from '../../types'
import './cards.css'

interface Table { id: number; number: number; seats: number; token: string }

function Card({ t, cafe }: { t: Table; cafe: AdminCafe }) {
  const url = `${location.origin}/t/${t.token}`
  const [src, setSrc] = useState('')
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 480, color: { dark: '#000000', light: '#ffffff' } }).then(setSrc) }, [url])
  return (
    <article className="tc">
      <header>
        <span className="tc-cafe">{cafe.name}</span>
        <b className="tc-num">Table {t.number}</b>
      </header>
      <div className="tc-qr">{src && <img src={src} alt={`Code for table ${t.number}`} />}</div>
      <p className="tc-how">Point your phone camera at the code to see the menu, order and pay from this table.</p>
      <p className="tc-url">{location.host}/c/{cafe.slug}</p>
    </article>
  )
}

/** Printable cards, one per table, in the cafe's style. The browser's print dialog can also save them as a PDF. */
export default function TableCards() {
  const cafe = useApi<AdminCafe>('/api/admin/cafe')
  const tables = useApi<Table[]>('/api/admin/tables')
  useEffect(() => { document.title = 'Table cards' }, [])
  if (!cafe.data || !tables.data) return <main className="plain" aria-busy="true"><p>Loading…</p></main>
  return (
    <div className="tc-page" data-theme={cafe.data.live_theme}>
      <div className="tc-bar no-print">
        <p>{tables.data.length} cards, four to an A4 page. In the print dialog, pick your printer or <b>Save as PDF</b>.</p>
        <div className="tc-actions">
          <Link to="/admin/tables">Back to tables</Link>
          <button className="tc-btn" onClick={() => print()}>Print the cards</button>
        </div>
      </div>
      <div className="tc-grid">{tables.data.map(t => <Card key={t.id} t={t} cafe={cafe.data!} />)}</div>
    </div>
  )
}
