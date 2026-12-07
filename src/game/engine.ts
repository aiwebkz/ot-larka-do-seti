// Игровой движок. Все функции работают с изменяемым GameState (s) и
// не зависят от React — это позволяет тестировать их в vitest и быстро
// генерировать тысячи операций.
//
// Ключевой инвариант: касса и остатки меняются ТОЛЬКО через applyOp().
// Поэтому сумма cashDelta всех операций = касса магазина, а сумма
// (stockAfter − stockBefore) по строкам = остаток товара.

import {
  CLOSE_HOUR,
  CURRENCY,
  CUSTOMER_EMOJI,
  DEFAULT_ADAPT_PARAMS,
  HOUR_WEIGHTS,
  HOUR_WEIGHT_SUM,
  NEW_STORE,
  OPEN_HOUR,
  PRICE_ELASTICITY,
  PRODUCTS,
  STAGES,
  STAGE_ORDER,
  START_CAPITAL,
  STORE_KINDS,
  UPGRADE_TO_CHAIN,
  UPGRADE_TO_SHOP,
  productById,
} from './config'
import type {
  GameEvent,
  GameState,
  OpSource,
  OpType,
  Operation,
  ProductDef,
  Rule,
  StageId,
  Store,
  VisualEvent,
} from './types'

export interface Ctx {
  visuals?: VisualEvent[]
  batch?: number
}

export interface ActionResult {
  ok: boolean
  message: string
  op?: Operation
}

// ---------- утилиты ----------

export const fmt = (n: number) => `${(Math.round(n) || 0).toLocaleString('ru-RU')} ${CURRENCY}`
export const key = (storeId: string, productId: string) => `${storeId}:${productId}`
const round2 = (n: number) => Math.round(n * 100) / 100

/** mulberry32: детерминированный ГСЧ, состояние хранится в s.rng */
export function rand(s: GameState): number {
  s.rng = (s.rng + 0x6d2b79f5) | 0
  let t = s.rng
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function poisson(s: GameState, lambda: number): number {
  if (lambda <= 0) return 0
  if (lambda > 40) {
    // нормальное приближение
    const u = Math.max(1e-9, rand(s))
    const v = rand(s)
    const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
    return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * z))
  }
  const L = Math.exp(-lambda)
  let k = 0
  let p = 1
  do {
    k++
    p *= rand(s)
  } while (p > L)
  return k - 1
}

export const stageIndex = (st: StageId) => STAGE_ORDER.indexOf(st)

export function availableProducts(stage: StageId): ProductDef[] {
  return PRODUCTS.filter((p) => stageIndex(p.minStage) <= stageIndex(stage))
}

export function getStore(s: GameState, id: string): Store {
  const st = s.stores.find((x) => x.id === id)
  if (!st) throw new Error(`Нет магазина ${id}`)
  return st
}

export function capacityOf(store: Store) {
  return STORE_KINDS[store.kind].capacity
}

function addEvent(s: GameState, icon: string, text: string, kind: GameEvent['kind']) {
  s.events.unshift({ id: s.nextEventId++, day: s.day, hour: s.hour, icon, text, kind })
  if (s.events.length > 300) s.events.length = 300
}

let visualId = 1
function visual(ctx: Ctx, ev: Omit<VisualEvent, 'id'>) {
  if (ctx.visuals) ctx.visuals.push({ ...ev, id: visualId++ })
}

// ---------- создание игры ----------

export function createInitialState(seed = Date.now()): GameState {
  const s: GameState = {
    version: 1,
    day: 1,
    hour: OPEN_HOUR,
    stage: 'kiosk',
    stores: [],
    ops: [],
    nextOpId: 1,
    ownerWallet: 0,
    rules: [],
    demand: [],
    today: {},
    adaptation: {
      enabled: true,
      params: { ...DEFAULT_ADAPT_PARAMS },
      popularity: {},
      forecast: {},
      events: [],
      trace: {},
    },
    events: [],
    nextEventId: 1,
    rng: seed | 0,
    rejectedToday: {},
    batchCounter: 0,
    createdAt: Date.now(),
  }
  const store: Store = { id: 'S1', name: 'Ларёк на углу', kind: 'kiosk', cash: 0, inventory: {}, openedDay: 1 }
  s.stores.push(store)
  ensureInventory(s, store)
  applyOp(s, ctxNone, store, {
    type: 'capital',
    source: 'system',
    cashDelta: START_CAPITAL,
    note: 'Стартовый капитал владельца',
  })
  addEvent(s, '🛖', `Вы открыли ларёк. В кассе ${fmt(START_CAPITAL)}. Закажите товар у поставщика — полки пока пустые.`, 'stage')
  return s
}

