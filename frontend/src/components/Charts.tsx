import { useState } from 'react'

/*
  Small SVG charts in the cafe's colours. One series is a bar per value; an optional second series is a
  thin line on the same axis (never a second axis). Every mark has a hover tooltip, and a legend shows
  whenever there are two series.
*/
interface BarProps {
  values: number[]
  labels: string[]
  compare?: number[]
  name: string
  compareName?: string
  format?: (n: number) => string
  height?: number
}

export function BarChart({ values, labels, compare, name, compareName, format = n => String(Math.round(n)), height = 200 }: BarProps) {
  const [hover, setHover] = useState<number | null>(null)
  const W = 720, H = height, pad = { l: 44, r: 8, t: 12, b: 24 }
  const max = Math.max(1, ...values, ...(compare || []))
  const nice = Math.pow(10, Math.floor(Math.log10(max)))
  const top = Math.ceil(max / nice) * nice
  const n = values.length
  const step = (W - pad.l - pad.r) / n
  const bw = Math.max(2, step - Math.max(2, step * 0.25))
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / top)
  const ticks = [0, top / 2, top]
  const every = Math.ceil(n / 12)
  return (
    <div className="chart" onMouseLeave={() => setHover(null)}>
      {compare && (
        <div className="chart-legend"><span><i style={{ background: 'var(--chart)' }} />{name}</span><span><i style={{ background: 'var(--chart-2)', height: 2, verticalAlign: 3 }} />{compareName}</span></div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}: ${labels.map((l, i) => `${l} ${format(values[i])}`).join(', ')}`}>
        {ticks.map(t => (
          <g key={t}><line className="grid" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} /><text className="axis" x={pad.l - 6} y={y(t) + 4} textAnchor="end">{format(t)}</text></g>
        ))}
        {values.map((v, i) => {
          const x = pad.l + i * step + (step - bw) / 2
          const h = Math.max(0, H - pad.b - y(v))
          return (
            <g key={i} onMouseEnter={() => setHover(i)}>
              <rect x={pad.l + i * step} y={pad.t} width={step} height={H - pad.t - pad.b} fill="transparent" />
              <path className={`bar ${hover === i ? 'hot' : ''}`} d={h > 0 ? `M${x},${H - pad.b} v${-Math.max(0, h - 4)} q0,-4 4,-4 h${bw - 8} q4,0 4,4 v${Math.max(0, h - 4)} z` : ''} />
              {i % every === 0 && <text className="axis" x={x + bw / 2} y={H - 6} textAnchor="middle">{labels[i]}</text>}
            </g>
          )
        })}
        {compare && (
          <>
            <polyline className="ref" points={compare.map((v, i) => `${pad.l + i * step + step / 2},${y(v)}`).join(' ')} />
            {hover !== null && <circle className="ref-dot" cx={pad.l + hover * step + step / 2} cy={y(compare[hover])} r={4} />}
          </>
        )}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: `${((pad.l + hover * step + step / 2) / W) * 100}%`, top: `${(y(Math.max(values[hover], compare?.[hover] || 0)) / H) * 100}%` }}>
          {labels[hover]}: {format(values[hover])}{compare ? ` · ${compareName} ${format(compare[hover])}` : ''}
        </div>
      )}
    </div>
  )
}

export function Heatmap({ rows, columns, format }: { rows: { label: string; values: (number | null)[] }[]; columns: string[]; format: (n: number) => string }) {
  const max = Math.max(1, ...rows.flatMap(r => r.values.filter((v): v is number => v !== null)))
  return (
    <div className="table-wrap">
      <div className="heat" style={{ gridTemplateColumns: `64px repeat(${columns.length}, minmax(24px, 1fr))`, minWidth: 64 + columns.length * 28 }}>
        <span />
        {columns.map(c => <span key={c} className="muted" style={{ textAlign: 'center' }}>{c}</span>)}
        {rows.map(r => (
          <div key={r.label} style={{ display: 'contents' }}>
            <span>{r.label}</span>
            {r.values.map((v, i) => v === null
              ? <span key={i} className="cell" style={{ background: 'transparent' }} title={`${r.label} ${columns[i]}: closed`} />
              : <span key={i} className="cell" style={{ '--v': (v / max).toFixed(2) } as React.CSSProperties} title={`${r.label} ${columns[i]}: ${format(v)}`} />)}
          </div>
        ))}
      </div>
    </div>
  )
}
