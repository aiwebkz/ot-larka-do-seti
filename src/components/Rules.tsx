import { useState } from 'react'
import { STAGES } from '../game/config'
import { addRule, availableProducts, fmt, ruleLabel, runRules } from '../game/engine'
import type { Game } from '../game/useGame'
import type { GameState, OrderMode, Rule, ThresholdMode } from '../game/types'
import { OP_LABEL } from './Operations'
import { productById } from '../game/config'

export function Rules({ s, g, storeId }: { s: GameState; g: Game; storeId: string }) {
  const [form, setForm] = useState<Omit<Rule, 'id' | 'triggers'>>({
    enabled: true,
    storeId,
    productId: 'water',
    thresholdMode: 'fixed',
    threshold: 5,
    orderMode: 'up_to',
    amount: 40,
    onLowCash: 'partial',
    cashReserve: 2000,
  })
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }))
  const max = STAGES[s.stage].maxRules
  const autoOps = s.ops.filter((o) => o.source === 'auto').slice(-15).reverse()

  return (
    <div className="rules">
      <section className="card">
        <h3>➕ Новое правило автозаказа <small className="muted">({s.rules.length}/{max} на этапе «{STAGES[s.stage].title}»)</small></h3>
        <div className="rule-form">
          <label>
            Магазин
            <select value={form.storeId} onChange={(e) => set('storeId', e.target.value)}>
              {s.stores.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              {s.stage === 'chain' && <option value="all">Все магазины сети</option>}
            </select>
          </label>
          <label>
            Товар
            <select value={form.productId} onChange={(e) => set('productId', e.target.value)}>
              <option value="all">Любой товар</option>
              {availableProducts(s.stage).map((p) => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
            </select>
          </label>
          <label>
            Когда
            <select value={form.thresholdMode} onChange={(e) => set('thresholdMode', e.target.value as ThresholdMode)}>
              <option value="fixed">остаток ≤ N шт</option>
              <option value="forecast" disabled={s.stage === 'kiosk'}>остаток &lt; прогноза на N дней{s.stage === 'kiosk' ? ' (с этапа «Магазин»)' : ''}</option>
            </select>
          </label>
          <label>
            N
            <input type="number" min={0} step={form.thresholdMode === 'forecast' ? 0.5 : 1} value={form.threshold} onChange={(e) => set('threshold', Number(e.target.value))} />
          </label>
          <label>
            Что сделать
            <select value={form.orderMode} onChange={(e) => set('orderMode', e.target.value as OrderMode)}>
              <option value="fixed">заказать M шт</option>
              <option value="up_to">дозаказать до M шт</option>
              <option value="forecast" disabled={s.stage === 'kiosk'}>заказать на M дней прогноза</option>
            </select>
          </label>
          <label>
            M
            <input type="number" min={1} value={form.amount} onChange={(e) => set('amount', Number(e.target.value))} />
          </label>
          <label>
            Не тратить ниже, ₸
            <input type="number" min={0} step={500} value={form.cashReserve} onChange={(e) => set('cashReserve', Number(e.target.value))} />
          </label>
          <label>
            Если денег мало
            <select value={form.onLowCash} onChange={(e) => set('onLowCash', e.target.value as 'partial' | 'skip')}>
              <option value="partial">заказать сколько хватит</option>
              <option value="skip">пропустить до завтра</option>
            </select>
          </label>
        </div>
        <p className="preview">{ruleLabel({ ...form, id: '?', triggers: 0 }, s.stores)}</p>
        <button className="btn primary" disabled={s.rules.length >= max} onClick={() => g.act((st) => addRule(st, form))}>
          Добавить правило
        </button>
        <p className="muted small">
          Правила проверяются после каждого игрового часа, сразу после добавления и в пакетной генерации. Резерв кассы оставляет деньги
          на аренду. Каждое срабатывание создаёт операцию «Поставка» с источником «Автоправило #N» и событие в ленте.
        </p>
      </section>

      <section className="card">
        <h3>⚙️ Правила</h3>
        {s.rules.length === 0 && <p className="muted">Правил пока нет. Например: «Вода ≤ 5 шт → дозаказать до 40».</p>}
        <ul className="rule-list">
          {s.rules.map((r) => (
            <li key={r.id} className={r.enabled ? '' : 'disabled'}>
              <div>
                <b>#{r.id}</b> {ruleLabel(r, s.stores)}
                <div className="muted small">
                  резерв {fmt(r.cashReserve)} · при нехватке: {r.onLowCash === 'partial' ? 'сколько хватит' : 'пропуск'} · сработало{' '}
                  <b>{r.triggers}</b> раз
                </div>
              </div>
              <div className="inline">
                <button
                  className="btn tiny"
                  onClick={() =>
                    g.act((st) => {
                      const rr = st.rules.find((x) => x.id === r.id)!
                      rr.enabled = !rr.enabled
                      if (rr.enabled) runRules(st)
                    })
                  }
                >
                  {r.enabled ? '⏸ Выключить' : '▶ Включить'}
                </button>
                <button className="btn tiny ghost" onClick={() => g.act((st) => { st.rules = st.rules.filter((x) => x.id !== r.id) })}>
                  🗑
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h3>🕒 Последние срабатывания</h3>
        <ul className="auto-log">
          {autoOps.map((o) => (
            <li key={o.id} className={o.type === 'rejected' ? 'neg' : ''}>
              <span className="muted">Д{o.day} {String(o.hour).padStart(2, '0')}:00 · №{o.id}</span> {OP_LABEL[o.type]} #{o.ruleId}:{' '}
              {o.lines.map((l) => `${productById[l.productId].emoji} ${l.stockBefore}→${l.stockAfter}`).join(', ')}
              {o.cashDelta ? ` · касса ${fmt(o.cashBefore)} → ${fmt(o.cashAfter)}` : ` · ${o.note}`}
            </li>
          ))}
          {autoOps.length === 0 && <li className="muted">Ещё не срабатывали</li>}
        </ul>
      </section>
    </div>
  )
}