const ctxNone: Ctx = {}

function ensureInventory(s: GameState, store: Store) {
  for (const p of availableProducts(s.stage)) {
    if (!store.inventory[p.id]) store.inventory[p.id] = { qty: 0, price: p.basePrice }
    const k = key(store.id, p.id)
    if (s.adaptation.popularity[k] === undefined) {
      s.adaptation.popularity[k] = store.id === 'S1' ? 1 : NEW_STORE.startPopularity
    }
    if (s.adaptation.forecast[k] === undefined) {
      s.adaptation.forecast[k] = round2(expectedDemand(s, store, p.id))
    }
  }
}

// ---------- запись операции (единственное место изменения денег и остатков) ----------

interface OpDraft {
  type: OpType
  source: OpSource
  cashDelta: number
  ownerDelta?: number
  /** stockDelta — изменение остатка (знак), qty в строке хранится по модулю */
  lines?: { productId: string; stockDelta: number; unitPrice: number }[]
  ruleId?: string
  expenseKind?: 'rent' | 'salary'
  note: string
}

export function applyOp(s: GameState, ctx: Ctx, store: Store, d: OpDraft): Operation {
  const cashBefore = store.cash
  const lines = (d.lines ?? []).map((l) => {
    const item = store.inventory[l.productId]
    const before = item.qty
    const after = before + l.stockDelta
    if (after < 0) throw new Error('Остаток не может стать отрицательным')
    item.qty = after
    const qty = Math.abs(l.stockDelta)
    return { productId: l.productId, qty, unitPrice: l.unitPrice, amount: qty * l.unitPrice, stockBefore: before, stockAfter: after }
  })
  store.cash = cashBefore + d.cashDelta
  s.ownerWallet += d.ownerDelta ?? 0
  const op: Operation = {
    id: s.nextOpId++,
    day: s.day,
    hour: s.hour,
    storeId: store.id,
    type: d.type,
    source: d.source,
    ruleId: d.ruleId,
    batch: ctx.batch,
    lines,
    cashDelta: d.cashDelta,
    cashBefore,
    cashAfter: store.cash,
    ownerDelta: d.ownerDelta ?? 0,
    expenseKind: d.expenseKind,
    note: d.note,
  }
  s.ops.push(op)
  return op
}

function reject(s: GameState, ctx: Ctx, store: Store, source: OpSource, note: string, ruleId?: string, productId?: string): ActionResult {
  const op = applyOp(s, ctx, store, {
    type: 'rejected',
    source,
    cashDelta: 0,
    ruleId,
    lines: productId ? [{ productId, stockDelta: 0, unitPrice: 0 }] : [],
    note,
  })
  return { ok: false, message: note, op }
}

// ---------- действия игрока ----------

export function purchase(
  s: GameState,
  storeId: string,
  productId: string,
  qtyRequested: number,
  source: OpSource = 'player',
  ctx: Ctx = ctxNone,
  ruleId?: string,
): ActionResult {
  const store = getStore(s, storeId)
  const p = productById[productId]
  if (!p || !store.inventory[productId]) return { ok: false, message: 'Этот товар ещё недоступен на текущем этапе' }
  const qtyReq = Math.floor(qtyRequested)
  if (!(qtyReq > 0)) return { ok: false, message: 'Укажите количество больше нуля' }
  const stock = store.inventory[productId].qty
  const free = capacityOf(store) - stock
  if (free <= 0) {
    return reject(s, ctx, store, source, `Заказ ${p.name} не принят: полка заполнена (${stock}/${capacityOf(store)})`, ruleId, productId)
  }
  const qty = Math.min(qtyReq, free)
  const total = qty * p.cost
  if (total > store.cash) {
    return reject(
      s, ctx, store, source,
      `Заказ ${qty} × ${p.name} на ${fmt(total)} не принят: в кассе только ${fmt(store.cash)}. ` +
        `Поставщик работает по предоплате — запас и деньги не изменились.`,
      ruleId, productId,
    )
  }
  const clipped = qty < qtyReq ? ` (запрошено ${qtyReq}, на полке место только для ${qty})` : ''
  const op = applyOp(s, ctx, store, {
    type: 'purchase',
    source,
    ruleId,
    cashDelta: -total,
    lines: [{ productId, stockDelta: qty, unitPrice: p.cost }],
    note: `Поставка ${qty} ${p.unit} × ${p.name} по ${fmt(p.cost)}${clipped}`,
  })
  visual(ctx, { storeId, kind: 'truck', text: `${p.emoji}×${qty}` })
  return { ok: true, message: op.note, op }
}

