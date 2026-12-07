// Модель данных игры. Всё состояние — один сериализуемый объект GameState,
// который целиком сохраняется в IndexedDB.

export type StageId = 'kiosk' | 'shop' | 'chain'
export type StoreKind = 'kiosk' | 'shop'

export interface ProductDef {
  id: string
  name: string
  emoji: string
  unit: string
  /** Закупочная цена у поставщика за единицу */
  cost: number
  /** Рекомендованная цена продажи (от неё считается ценовая эластичность) */
  basePrice: number
  /** Базовый спрос в ларьке, шт/день при цене basePrice и популярности 1.0 */
  baseDemand: number
  minStage: StageId
}

export interface StockItem {
  qty: number
  price: number
}

export interface Store {
  id: string
  name: string
  kind: StoreKind
  cash: number
  inventory: Record<string, StockItem>
  openedDay: number
}

export type OpType =
  | 'capital' // стартовый капитал (вклад владельца в кассу)
  | 'purchase' // поставка: +запас, −деньги
  | 'sale' // продажа: −запас, +деньги
  | 'expense' // аренда / зарплата
  | 'withdrawal' // владелец забрал деньги себе
  | 'upgrade' // расширение ларька до магазина
  | 'open_store' // открытие нового магазина сети
  | 'transfer_out'
  | 'transfer_in'
  | 'price_change' // смена цены (без движения денег)
  | 'rejected' // попытка, которая не прошла (нет денег / нет товара)

export type OpSource = 'player' | 'customer' | 'auto' | 'system'

export interface OpLine {
  productId: string
  qty: number
  unitPrice: number
  amount: number
  stockBefore: number
  stockAfter: number
}

export interface Operation {
  id: number
  day: number
  hour: number
  storeId: string
  type: OpType
  source: OpSource
  ruleId?: string
  /** Номер пакетной генерации (симуляция N дней), если операция создана ей */
  batch?: number
  lines: OpLine[]
  /** Изменение кассы магазина */
  cashDelta: number
  cashBefore: number
  cashAfter: number
  /** Изменение личных денег владельца (только для withdrawal) */
  ownerDelta: number
  expenseKind?: 'rent' | 'salary'
  note: string
}

export type ThresholdMode = 'fixed' | 'forecast'
export type OrderMode = 'fixed' | 'up_to' | 'forecast'

export interface Rule {
  id: string
  enabled: boolean
  storeId: string | 'all'
  productId: string | 'all'
  thresholdMode: ThresholdMode
  /** fixed: штук; forecast: дней прогнозного спроса */
  threshold: number
  orderMode: OrderMode
  /** fixed: штук; up_to: до уровня, шт; forecast: на сколько дней спроса */
  amount: number
  onLowCash: 'partial' | 'skip'
  /** Не тратить деньги ниже этого остатка кассы */
  cashReserve: number
  triggers: number
  lastTriggerOpId?: number
}

/** Сводка спроса за день по магазину и товару — сырьё для адаптации */
export interface DemandRecord {
  day: number
  storeId: string
  productId: string
  sold: number
  lost: number
  price: number
}

export interface AdaptEvent {
  day: number
  storeId: string
  productId: string
  param: 'popularity' | 'forecast'
  before: number
  after: number
  reason: string
}

export interface AdaptParams {
  /** Шаг изменения популярности за день */
  learningRate: number
  /** Сглаживание прогноза (EMA) */
  forecastAlpha: number
  /** Целевая доля обслуженного спроса */
  targetFill: number
  minPopularity: number
  maxPopularity: number
}

export interface AdaptationState {
  enabled: boolean
  params: AdaptParams
  /** key = storeId:productId */
  popularity: Record<string, number>
  forecast: Record<string, number>
  events: AdaptEvent[]
  /** История популярности по дням для графика: key -> [day, value][] */
  trace: Record<string, [number, number][]>
}

export interface GameEvent {
  id: number
  day: number
  hour: number
  icon: string
  text: string
  kind: 'info' | 'auto' | 'warn' | 'stage' | 'adapt'
}

export interface GameState {
  version: 1
  day: number
  hour: number
  stage: StageId
  stores: Store[]
  ops: Operation[]
  nextOpId: number
  ownerWallet: number
  rules: Rule[]
  demand: DemandRecord[]
  /** Счётчики текущего дня: storeId:productId -> {sold, lost} */
  today: Record<string, { sold: number; lost: number }>
  adaptation: AdaptationState
  events: GameEvent[]
  nextEventId: number
  rng: number
  /** Ключи rule:store:product, по которым отказ уже записан сегодня (против спама) */
  rejectedToday: Record<string, true>
  batchCounter: number
  createdAt: number
}

/** Визуальное событие для сцены (не сохраняется) */
export interface VisualEvent {
  id: number
  storeId: string
  kind: 'customer' | 'angry' | 'truck' | 'coins'
  text: string
  /** задержка появления, мс — чтобы покупатели одного часа шли по очереди */
  delay?: number
}
