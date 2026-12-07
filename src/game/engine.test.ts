import { describe, expect, it } from 'vitest'
import { NEW_STORE, START_CAPITAL, UPGRADE_TO_SHOP, productById } from './config'
import {
  addRule,
  createInitialState,
  getStore,
  openStore,
  popularity,
  purchase,
  resetAdaptation,
  sellManual,
  setPrice,
  simulateDays,
  tick,
  totalRevenue,
  transfer,
  upgradeToShop,
  withdraw,
} from './engine'
import { periodReport, reconcile } from './reconcile'

const fresh = () => createInitialState(42)

describe('базовые операции', () => {
  it('поставка увеличивает запас и уменьшает деньги', () => {
    const s = fresh()
    const r = purchase(s, 'S1', 'water', 30)
    expect(r.ok).toBe(true)
    const st = getStore(s, 'S1')
    expect(st.inventory.water.qty).toBe(30)
    expect(st.cash).toBe(START_CAPITAL - 30 * productById.water.cost)
  })

  it('продажа уменьшает запас и увеличивает деньги', () => {
    const s = fresh()
    purchase(s, 'S1', 'water', 10)
    const cash = getStore(s, 'S1').cash
    const r = sellManual(s, 'S1', 'water', 3)
    expect(r.ok).toBe(true)
    expect(getStore(s, 'S1').inventory.water.qty).toBe(7)
    expect(getStore(s, 'S1').cash).toBe(cash + 3 * 200)
  })

  it('нельзя продать отсутствующий товар — операция отклоняется без изменений', () => {
    const s = fresh()
    const r = sellManual(s, 'S1', 'chips', 1)
    expect(r.ok).toBe(false)
    expect(r.op?.type).toBe('rejected')
    expect(getStore(s, 'S1').cash).toBe(START_CAPITAL)
    expect(getStore(s, 'S1').inventory.chips.qty).toBe(0)
  })

  it('заказ без денег отклоняется целиком (предоплата)', () => {
    const s = fresh()
    const r = purchase(s, 'S1', 'coffee', 60) // 18 000 > 15 000
    expect(r.ok).toBe(false)
    expect(getStore(s, 'S1').cash).toBe(START_CAPITAL)
    expect(getStore(s, 'S1').inventory.coffee.qty).toBe(0)
  })

  it('заказ обрезается вместимостью полки', () => {
    const s = fresh()
    const r = purchase(s, 'S1', 'gum', 100)
    expect(r.ok).toBe(true)
    expect(getStore(s, 'S1').inventory.gum.qty).toBe(60)
  })

  it('изъятие владельца учитывается отдельно и не больше кассы', () => {
    const s = fresh()
    expect(withdraw(s, 'S1', 1e9).ok).toBe(false)
    expect(withdraw(s, 'S1', 5000).ok).toBe(true)
    expect(s.ownerWallet).toBe(5000)
    expect(getStore(s, 'S1').cash).toBe(START_CAPITAL - 5000)
  })

  it('смена цены логируется и не двигает деньги', () => {
    const s = fresh()
    const r = setPrice(s, 'S1', 'water', 250)
    expect(r.ok).toBe(true)
    expect(r.op?.cashDelta).toBe(0)
    expect(getStore(s, 'S1').inventory.water.price).toBe(250)
  })
})

describe('автоматизация', () => {
  it('правило дозаказывает при низком остатке и помечается как auto', () => {
    const s = fresh()
    addRule(s, {
      enabled: true, storeId: 'S1', productId: 'water', thresholdMode: 'fixed', threshold: 5,
      orderMode: 'up_to', amount: 40, onLowCash: 'partial', cashReserve: 0,
    })
    // правило сработало сразу: остаток 0 ≤ 5
    expect(getStore(s, 'S1').inventory.water.qty).toBe(40)
    const auto = s.ops.filter((o) => o.source === 'auto' && o.type === 'purchase')
    expect(auto).toHaveLength(1)
    expect(auto[0].ruleId).toBe('1')
    expect(s.rules[0].triggers).toBe(1)
  })

  it('при нехватке денег с режимом skip пишет один отказ в день', () => {
    const s = fresh()
    withdraw(s, 'S1', START_CAPITAL - 100)
    addRule(s, {
      enabled: true, storeId: 'S1', productId: 'coffee', thresholdMode: 'fixed', threshold: 5,
      orderMode: 'fixed', amount: 10, onLowCash: 'skip', cashReserve: 0,
    })
    tick(s)
    tick(s)
    const rej = s.ops.filter((o) => o.type === 'rejected' && o.source === 'auto')
    expect(rej).toHaveLength(1)
  })

  it('на этапе ларька только одно правило', () => {
    const s = fresh()
    const base = { enabled: true, storeId: 'S1', productId: 'water', thresholdMode: 'fixed' as const, threshold: 1, orderMode: 'fixed' as const, amount: 1, onLowCash: 'skip' as const, cashReserve: 0 }
    expect(addRule(s, base).ok).toBe(true)
    expect(addRule(s, base).ok).toBe(false)
  })
})