/** Ручная продажа (покупатель «с улицы» у прилавка) */
export function sellManual(s: GameState, storeId: string, productId: string, qtyRequested: number, ctx: Ctx = ctxNone): ActionResult {
  const store = getStore(s, storeId)
  const p = productById[productId]
  const item = store.inventory[productId]
  const qty = Math.floor(qtyRequested)
  if (!p || !item) return { ok: false, message: 'Товар недоступен' }
  if (!(qty > 0)) return { ok: false, message: 'Укажите количество больше нуля' }
  if (item.qty < qty) {
    return reject(s, ctx, store, 'player', `Нельзя продать ${qty} × ${p.name}: на складе ${item.qty}. Продажа отклонена.`, undefined, productId)
  }
  const op = applyOp(s, ctx, store, {
    type: 'sale',
    source: 'player',
    cashDelta: qty * item.price,
    lines: [{ productId, stockDelta: -qty, unitPrice: item.price }],
    note: `Продажа у прилавка: ${qty} × ${p.name}`,
  })
  const t = (s.today[key(storeId, productId)] ??= { sold: 0, lost: 0 })
  t.sold += qty
  visual(ctx, { storeId, kind: 'coins', text: `+${fmt(op.cashDelta)}` })
  return { ok: true, message: op.note, op }
}

export function setPrice(s: GameState, storeId: string, productId: string, price: number): ActionResult {
  const store = getStore(s, storeId)
  const p = productById[productId]
  const item = store.inventory[productId]
  const newPrice = Math.round(price)
  if (!p || !item) return { ok: false, message: 'Товар недоступен' }
  if (!(newPrice > 0)) return { ok: false, message: 'Цена должна быть больше нуля' }
  if (newPrice === item.price) return { ok: false, message: 'Цена не изменилась' }
  const old = item.price
  item.price = newPrice
  const op = applyOp(s, ctxNone, store, {
    type: 'price_change',
    source: 'player',
    cashDelta: 0,
    lines: [{ productId, stockDelta: 0, unitPrice: newPrice }],
    note: `Цена ${p.name}: ${fmt(old)} → ${fmt(newPrice)} (закупка ${fmt(p.cost)})`,
  })
  return { ok: true, message: op.note, op }
}

export function withdraw(s: GameState, storeId: string, amount: number): ActionResult {
  const store = getStore(s, storeId)
  const a = Math.round(amount)
  if (!(a > 0)) return { ok: false, message: 'Сумма должна быть больше нуля' }
  if (a > store.cash) return { ok: false, message: `В кассе только ${fmt(store.cash)} — больше забрать нельзя` }
  const op = applyOp(s, ctxNone, store, {
    type: 'withdrawal',
    source: 'player',
    cashDelta: -a,
    ownerDelta: a,
    note: `Владелец забрал ${fmt(a)} себе`,
  })
  addEvent(s, '👛', `Вы забрали ${fmt(a)} из кассы «${store.name}». Личные деньги: ${fmt(s.ownerWallet)}`, 'info')
  return { ok: true, message: op.note, op }
}

