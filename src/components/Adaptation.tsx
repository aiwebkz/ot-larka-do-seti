import { useState } from 'react'
import { DEFAULT_ADAPT_PARAMS, PRICE_ELASTICITY, STORE_KINDS, productById } from '../game/config'
import { availableProducts, expectedDemand, key, resetAdaptation } from '../game/engine'
import type { Game } from '../game/useGame'
import type { AdaptParams, GameState, Store } from '../game/types'
import { LineChart } from './Chart'

const COLORS = ['#f97316', '#2563eb', '#16a34a', '#7c3aed', '#db2777', '#0891b2', '#ca8a04', '#64748b', '#dc2626', '#059669', '#9333ea']

const PARAM_LABEL: Record<keyof AdaptParams, string> = {
  learningRate: 'Скорость обучения (доля изменения за день)',
  forecastAlpha: 'Сглаживание прогноза α',
  targetFill: 'Целевая доля обслуженного спроса',
  minPopularity: 'Мин. популярность',
  maxPopularity: 'Макс. популярность',
}

export function Adaptation({ s, g, store }: { s: GameState; g: Game; store: Store }) {
  const [onlyProduct, setOnlyProduct] = useState('')
  const a = s.adaptation
  const products = availableProducts(s.stage)
  const events = a.events.filter((e) => e.storeId === store.id && (!onlyProduct || e.productId === onlyProduct)).slice(0, 60)

  return (
    <div className="adapt">
      <section className="card">
        <div className="card-head">
          <h3>🧠 Адаптация спроса — «{store.name}»</h3>
          <div className="inline">
            <label className="small">
              <input type="checkbox" checked={a.enabled} onChange={() => g.act((st) => { st.adaptation.enabled = !st.adaptation.enabled })} /> включена
            </label>
            <button
              className="btn tiny danger"
              onClick={() => {
                if (confirm('Сбросить популярность, прогнозы и историю адаптации к начальным значениям? Операции не изменятся.')) {
                  g.act((st) => { resetAdaptation(st); return { ok: true, message: 'Параметры адаптации сброшены' } })
                }
              }}
            >
              ↺ Сбросить адаптацию
            </button>
          </div>
        </div>
        <p className="small">
          Каждый вечер система смотрит, сколько покупателей пришли за товаром и сколько из них его получили, и по какой цене он продавался.
          Довольные покупатели возвращаются — <b>популярность</b> растёт; если товара не было или цена завышена — падает.
          Популярность умножает будущий спрос: <code>спрос = базовый × трафик магазина × популярность × (цена/базовая)<sup>−{PRICE_ELASTICITY}</sup></code>.
          Отдельно обучается <b>прогноз</b> (экспоненциальное среднее спроса, включая неудовлетворённый) — его используют правила «по прогнозу».
          Проведённые операции адаптация не меняет.
        </p>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Товар</th>
                <th className="num">Популярность</th>
                <th className="num">Базовый спрос</th>
                <th className="num">Ожидаемый спрос сейчас</th>
                <th className="num">Прогноз (по истории)</th>
                <th className="num">Дней данных</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const k = key(store.id, p.id)
                const pop = a.popularity[k] ?? 1
                const days = a.trace[k]?.length ?? 0
                return (
                  <tr key={p.id}>
                    <td>{p.emoji} {p.name}</td>
                    <td className="num"><span className={`pop ${pop > 1.02 ? 'up' : pop < 0.98 ? 'down' : ''}`}>{pop.toFixed(2)}</span></td>
                    <td className="num">{(p.baseDemand * STORE_KINDS[store.kind].traffic).toFixed(1)}</td>
                    <td className="num">{expectedDemand(s, store, p.id).toFixed(1)}</td>
                    <td className="num">{(a.forecast[k] ?? 0).toFixed(1)}</td>
                    <td className="num">{days}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h3>📈 Популярность по дням</h3>
        <LineChart
          refLine={1}
          yFormat={(v) => v.toFixed(1)}
          series={products
            .map((p, i) => ({ name: `${p.emoji} ${p.name}`, color: COLORS[i % COLORS.length], points: a.trace[key(store.id, p.id)] ?? [] }))
            .filter((x) => x.points.length > 0)}
        />
      </section>

      <div className="report-grid">
        <section className="card">
          <div className="card-head">
            <h3>🧾 Какие данные что изменили</h3>
            <select value={onlyProduct} onChange={(e) => setOnlyProduct(e.target.value)} aria-label="Товар">
              <option value="">Все товары</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
            </select>
          </div>
          <ul className="adapt-log">
            {events.map((e, i) => (
              <li key={i}>
                <span className="muted">День {e.day}</span> {productById[e.productId].emoji}{' '}
                <b>{e.param === 'popularity' ? 'популярность' : 'прогноз'}</b>{' '}
                {e.before.toFixed(2)} → <b className={e.after > e.before ? 'pos' : 'neg'}>{e.after.toFixed(2)}</b>
                <div className="muted small">{e.reason}</div>
              </li>
            ))}
            {events.length === 0 && <li className="muted">Данных пока нет — закройте хотя бы один день.</li>}
          </ul>
        </section>

        <section className="card">
          <h3>🎛️ Параметры и правила изменения</h3>
          <table className="tbl pl">
            <tbody>
              {(Object.keys(PARAM_LABEL) as (keyof AdaptParams)[]).map((pk) => (
                <tr key={pk}>
                  <td>{PARAM_LABEL[pk]}<div className="muted small">по умолчанию {DEFAULT_ADAPT_PARAMS[pk]}</div></td>
                  <td className="num">
                    <input
                      className="w-num"
                      type="number"
                      step={0.01}
                      value={a.params[pk]}
                      onChange={(e) => g.act((st) => { st.adaptation.params[pk] = Number(e.target.value) })}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="small">
            <li>Обслужено ≥ целевой доли → сигнал +0,3; меньше → (доля − цель) × 2 (например, 50% → −0,8).</li>
            <li>Цена выше базовой на 15%+ → минус (превышение × 1,5); ниже базовой на 5%+ → +0,2.</li>
            <li>Новая популярность = старая × (1 + скорость × сигнал), в пределах [мин; макс].</li>
            <li>Прогноз = прогноз + α × (спрос за день − прогноз), где спрос = продано + не хватило.</li>
            <li>Если за день спроса на товар не было — популярность не меняется.</li>
          </ul>
        </section>
      </div>
    </div>
  )
}
