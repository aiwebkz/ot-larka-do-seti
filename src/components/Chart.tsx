// Минимальный SVG-график без зависимостей.
export interface Series {
  name: string
  color: string
  points: [number, number][]
  dashed?: boolean
}

export function LineChart({ series, height = 180, yFormat = (v: number) => String(Math.round(v)), refLine }: {
  series: Series[]
  height?: number
  yFormat?: (v: number) => string
  refLine?: number
}) {
  const W = 600
  const H = height
  const pad = { l: 56, r: 10, t: 10, b: 22 }
  const all = series.flatMap((s) => s.points)
  if (all.length < 2) return <div className="muted small chart-empty">Недостаточно данных — сыграйте хотя бы пару дней</div>
  const xs = all.map((p) => p[0])
  const ys = all.map((p) => p[1]).concat(refLine !== undefined ? [refLine] : [])
  const x0 = Math.min(...xs), x1 = Math.max(...xs)
  let y0 = Math.min(0, ...ys), y1 = Math.max(...ys)
  if (y1 === y0) y1 = y0 + 1
  const pad5 = (y1 - y0) * 0.05
  y0 -= y0 < 0 ? pad5 : 0
  y1 += pad5
  const sx = (x: number) => pad.l + ((x - x0) / Math.max(1, x1 - x0)) * (W - pad.l - pad.r)
  const sy = (y: number) => pad.t + (1 - (y - y0) / (y1 - y0)) * (H - pad.t - pad.b)
  const ticks = [y0, (y0 + y1) / 2, y1]
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img">
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} stroke="#e5e0d5" />
            <text x={pad.l - 6} y={sy(t) + 4} textAnchor="end" fontSize="11" fill="#7a7468">{yFormat(t)}</text>
          </g>
        ))}
        {y0 < 0 && <line x1={pad.l} x2={W - pad.r} y1={sy(0)} y2={sy(0)} stroke="#9a9384" />}
        {refLine !== undefined && <line x1={pad.l} x2={W - pad.r} y1={sy(refLine)} y2={sy(refLine)} stroke="#9a9384" strokeDasharray="4 4" />}
        <text x={pad.l} y={H - 4} fontSize="11" fill="#7a7468">день {x0}</text>
        <text x={W - pad.r} y={H - 4} fontSize="11" fill="#7a7468" textAnchor="end">день {x1}</text>
        {series.map((s) => (
          <polyline
            key={s.name}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeDasharray={s.dashed ? '5 4' : undefined}
            vectorEffect="non-scaling-stroke"
            points={s.points.map((p) => `${sx(p[0])},${sy(p[1])}`).join(' ')}
          />
        ))}
      </svg>
      <div className="legend">
        {series.map((s) => (
          <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>
        ))}
      </div>
    </div>
  )
}