export function transfer(s: GameState, fromId: string, toId: string, amount: number): ActionResult {
  if (s.stage !== 'chain') return { ok: false, message: 'Переводы между кассами доступны на этапе «Торговая сеть»' }
  if (fromId === toId) return { ok: false, message: 'Выберите разные магазины' }
  const from = getStore(s, fromId)
  const to = getStore(s, toId)
  const a = Math.round(amount)
  if (!(a > 0)) return { ok: false, message: 'Сумма должна быть больше нуля' }
  if (a > from.cash) return { ok: false, message: `В кассе «${from.name}» только ${fmt(from.cash)}` }
  const op = applyOp(s, ctxNone, from, { type: 'transfer_out', source: 'player', cashDelta: -a, note: `Перевод в «${to.name}»` })
  applyOp(s, ctxNone, to, { type: 'transfer_in', source: 'player', cashDelta: a, note: `Перевод из «${from.name}»` })
  return { ok: true, message: `Переведено ${fmt(a)}: «${from.name}» → «${to.name}»`, op }
}

// ---------- развитие ----------

export function totalRevenue(s: GameState): number {
  let r = 0
  for (const op of s.ops) if (op.type === 'sale') r += op.cashDelta
  return r
}

export interface Condition {
  label: string
  current: number
  target: number
  ok: boolean
  money?: boolean
}

export interface NextStep {
  title: string
  description: string
  conditions: Condition[]
  ready: boolean
  action: 'upgrade' | 'open_store' | null
}

export function nextStep(s: GameState, revenue = totalRevenue(s), sourceStoreId = 'S1'): NextStep {
  if (s.stage === 'kiosk') {
    const cash = getStore(s, 'S1').cash
    const conditions: Condition[] = [
      { label: 'Накопленная выручка', current: revenue, target: UPGRADE_TO_SHOP.revenue, ok: revenue >= UPGRADE_TO_SHOP.revenue, money: true },
      { label: 'Дней работы', current: s.day, target: UPGRADE_TO_SHOP.minDay, ok: s.day >= UPGRADE_TO_SHOP.minDay },
      { label: 'Деньги в кассе на ремонт', current: cash, target: UPGRADE_TO_SHOP.cost, ok: cash >= UPGRADE_TO_SHOP.cost, money: true },
    ]
    return {
      title: 'Расширить ларёк до магазина',
      description: `Ремонт стоит ${fmt(UPGRADE_TO_SHOP.cost)} и списывается из кассы. Открываются новые товары, большой склад и больше покупателей, но растут расходы.`,
      conditions,
      ready: conditions.every((c) => c.ok),
      action: 'upgrade',
    }
  }
  const source = getStore(s, sourceStoreId)
  const need = NEW_STORE.cost + NEW_STORE.startCash
  const maxStores = STAGES.chain.maxStores
  const conditions: Condition[] =
    s.stage === 'shop'
      ? [
          { label: 'Накопленная выручка', current: revenue, target: UPGRADE_TO_CHAIN.revenue, ok: revenue >= UPGRADE_TO_CHAIN.revenue, money: true },
          { label: 'Дней работы', current: s.day, target: UPGRADE_TO_CHAIN.minDay, ok: s.day >= UPGRADE_TO_CHAIN.minDay },
          { label: `Деньги в кассе «${source.name}»`, current: source.cash, target: need, ok: source.cash >= need, money: true },
        ]
      : [
          { label: 'Магазинов в сети', current: s.stores.length, target: maxStores, ok: s.stores.length < maxStores },
          { label: `Деньги в кассе «${source.name}»`, current: source.cash, target: need, ok: source.cash >= need, money: true },
        ]
  return {
    title: s.stage === 'shop' ? 'Открыть второй магазин — стать сетью' : `Открыть магазин №${s.stores.length + 1}`,
    description: `Открытие стоит ${fmt(NEW_STORE.cost)} + ${fmt(NEW_STORE.startCash)} стартовой кассы новому магазину. Новый магазин начинает с пустым складом и популярностью ${NEW_STORE.startPopularity} — его ещё не знают.`,
    conditions,
    ready: conditions.every((c) => c.ok),
    action: s.stage === 'chain' && s.stores.length >= maxStores ? null : 'open_store',
  }
}

