import { useState } from 'react'
import { availableProducts, capacityOf, expectedDemand, fmt, key, popularity, purchase, sellManual, setPrice } from '../game/engine'
import type { Game } from '../game/useGame'
import type { GameState, ProductDef, Store } from '../game/types'

function Row({ s, g, store, p }: { s: GameState; g: Game; store: Store; p: ProductDef }) {
  const item = store.inventory[p.id]
  const cap = capacityOf(store)
  const [qty, setQty] = useState(10)
  const [price, setPriceInput] = useState(String(item.price))
  const t = s.today[key(store.id, p.id)]
  const pop = popularity(s, store.id, p.id)
  const forecast = s.adaptation.forecast[key(store.id, p.id)] ?? 0
  const demandNow = expectedDemand(s, store, p.id)
  const margin = item.price - p.cost
  const level = item.qty / cap
  return (
    <tr className={item.qty === 0 ? 'row-out' : level < 0.15 ? 'row-low' : ''}>
      <td>
        <span className="emoji">{p.emoji}</span> {p.name}
      </td>
      <td>
        <div className="stock">
          <b>{item.qty}</b>
          <span className="muted">/{cap}</span>
          <div className="bar small">
            <i style={{ width: `${level * 100}%` }} />
          </div>
        </div>
      </td>
      <td className="num">{fmt(p.cost)}</td>
      <td>
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault()
            g.act((st) => setPrice(st, store.id, p.id, Number(price)))
          }}
        >
          <input className="w-num" type="number" min={1} value={price} onChange={(e) => setPriceInput(e.target.value)} aria-label={`Цена ${p.name}`} />
          {Number(price) !== item.price && <button className="btn tiny">OK</button>}
        </form>
        <small className={margin <= 0 ? 'neg' : 'muted'}>маржа {fmt(margin)}</small>
      </td>
      <td className="num">
        {t?.sold ?? 0}
        {t?.lost ? <small className="neg"> / −{t.lost}</small> : null}
      </td>
      <td className="num" title="Ожидаемый спрос сейчас (с учётом цены и популярности) / прогноз по прошлым дням">
        {demandNow.toFixed(1)} <small className="muted">/ {forecast.toFixed(1)}</small>
      </td>
      <td className="num">
        <span className={`pop ${pop > 1.02 ? 'up' : pop < 0.98 ? 'down' : ''}`}>{pop.toFixed(2)}</span>
      </td>
      <td>
        <div className="inline">
          <input className="w-num" type="number" min={1} value={qty} onChange={(e) => setQty(Number(e.target.value))} aria-label={`Количество ${p.name}`} />
          <button className="btn tiny buy" title={`Заказать у поставщика: −${fmt(qty * p.cost)}`} onClick={() => g.act((st, ctx) => purchase(st, store.id, p.id, qty, 'player', ctx))}>
            🚚 Заказать
          </button>
          <button className="btn tiny sell" title={`Продать покупателю у прилавка: +${fmt(qty * item.price)}`} onClick={() => g.act((st, ctx) => sellManual(st, store.id, p.id, qty, ctx))}>
            💰 Продать
          </button>
        </div>
        <small className="muted">
          заказ {fmt(qty * p.cost)} · продажа {fmt(qty * item.price)}
        </small>
      </td>
    </tr>
  )
}

export function Inventory({ s, g, store }: { s: GameState; g: Game; store: Store }) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<'all' | 'low' | 'out' | 'lost'>('all')
  const cap = capacityOf(store)
  const products = availableProducts(s.stage).filter((p) => {
    const it = store.inventory[p.id]
    if (q && !p.name.toLowerCase().includes(q.toLowerCase())) return false
    if (filter === 'low') return it.qty / cap < 0.15
    if (filter === 'out') return it.qty === 0
    if (filter === 'lost') return (s.today[key(store.id, p.id)]?.lost ?? 0) > 0
    return true
  })
  const stockValue = availableProducts(s.stage).reduce((a, p) => a + store.inventory[p.id].qty * p.cost, 0)
  return (
    <div>
      <div className="toolbar">
        <input type="search" placeholder="🔍 Поиск товара" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Фильтр">
          <option value="all">Все товары</option>
          <option value="low">Мало (&lt;15% полки)</option>
          <option value="out">Нет в наличии</option>
          <option value="lost">Сегодня не хватило</option>
        </select>
        <span className="muted small">Запас по закупочной цене: {fmt(stockValue)}</span>
      </div>
      <div className="table-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Товар</th>
              <th>Остаток</th>
              <th>Закупка</th>
              <th>Цена продажи</th>
              <th title="Продано сегодня / не хватило">Продано сегодня</th>
              <th title="Ожидаемый спрос, шт/день / прогноз по истории">Спрос / прогноз</th>
              <th title="Параметр адаптации: множитель спроса">Популярность</th>
              <th>Действия</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <Row key={p.id} s={s} g={g} store={store} p={p} />
            ))}
            {products.length === 0 && (
              <tr>
                <td colSpan={8} className="muted center">
                  Ничего не найдено
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        Поставщик работает по предоплате: заказ сразу увеличивает остаток и уменьшает кассу. Если денег не хватает — заказ отклоняется
        целиком и в журнал пишется операция «Отказ» без изменения денег и остатков. Заказ сверх вместимости полки урезается.
        Ручная продажа больше остатка отклоняется.
      </p>
    </div>
  )
}
