import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, ApiError, money } from '../../api'
import '../../themes/themes'
import './receipt.css'

interface ReceiptData {
  cafe: { name: string; address: string; gstin: string; currency: string; gst_rate: number; gst_included: boolean; theme: string }
  receipt_no: string; at: string; method: string; note: string; table: number | null; customer: string
  lines: { name: string; options: string[]; quantity: number; amount: number; voided: boolean }[]
  discount: number; bill_total: number; bill_tax: number; amount: number; tax: number; split: boolean
}

const METHOD: Record<string, string> = { upi: 'UPI', card: 'Card', cash: 'Cash' }

/** A receipt for one payment. Print it, or save it as a PDF from the print dialog. */
export default function Receipt() {
  const { token } = useParams()
  const [r, setR] = useState<ReceiptData | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api<ReceiptData>(`/api/public/receipts/${token}`).then(d => { setR(d); document.title = `Receipt ${d.receipt_no}` }).catch((e: ApiError) => setError(e.message)) }, [token])
  if (error) return <main className="plain"><h1>{error}</h1></main>
  if (!r) return <main className="plain" aria-busy="true"><p>Loading…</p></main>
  const c = r.cafe.currency
  const refund = r.amount < 0
  const half = Math.abs(r.tax) / 2
  return (
    <div className="rc-page" data-theme={r.cafe.theme}>
      <article className="rc">
        <header>
          <h1>{r.cafe.name}</h1>
          {r.cafe.address && <p>{r.cafe.address}</p>}
          {r.cafe.gstin && <p>GSTIN {r.cafe.gstin}</p>}
        </header>
        <p className="rc-meta">{refund ? 'Refund' : 'Receipt'} {r.receipt_no}<br />
          {new Date(r.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}<br />
          {r.table ? `Table ${r.table}` : r.customer ? `Pickup for ${r.customer}` : ''}</p>
        {!refund && (
          <table>
            <tbody>{r.lines.map((l, i) => (
              <tr key={i} className={l.voided ? 'void' : ''}><td>{l.quantity} × {l.name}{l.options.length ? ` (${l.options.join(', ')})` : ''}{l.voided ? ', taken off' : ''}</td><td>{money(l.amount, c)}</td></tr>
            ))}</tbody>
          </table>
        )}
        <dl>
          {!refund && r.discount > 0 && <><dt>Discount</dt><dd>−{money(r.discount, c)}</dd></>}
          {!refund && <><dt>Bill total</dt><dd>{money(r.bill_total, c)}</dd></>}
          {r.split && <><dt>This share</dt><dd>{money(r.amount, c)}</dd></>}
          <dt>CGST {r.cafe.gst_rate / 2}%</dt><dd>{money(half, c)}</dd>
          <dt>SGST {r.cafe.gst_rate / 2}%</dt><dd>{money(half, c)}</dd>
          <dt className="rc-total">{refund ? 'Refunded' : 'Paid'} by {METHOD[r.method] || r.method}</dt><dd className="rc-total">{money(Math.abs(r.amount), c)}</dd>
        </dl>
        {refund && <p className="rc-note">{r.note}</p>}
        <p className="rc-note">{r.cafe.gst_included ? 'Prices include GST.' : 'GST is added to menu prices.'} This is a demo receipt: no money moved.</p>
      </article>
      <button className="rc-print" onClick={() => print()}>Print or save as PDF</button>
    </div>
  )
}