export function upgradeToShop(s: GameState): ActionResult {
  const step = nextStep(s)
  if (s.stage !== 'kiosk') return { ok: false, message: 'Ларёк уже расширен' }
  if (!step.ready) return { ok: false, message: 'Условия расширения ещё не выполнены' }
  const store = getStore(s, 'S1')
  const op = applyOp(s, ctxNone, store, {
    type: 'upgrade',
    source: 'player',
    cashDelta: -UPGRADE_TO_SHOP.cost,
    note: 'Ремонт и расширение: ларёк → магазин',
  })
  s.stage = 'shop'
  store.kind = 'shop'
  store.name = 'Магазин «У дома»'
  ensureInventory(s, store)
  addEvent(s, '🏪', 'Ларёк стал магазином! Новые товары, склад до 200 шт и больше покупателей. Не забудьте заказать новые позиции.', 'stage')
  return { ok: true, message: op.note, op }
}

const STORE_NAMES = ['Магазин «У дома»', 'Магазин «Центральный»', 'Магазин «Северный»', 'Магазин «Речной»']

export function openStore(s: GameState, sourceStoreId: string): ActionResult {
  const step = nextStep(s, totalRevenue(s), sourceStoreId)
  if (s.stage === 'kiosk') return { ok: false, message: 'Сначала расширьте ларёк до магазина' }
  if (!step.ready || !step.action) return { ok: false, message: 'Условия открытия ещё не выполнены' }
  const source = getStore(s, sourceStoreId)
  const n = s.stores.length + 1
  const becameChain = s.stage === 'shop'
  const op = applyOp(s, ctxNone, source, {
    type: 'open_store',
    source: 'player',
    cashDelta: -NEW_STORE.cost,
    note: `Открытие магазина №${n}: аренда помещения, оборудование`,
  })
  s.stage = 'chain'
  const store: Store = { id: `S${n}`, name: STORE_NAMES[n - 1] ?? `Магазин №${n}`, kind: 'shop', cash: 0, inventory: {}, openedDay: s.day }
  s.stores.push(store)
  for (const st of s.stores) ensureInventory(s, st)
  applyOp(s, ctxNone, source, { type: 'transfer_out', source: 'system', cashDelta: -NEW_STORE.startCash, note: `Стартовая касса для «${store.name}»` })
  applyOp(s, ctxNone, store, { type: 'transfer_in', source: 'system', cashDelta: NEW_STORE.startCash, note: `Стартовая касса из «${source.name}»` })
  addEvent(
    s, '🏙️',
    becameChain
      ? `Вы — торговая сеть! Открыт «${store.name}». Доступны переводы между кассами, правила для всей сети и новые товары.`
      : `Открыт «${store.name}». Закупите товар — склад пуст.`,
    'stage',
  )
  return { ok: true, message: op.note, op }
}

// ---------- спрос и покупатели ----------

export function popularity(s: GameState, storeId: string, productId: string): number {
  return s.adaptation.popularity[key(storeId, productId)] ?? 1
}

export function expectedDemand(s: GameState, store: Store, productId: string): number {
  const p = productById[productId]
  const item = store.inventory[productId]
  const priceRatio = item ? item.price / p.basePrice : 1
  return p.baseDemand * STORE_KINDS[store.kind].traffic * popularity(s, store.id, productId) * Math.pow(priceRatio, -PRICE_ELASTICITY)
}

function customerVisit(s: GameState, store: Store, weights: { id: string; w: number }[], ctx: Ctx) {
  const r = rand(s)
  const nItems = r < 0.6 ? 1 : r < 0.9 ? 2 : 3
  const pool = weights.slice()
  const lines: { productId: string; stockDelta: number; unitPrice: number }[] = []
  const missed: string[] = []
  for (let i = 0; i < nItems && pool.length; i++) {
    const total = pool.reduce((a, b) => a + b.w, 0)
    let x = rand(s) * total
    let idx = 0
    while (idx < pool.length - 1 && x > pool[idx].w) {
      x -= pool[idx].w
      idx++
    }
    const pid = pool[idx].id
    pool.splice(idx, 1)
    const want = rand(s) < 0.8 ? 1 : 2
    const item = store.inventory[pid]
    const got = Math.min(want, item.qty)
    const t = (s.today[key(store.id, pid)] ??= { sold: 0, lost: 0 })
    t.sold += got
    t.lost += want - got
    if (got > 0) lines.push({ productId: pid, stockDelta: -got, unitPrice: item.price })
    if (got < want) missed.push(productById[pid].emoji)
  }
  const face = CUSTOMER_EMOJI[Math.floor(rand(s) * CUSTOMER_EMOJI.length)]
  if (lines.length === 0) {
    visual(ctx, { storeId: store.id, kind: 'angry', text: `${face} нет ${missed.join('')}` })
    return
  }
  const cash = lines.reduce((a, l) => a + -l.stockDelta * l.unitPrice, 0)
  applyOp(s, ctx, store, {
    type: 'sale',
    source: 'customer',
    cashDelta: cash,
    lines,
    note:
      `Чек покупателя: ${lines.map((l) => `${productById[l.productId].emoji}×${-l.stockDelta}`).join(' ')}` +
      (missed.length ? ` · не хватило ${missed.join('')}` : ''),
  })
  visual(ctx, {
    storeId: store.id,
    kind: 'customer',
    text: `${face} ${lines.map((l) => productById[l.productId].emoji).join('')}${missed.length ? ' 😕' : ''}`,
  })
}

