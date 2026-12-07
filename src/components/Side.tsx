import { useState } from 'react'
import { STAGES, STAGE_ORDER } from '../game/config'
import { fmt, nextStep, openStore, transfer, upgradeToShop, withdraw } from '../game/engine'
import type { Game } from '../game/useGame'
import type { GameState, Store } from '../game/types'

export function StagePanel({ s, g, store, revenue }: { s: GameState; g: Game; store: Store; revenue: number }) {
  const step = nextStep(s, revenue, store.id)
  const nextStageId = s.stage === 'kiosk' ? 'shop' : 'chain'
  return (
    <section className="card stage-card">
      <div className="stage-track">
        {STAGE_ORDER.map((id, i) => (
          <div key={id} className={`stage-dot ${STAGE_ORDER.indexOf(s.stage) >= i ? 'done' : ''} ${s.stage === id ? 'current' : ''}`}>
            <span>{STAGES[id].icon}</span>
            <small>{STAGES[id].title}</small>
          </div>
        ))}
      </div>
      {step.action ? (
        <>
          <h3>Следующий шаг: {step.title}</h3>
          <ul className="conds">
            {step.conditions.map((c) => (
              <li key={c.label} className={c.ok ? 'ok' : ''}>
                <div className="cond-row">
                  <span>{c.ok ? '✅' : '⏳'} {c.label}</span>
                  <b>
                    {c.money ? fmt(c.current) : c.current} / {c.money ? fmt(c.target) : c.target}
                  </b>
                </div>
                <div className="bar">
                  <i style={{ width: `${Math.min(100, (c.current / c.target) * 100)}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="muted small">{step.description}</p>
          <details className="small">
            <summary>Что откроется: {STAGES[nextStageId].title}</summary>
            <ul>
              {STAGES[nextStageId].features.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </details>
          <button
            className="btn primary wide"
            disabled={!step.ready}
            onClick={() => g.act((st) => (step.action === 'upgrade' ? upgradeToShop(st) : openStore(st, store.id)))}
          >
            {step.action === 'upgrade' ? '🏗️ Расширить до магазина' : '🏙️ Открыть новый магазин'}
          </button>
        </>
      ) : (
        <p>🏆 Сеть из {s.stores.length} магазинов — максимум в этой версии. Оптимизируйте цены и правила!</p>
      )}
      <details className="small">
        <summary>Сейчас доступно: {STAGES[s.stage].title}</summary>
        <ul>
          {STAGES[s.stage].features.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </details>
    </section>
  )
}

export function MoneyPanel({ s, g, store }: { s: GameState; g: Game; store: Store }) {
  const [amount, setAmount] = useState(5000)
  const [target, setTarget] = useState('')
  const others = s.stores.filter((x) => x.id !== store.id)
  return (
    <section className="card">
      <h3>💼 Деньги</h3>
      <div className="money-split">
        <div>
          <small>Касса «{store.name}»</small>
          <b className={store.cash < 0 ? 'neg' : ''}>{fmt(store.cash)}</b>
        </div>
        <div className="wallet">
          <small>Личные деньги владельца</small>
          <b>{fmt(s.ownerWallet)}</b>
        </div>
      </div>
      <p className="muted small">
        Касса — деньги бизнеса: из неё платятся закупки, аренда и зарплата. Забранные себе деньги уходят из кассы в личный кошелёк и
        больше не участвуют в игре. Это не расход и не уменьшает результат.
      </p>
      <div className="row">
        <input type="number" min={1} step={1000} value={amount} onChange={(e) => setAmount(Number(e.target.value))} aria-label="Сумма" />
        <button className="btn" onClick={() => g.act((st) => withdraw(st, store.id, amount))}>
          👛 Забрать себе
        </button>
      </div>
      {s.stage === 'chain' && others.length > 0 && (
        <div className="row">
          <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Куда перевести">
            <option value="">Перевести в…</option>
            {others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({fmt(o.cash)})
              </option>
            ))}
          </select>
          <button className="btn" disabled={!target} onClick={() => g.act((st) => transfer(st, store.id, target, amount))}>
            ↔ Перевести
          </button>
        </div>
      )}
    </section>
  )
}

const KIND_CLASS = { info: '', auto: 'ev-auto', warn: 'ev-warn', stage: 'ev-stage', adapt: 'ev-adapt' }

export function EventFeed({ s }: { s: GameState }) {
  const [filter, setFilter] = useState<'all' | 'auto' | 'adapt' | 'warn'>('all')
  const list = s.events.filter((e) => filter === 'all' || e.kind === filter).slice(0, 40)
  return (
    <section className="card feed">
      <div className="card-head">
        <h3>📰 События</h3>
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Фильтр событий">
          <option value="all">Все</option>
          <option value="auto">Автоматизация</option>
          <option value="adapt">Адаптация</option>
          <option value="warn">Предупреждения</option>
        </select>
      </div>
      <ul>
        {list.map((e) => (
          <li key={e.id} className={KIND_CLASS[e.kind]}>
            <span className="ev-time">
              Д{e.day} {String(e.hour).padStart(2, '0')}:00
            </span>
            <span>
              {e.icon} {e.text}
            </span>
          </li>
        ))}
        {list.length === 0 && <li className="muted">Пока пусто</li>}
      </ul>
    </section>
  )
}
