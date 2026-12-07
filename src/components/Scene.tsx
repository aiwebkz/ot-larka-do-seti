import { useEffect } from 'react'
import { availableProducts, capacityOf } from '../game/engine'
import type { GameState, Store, VisualEvent } from '../game/types'

function skyFor(hour: number) {
  if (hour <= 9) return 'linear-gradient(#ffd8a8, #fff1dc)'
  if (hour >= 19) return 'linear-gradient(#5b6fb3, #f6b48f)'
  return 'linear-gradient(#9fd3ff, #e8f6ff)'
}

function VisualItem({ v, index, onDone }: { v: VisualEvent; index: number; onDone: (id: number) => void }) {
  useEffect(() => {
    const t = window.setTimeout(() => onDone(v.id), 3600 + (v.delay ?? 0))
    return () => window.clearTimeout(t)
  }, [v.id, v.delay, onDone])
  return (
    <div className={`vis vis-${v.kind}`} style={{ animationDelay: `${v.delay ?? 0}ms`, marginBottom: (index % 3) * 10 }}>
      {v.kind === 'truck' ? (
        <>
          <span className="truck">🚚</span>
          <span className="bubble">{v.text}</span>
        </>
      ) : v.kind === 'coins' ? (
        <span className="coins">🪙 {v.text}</span>
      ) : (
        <>
          <span className="bubble">{v.text.split(' ').slice(1).join(' ')}</span>
          <span className="face">{v.text.split(' ')[0]}</span>
        </>
      )}
    </div>
  )
}

export function Scene({ s, store, visuals, onDone }: { s: GameState; store: Store; visuals: VisualEvent[]; onDone: (id: number) => void }) {
  const products = availableProducts(s.stage)
  const cap = capacityOf(store)
  const mine = visuals.filter((v) => v.storeId === store.id)
  const empty = products.filter((p) => store.inventory[p.id]?.qty === 0).length
  return (
    <div className="scene" style={{ background: skyFor(s.hour) }} aria-label="Сцена магазина">
      <div className="sun" style={{ left: `${((s.hour - 8) / 14) * 90 + 3}%` }}>
        {s.hour >= 19 ? '🌙' : '☀️'}
      </div>
      <div className="city">🏢🏬🏢</div>
      <div className={`building building-${store.kind}`}>
        <div className="sign">
          {store.kind === 'kiosk' ? '🛖' : '🏪'} {store.name}
        </div>
        <div className="awning" />
        <div className="shelves">
          {products.map((p) => {
            const q = store.inventory[p.id]?.qty ?? 0
            const level = q / cap
            return (
              <div key={p.id} className={`shelf-item ${q === 0 ? 'out' : level < 0.15 ? 'low' : ''}`} title={`${p.name}: ${q} шт`}>
                <span>{p.emoji}</span>
                <i style={{ height: `${Math.min(100, level * 100)}%` }} />
              </div>
            )
          })}
        </div>
        {store.kind === 'shop' && <div className="door">🚪</div>}
      </div>
      <div className="ground" />
      <div className="visuals">
        {mine.slice(-24).map((v, i) => (
          <VisualItem key={v.id} v={v} index={i} onDone={onDone} />
        ))}
      </div>
      {empty > 0 && (
        <div className="scene-hint">
          {empty === products.length
            ? '📦 Полки пусты — закажите товар у поставщика во вкладке «Склад»'
            : `⚠️ Нет в наличии: ${empty} поз. — покупатели уходят`}
        </div>
      )}
    </div>
  )
}