function simulateHour(s: GameState, ctx: Ctx) {
  const hw = (HOUR_WEIGHTS[s.hour] ?? 0) / HOUR_WEIGHT_SUM
  for (const store of s.stores) {
    const weights = availableProducts(s.stage).map((p) => ({ id: p.id, w: expectedDemand(s, store, p.id) }))
    const totalUnits = weights.reduce((a, b) => a + b.w, 0)
    // в среднем 1,5 позиции × 1,2 шт = 1,8 шт на покупателя
    const customers = poisson(s, (totalUnits * hw) / 1.8)
    for (let i = 0; i < customers; i++) customerVisit(s, store, weights, ctx)
  }
  runRules(s, ctx)
}

// ---------- автоматизация ----------

export function ruleLabel(r: Rule, stores: Store[]): string {
  const prod = r.productId === 'all' ? 'любой товар' : productById[r.productId]?.name
  const st = r.storeId === 'all' ? 'все магазины' : stores.find((x) => x.id === r.storeId)?.name ?? r.storeId
  const thr = r.thresholdMode === 'fixed' ? `≤ ${r.threshold} шт` : `< спроса на ${r.threshold} дн.`
  const ord =
    r.orderMode === 'fixed' ? `заказать ${r.amount} шт` : r.orderMode === 'up_to' ? `дозаказать до ${r.amount} шт` : `заказать на ${r.amount} дн. прогноза`
  return `Если ${prod} (${st}) ${thr} → ${ord}`
}

export function runRules(s: GameState, ctx: Ctx = ctxNone) {
  const products = availableProducts(s.stage)
  for (const r of s.rules) {
    if (!r.enabled) continue
    const stores = r.storeId === 'all' ? s.stores : s.stores.filter((x) => x.id === r.storeId)
    for (const store of stores) {
      for (const p of products) {
        if (r.productId !== 'all' && r.productId !== p.id) continue
        const item = store.inventory[p.id]
        if (!item) continue
        const fc = s.adaptation.forecast[key(store.id, p.id)] ?? expectedDemand(s, store, p.id)
        const threshold = r.thresholdMode === 'fixed' ? r.threshold : Math.ceil(fc * r.threshold)
        const triggered = r.thresholdMode === 'fixed' ? item.qty <= threshold : item.qty < threshold
        if (!triggered) continue
        let qty =
          r.orderMode === 'fixed' ? r.amount : r.orderMode === 'up_to' ? r.amount - item.qty : Math.ceil(fc * r.amount) - item.qty
        qty = Math.min(qty, capacityOf(store) - item.qty)
        if (qty <= 0) continue
        const rejKey = `${r.id}:${store.id}:${p.id}`
        const budget = store.cash - r.cashReserve
        if (qty * p.cost > budget) {
          const affordable = Math.floor(Math.max(0, budget) / p.cost)
          if (r.onLowCash === 'partial' && affordable > 0) {
            qty = affordable
          } else {
            if (!s.rejectedToday[rejKey]) {
              s.rejectedToday[rejKey] = true
              reject(
                s, ctx, store, 'auto',
                `Правило #${r.id}: нужно ${qty} × ${p.name} на ${fmt(qty * p.cost)}, а свободно ${fmt(Math.max(0, budget))} ` +
                  `(касса ${fmt(store.cash)} − резерв ${fmt(r.cashReserve)}). Заказ пропущен до завтра.`,
                r.id, p.id,
              )
              addEvent(s, '⛔', `Правило #${r.id} не смогло заказать ${p.name} в «${store.name}»: не хватает денег`, 'warn')
            }
            continue
          }
        }
        const before = item.qty
        const cashBefore = store.cash
        const res = purchase(s, store.id, p.id, qty, 'auto', ctx, r.id)
        if (res.ok && res.op) {
          r.triggers++
          r.lastTriggerOpId = res.op.id
          res.op.note += ` · сработало правило #${r.id} (порог ${threshold})`
          addEvent(
            s, '⚙️',
            `Правило #${r.id}: ${p.emoji} ${p.name} в «${store.name}» было ${before} ≤ порога ${threshold} → заказано ${res.op.lines[0].qty} шт. ` +
              `Остаток ${before} → ${item.qty}, касса ${fmt(cashBefore)} → ${fmt(store.cash)}`,
            'auto',
          )
        }
      }
    }
  }
}