describe('большой поток операций и сверка', () => {
  it('после 30 дней симуляции итоги сходятся с журналом', () => {
    const s = fresh()
    addRule(s, { enabled: true, storeId: 'S1', productId: 'all', thresholdMode: 'fixed', threshold: 8, orderMode: 'up_to', amount: 50, onLowCash: 'partial', cashReserve: 2000 })
    for (const pid of ['water', 'gum', 'chips', 'coffee']) purchase(s, 'S1', pid, 20)
    const res = simulateDays(s, 30)
    expect(res.ops).toBeGreaterThan(1000)
    withdraw(s, 'S1', 1000)
    const rec = reconcile(s)
    expect(rec.ok).toBe(true)
    const rep = periodReport(s, 'all', 1, s.day)
    expect(rep.cashEnd).toBeCloseTo(rep.cashEndFromFormula, 6)
    expect(rep.cashEnd).toBeCloseTo(getStore(s, 'S1').cash, 6)
    expect(rep.withdrawals).toBe(1000)
  })

  it('отчёт за подпериод согласуется: касса на конец = на начало + движение', () => {
    const s = fresh()
    for (const pid of ['water', 'gum', 'chips', 'coffee']) purchase(s, 'S1', pid, 25)
    simulateDays(s, 5)
    const a = periodReport(s, 'all', 1, 2)
    const b = periodReport(s, 'all', 3, 5)
    expect(b.cashStart).toBeCloseTo(a.cashEnd, 6)
    expect(b.cashEnd).toBeCloseTo(b.cashEndFromFormula, 6)
  })
})

describe('развитие', () => {
  it('ларёк → магазин → сеть', () => {
    const s = fresh()
    expect(upgradeToShop(s).ok).toBe(false)
    addRule(s, { enabled: true, storeId: 'S1', productId: 'all', thresholdMode: 'fixed', threshold: 10, orderMode: 'up_to', amount: 55, onLowCash: 'partial', cashReserve: 3000 })
    let guard = 0
    while (!upgradeToShop(s).ok && guard++ < 60) simulateDays(s, 1)
    expect(s.stage).toBe('shop')
    expect(totalRevenue(s)).toBeGreaterThanOrEqual(UPGRADE_TO_SHOP.revenue)
    expect(getStore(s, 'S1').inventory.bread).toBeDefined()
    // в магазине можно больше правил
    addRule(s, { enabled: true, storeId: 'S1', productId: 'all', thresholdMode: 'forecast', threshold: 1, orderMode: 'forecast', amount: 2, onLowCash: 'partial', cashReserve: 5000 })
    guard = 0
    while (!openStore(s, 'S1').ok && guard++ < 120) simulateDays(s, 1)
    expect(s.stage).toBe('chain')
    expect(s.stores).toHaveLength(2)
    expect(getStore(s, 'S2').cash).toBe(NEW_STORE.startCash)
    expect(transfer(s, 'S1', 'S2', 1000).ok).toBe(true)
    expect(reconcile(s).ok).toBe(true)
  })
})

describe('адаптация', () => {
  it('дефицит снижает популярность, хорошее обслуживание повышает; сброс возвращает 1.0', () => {
    const s = fresh()
    // вода всегда в наличии, жвачки нет совсем
    addRule(s, { enabled: true, storeId: 'S1', productId: 'water', thresholdMode: 'fixed', threshold: 20, orderMode: 'up_to', amount: 60, onLowCash: 'partial', cashReserve: 0 })
    simulateDays(s, 5)
    expect(popularity(s, 'S1', 'water')).toBeGreaterThan(1)
    expect(popularity(s, 'S1', 'gum')).toBeLessThan(1)
    const opsBefore = s.ops.length
    const lastOp = JSON.stringify(s.ops[s.ops.length - 1])
    resetAdaptation(s)
    expect(popularity(s, 'S1', 'water')).toBe(1)
    expect(popularity(s, 'S1', 'gum')).toBe(1)
    // проведённые операции не изменились
    expect(s.ops.length).toBe(opsBefore)
    expect(JSON.stringify(s.ops[s.ops.length - 1])).toBe(lastOp)
  })

  it('высокая цена снижает популярность', () => {
    const s = fresh()
    setPrice(s, 'S1', 'chips', 700)
    addRule(s, { enabled: true, storeId: 'S1', productId: 'chips', thresholdMode: 'fixed', threshold: 20, orderMode: 'up_to', amount: 60, onLowCash: 'partial', cashReserve: 0 })
    simulateDays(s, 5)
    expect(popularity(s, 'S1', 'chips')).toBeLessThan(1)
  })

  it('прогноз спроса подстраивается под наблюдения', () => {
    const s = fresh()
    const f0 = s.adaptation.forecast['S1:gum']
    simulateDays(s, 3)
    expect(s.adaptation.forecast['S1:gum']).not.toBe(f0)
  })
})
