// Сверка состояния с журналом операций и отчёт о результате за период.
import { productById } from './config'
import type { GameState, Operation } from './types'

export interface StoreCheck {
  storeId: string
  name: string
  cashState: number
  cashFromOps: number
  stock: { productId: string; state: number; fromOps: number }[]
  chainBreaks: number
  ok: boolean
}

export interface ReconcileResult {
  stores: StoreCheck[]
  ownerState: number
  ownerFromOps: number
  ok: boolean
  opsChecked: number
}

/** Пересчитывает кассы, остатки и личные деньги из журнала и сравнивает с текущим состоянием. */
export function reconcile(s: GameState): ReconcileResult {
  const stores: StoreCheck[] = s.stores.map((st) => {
    let cash = 0
    let breaks = 0
    let prevAfter: number | null = null
    const stock: Record<string, number> = {}
    for (const op of s.ops) {
      if (op.storeId !== st.id) continue
      cash += op.cashDelta
      if (prevAfter !== null && op.cashBefore !== prevAfter) breaks++
      if (op.cashAfter !== op.cashBefore + op.cashDelta) breaks++
      prevAfter = op.cashAfter
      for (const l of op.lines) stock[l.productId] = (stock[l.productId] ?? 0) + (l.stockAfter - l.stockBefore)
    }
    const stockRows = Object.entries(st.inventory).map(([pid, it]) => ({ productId: pid, state: it.qty, fromOps: stock[pid] ?? 0 }))
    const ok = Math.abs(cash - st.cash) < 0.01 && breaks === 0 && stockRows.every((r) => r.state === r.fromOps)
    return { storeId: st.id, name: st.name, cashState: st.cash, cashFromOps: cash, stock: stockRows, chainBreaks: breaks, ok }
  })
  const ownerFromOps = s.ops.reduce((a, o) => a + o.ownerDelta, 0)
  return {
    stores,
    ownerState: s.ownerWallet,
    ownerFromOps,
    ok: stores.every((x) => x.ok) && Math.abs(ownerFromOps - s.ownerWallet) < 0.01,
    opsChecked: s.ops.length,
  }
}

export interface PeriodReport {
  fromDay: number
  toDay: number
  cashStart: number
  revenue: number
  cogs: number
  purchases: number
  rent: number
  salary: number
  operatingResult: number
  investments: number
  capital: number
  transfersNet: number
  withdrawals: number
  cashEnd: number
  cashEndFromFormula: number
  salesCount: number
  unitsSold: number
  opsCount: number
}

/**
 * Отчёт за дни [fromDay..toDay] по одному магазину или по всей сети.
 * Операционный результат = выручка − закупки − аренда − зарплата (кассовый метод).
 * Инвестиции (расширение, открытие магазинов), вклад капитала, переводы и
 * изъятия владельца в результат НЕ входят, но участвуют в движении кассы.
 */
export function periodReport(s: GameState, storeId: string | 'all', fromDay: number, toDay: number): PeriodReport {
  const r: PeriodReport = {
    fromDay, toDay, cashStart: 0, revenue: 0, cogs: 0, purchases: 0, rent: 0, salary: 0, operatingResult: 0,
    investments: 0, capital: 0, transfersNet: 0, withdrawals: 0, cashEnd: 0, cashEndFromFormula: 0,
    salesCount: 0, unitsSold: 0, opsCount: 0,
  }
  const match = (op: Operation) => storeId === 'all' || op.storeId === storeId
  for (const op of s.ops) {
    if (!match(op)) continue
    if (op.day < fromDay) {
      r.cashStart += op.cashDelta
      continue
    }
    if (op.day > toDay) continue
    r.opsCount++
    r.cashEnd += op.cashDelta
    switch (op.type) {
      case 'sale':
        r.revenue += op.cashDelta
        r.salesCount++
        for (const l of op.lines) {
          r.unitsSold += l.qty
          r.cogs += l.qty * productById[l.productId].cost
        }
        break
      case 'purchase':
        r.purchases += -op.cashDelta
        break
      case 'expense':
        if (op.expenseKind === 'salary') r.salary += -op.cashDelta
        else r.rent += -op.cashDelta
        break
      case 'upgrade':
      case 'open_store':
        r.investments += -op.cashDelta
        break
      case 'capital':
        r.capital += op.cashDelta
        break
      case 'transfer_in':
      case 'transfer_out':
        r.transfersNet += op.cashDelta
        break
      case 'withdrawal':
        r.withdrawals += -op.cashDelta
        break
    }
  }
  r.cashEnd += r.cashStart
  r.operatingResult = r.revenue - r.purchases - r.rent - r.salary
  r.cashEndFromFormula = r.cashStart + r.capital + r.operatingResult - r.investments + r.transfersNet - r.withdrawals
  return r
}

export interface DayPoint {
  day: number
  revenue: number
  result: number
}

export function dailySeries(s: GameState, storeId: string | 'all'): DayPoint[] {
  const map = new Map<number, DayPoint>()
  for (const op of s.ops) {
    if (storeId !== 'all' && op.storeId !== storeId) continue
    const p = map.get(op.day) ?? { day: op.day, revenue: 0, result: 0 }
    if (op.type === 'sale') {
      p.revenue += op.cashDelta
      p.result += op.cashDelta
    } else if (op.type === 'purchase' || op.type === 'expense') p.result += op.cashDelta
    map.set(op.day, p)
  }
  return [...map.values()].sort((a, b) => a.day - b.day)
}