export function addRule(s: GameState, rule: Omit<Rule, 'id' | 'triggers'>): ActionResult {
  const max = STAGES[s.stage].maxRules
  if (s.rules.length >= max) return { ok: false, message: `На этапе «${STAGES[s.stage].title}» можно не больше ${max} правил` }
  if (rule.thresholdMode === 'forecast' && s.stage === 'kiosk') return { ok: false, message: 'Пороги по прогнозу доступны с этапа «Магазин»' }
  if (rule.storeId === 'all' && s.stage !== 'chain') return { ok: false, message: 'Правила для всей сети доступны на этапе «Торговая сеть»' }
  if (!(rule.amount > 0)) return { ok: false, message: 'Количество заказа должно быть больше нуля' }
  const id = String((s.rules.reduce((m, r) => Math.max(m, Number(r.id)), 0) || 0) + 1)
  s.rules.push({ ...rule, id, triggers: 0 })
  addEvent(s, '⚙️', `Добавлено правило #${id}: ${ruleLabel({ ...rule, id, triggers: 0 }, s.stores)}`, 'auto')
  runRules(s)
  return { ok: true, message: `Правило #${id} добавлено` }
}

// ---------- время ----------

/** Один игровой час: покупатели во всех магазинах, затем правила. В конце дня — расходы и адаптация. */
export function tick(s: GameState, ctx: Ctx = ctxNone) {
  simulateHour(s, ctx)
  s.hour++
  if (s.hour >= CLOSE_HOUR) endOfDay(s, ctx)
}

export function endOfDay(s: GameState, ctx: Ctx = ctxNone) {
  const day = s.day
  let dayRevenue = 0
  for (let i = s.ops.length - 1; i >= 0 && s.ops[i].day === day; i--) if (s.ops[i].type === 'sale') dayRevenue += s.ops[i].cashDelta
  for (const store of s.stores) {
    const k = STORE_KINDS[store.kind]
    applyOp(s, ctx, store, { type: 'expense', source: 'system', expenseKind: 'rent', cashDelta: -k.rent, note: `Аренда за день ${day}` })
    if (k.salary) applyOp(s, ctx, store, { type: 'expense', source: 'system', expenseKind: 'salary', cashDelta: -k.salary, note: `Зарплата продавца за день ${day}` })
    if (store.cash < 0) addEvent(s, '⚠️', `Касса «${store.name}» ушла в минус (${fmt(store.cash)}): расходы списаны в долг. Закупки невозможны, пока касса не станет положительной.`, 'warn')
    for (const p of availableProducts(s.stage)) {
      const t = s.today[key(store.id, p.id)] ?? { sold: 0, lost: 0 }
      s.demand.push({ day, storeId: store.id, productId: p.id, sold: t.sold, lost: t.lost, price: store.inventory[p.id].price })
    }
  }
  adapt(s, day)
  addEvent(s, '🌙', `День ${day} закрыт. Выручка ${fmt(dayRevenue)}.`, 'info')
  s.today = {}
  s.rejectedToday = {}
  s.day++
  s.hour = OPEN_HOUR
}

export function simulateDays(s: GameState, days: number): { ops: number; days: number } {
  const startOps = s.ops.length
  const batch = ++s.batchCounter
  const ctx: Ctx = { batch }
  const target = s.day + days
  while (s.day < target) tick(s, ctx)
  const n = s.ops.length - startOps
  addEvent(s, '⏩', `Сгенерировано ${days} дн.: ${n.toLocaleString('ru-RU')} операций (пакет #${batch}).`, 'info')
  return { ops: n, days }
}

// ---------- адаптация ----------
// Сигналы: сколько покупателей получили товар (доля обслуженного спроса)
// и насколько цена выше/ниже базовой. Результат влияет только на будущий
// спрос (популярность) и на будущие автозаказы (прогноз).

export function adapt(s: GameState, day: number) {
  const a = s.adaptation
  if (!a.enabled) return
  const P = a.params
  const records = s.demand.filter((r) => r.day === day)
  let biggest: { text: string; d: number } | null = null
  for (const r of records) {
    const k = key(r.storeId, r.productId)
    const p = productById[r.productId]
    const total = r.sold + r.lost
    // прогноз: экспоненциальное сглаживание наблюдаемого спроса (с учётом ушедших без товара)
    const fBefore = a.forecast[k] ?? total
    const fAfter = round2(fBefore + P.forecastAlpha * (total - fBefore))
    a.forecast[k] = fAfter
    if (total === 0) continue
    const fill = r.sold / total
    const priceRatio = r.price / p.basePrice
    const fillSignal = fill >= P.targetFill ? 0.3 : (fill - P.targetFill) * 2
    const priceSignal = priceRatio > 1.15 ? -(priceRatio - 1.15) * 1.5 : priceRatio < 0.95 ? 0.2 : 0
    const signal = fillSignal + priceSignal
    const before = a.popularity[k] ?? 1
    const after = round2(Math.min(P.maxPopularity, Math.max(P.minPopularity, before * (1 + P.learningRate * signal))))
    a.popularity[k] = after
    ;(a.trace[k] ??= []).push([day, after])
    if (a.trace[k].length > 180) a.trace[k].shift()
    const reason =
      `Спрос ${total} шт, продано ${r.sold} (${Math.round(fill * 100)}%)` +
      (r.lost ? `, ${r.lost} шт не хватило` : '') +
      `; цена ${Math.round(priceRatio * 100)}% от базовой`
    if (after !== before) {
      a.events.unshift({ day, storeId: r.storeId, productId: r.productId, param: 'popularity', before, after, reason })
      const d = Math.abs(after - before)
      if (!biggest || d > biggest.d) {
        biggest = { d, text: `${p.emoji} ${p.name}: ${before.toFixed(2)} → ${after.toFixed(2)} (${reason})` }
      }
    }
    if (Math.abs(fAfter - fBefore) >= 0.01) {
      a.events.unshift({ day, storeId: r.storeId, productId: r.productId, param: 'forecast', before: fBefore, after: fAfter, reason: `Наблюдаемый спрос ${total} шт/день` })
    }
  }
  if (a.events.length > 1500) a.events.length = 1500
  if (biggest) addEvent(s, '🧠', `Адаптация за день ${day}. Сильнее всего: ${biggest.text}`, 'adapt')
}

/** Сброс параметров адаптации к начальным. Проведённые операции не трогаются. */
export function resetAdaptation(s: GameState) {
  s.adaptation.popularity = {}
  s.adaptation.forecast = {}
  s.adaptation.events = []
  s.adaptation.trace = {}
  s.adaptation.params = { ...DEFAULT_ADAPT_PARAMS }
  for (const store of s.stores) {
    for (const p of availableProducts(s.stage)) {
      const k = key(store.id, p.id)
      s.adaptation.popularity[k] = 1
    }
  }
  for (const store of s.stores) {
    for (const p of availableProducts(s.stage)) s.adaptation.forecast[key(store.id, p.id)] = round2(expectedDemand(s, store, p.id))
  }
  addEvent(s, '↺', 'Параметры адаптации сброшены к начальным: популярность 1.00, прогноз = базовый спрос. История операций не изменилась.', 'adapt')
}
