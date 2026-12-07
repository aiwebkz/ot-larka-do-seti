import type { AdaptParams, ProductDef, StageId, StoreKind } from './types'

export const CURRENCY = '₸'
export const START_CAPITAL = 15000
export const OPEN_HOUR = 8
export const CLOSE_HOUR = 22 // последний рабочий час — 21:00–22:00

export const PRODUCTS: ProductDef[] = [
  // Ларёк
  { id: 'water', name: 'Вода 0,5 л', emoji: '💧', unit: 'шт', cost: 120, basePrice: 200, baseDemand: 18, minStage: 'kiosk' },
  { id: 'gum', name: 'Жвачка', emoji: '🍬', unit: 'шт', cost: 80, basePrice: 150, baseDemand: 12, minStage: 'kiosk' },
  { id: 'chips', name: 'Чипсы', emoji: '🥔', unit: 'шт', cost: 250, basePrice: 400, baseDemand: 10, minStage: 'kiosk' },
  { id: 'coffee', name: 'Кофе в банке', emoji: '☕', unit: 'шт', cost: 300, basePrice: 500, baseDemand: 6, minStage: 'kiosk' },
  // Магазин
  { id: 'bread', name: 'Хлеб', emoji: '🍞', unit: 'шт', cost: 150, basePrice: 230, baseDemand: 16, minStage: 'shop' },
  { id: 'milk', name: 'Молоко 1 л', emoji: '🥛', unit: 'шт', cost: 380, basePrice: 550, baseDemand: 10, minStage: 'shop' },
  { id: 'eggs', name: 'Яйца, 10 шт', emoji: '🥚', unit: 'уп', cost: 700, basePrice: 1000, baseDemand: 5, minStage: 'shop' },
  { id: 'apples', name: 'Яблоки', emoji: '🍎', unit: 'кг', cost: 450, basePrice: 700, baseDemand: 6, minStage: 'shop' },
  // Сеть
  { id: 'cheese', name: 'Сыр', emoji: '🧀', unit: 'шт', cost: 1800, basePrice: 2600, baseDemand: 3, minStage: 'chain' },
  { id: 'sausage', name: 'Колбаса', emoji: '🌭', unit: 'шт', cost: 1500, basePrice: 2200, baseDemand: 4, minStage: 'chain' },
  { id: 'choco', name: 'Шоколад', emoji: '🍫', unit: 'шт', cost: 350, basePrice: 550, baseDemand: 8, minStage: 'chain' },
]

export const productById = Object.fromEntries(PRODUCTS.map((p) => [p.id, p])) as Record<string, ProductDef>

export const STAGE_ORDER: StageId[] = ['kiosk', 'shop', 'chain']

export interface StageDef {
  id: StageId
  title: string
  icon: string
  maxRules: number
  maxStores: number
  features: string[]
}

export const STAGES: Record<StageId, StageDef> = {
  kiosk: {
    id: 'kiosk',
    title: 'Ларёк',
    icon: '🛖',
    maxRules: 1,
    maxStores: 1,
    features: ['4 товара', 'Полка до 60 шт на товар', '1 правило автозаказа', 'Аренда 1 500 ₸/день'],
  },
  shop: {
    id: 'shop',
    title: 'Магазин',
    icon: '🏪',
    maxRules: 5,
    maxStores: 1,
    features: [
      '+4 товара (хлеб, молоко, яйца, яблоки)',
      'Склад до 200 шт на товар',
      'Поток покупателей ×1,6',
      'До 5 правил, пороги «по прогнозу спроса»',
      'Аренда 4 000 ₸ + продавец 3 000 ₸/день',
    ],
  },
  chain: {
    id: 'chain',
    title: 'Торговая сеть',
    icon: '🏙️',
    maxRules: 12,
    maxStores: 4,
    features: [
      'До 4 магазинов, у каждого своя касса и склад',
      '+3 товара (сыр, колбаса, шоколад)',
      'Переводы денег между кассами',
      'Правила «для всех магазинов сети»',
      'Сводный отчёт по сети',
    ],
  },
}

export interface StoreKindDef {
  capacity: number
  traffic: number
  rent: number
  salary: number
}

export const STORE_KINDS: Record<StoreKind, StoreKindDef> = {
  kiosk: { capacity: 60, traffic: 1, rent: 1500, salary: 0 },
  shop: { capacity: 200, traffic: 1.6, rent: 4000, salary: 3000 },
}

/** Условия перехода. Выручка — накопленная по всем магазинам. */
export const UPGRADE_TO_SHOP = { revenue: 60000, minDay: 4, cost: 30000 }
export const UPGRADE_TO_CHAIN = { revenue: 400000, minDay: 12 }
/** Открытие нового магазина сети: из кассы-источника списывается cost, ещё startCash переводится новой кассе */
export const NEW_STORE = { cost: 60000, startCash: 20000, startPopularity: 0.7 }

/** Ценовая эластичность спроса: спрос ~ (цена/базовая)^(-E) */
export const PRICE_ELASTICITY = 1.6

/** Распределение покупателей по часам работы (8..21) */
export const HOUR_WEIGHTS: Record<number, number> = {
  8: 0.8, 9: 0.9, 10: 0.7, 11: 0.7, 12: 1.2, 13: 1.4, 14: 1.0,
  15: 0.8, 16: 0.9, 17: 1.2, 18: 1.5, 19: 1.3, 20: 0.9, 21: 0.7,
}
export const HOUR_WEIGHT_SUM = Object.values(HOUR_WEIGHTS).reduce((a, b) => a + b, 0)

export const DEFAULT_ADAPT_PARAMS: AdaptParams = {
  learningRate: 0.08,
  forecastAlpha: 0.3,
  targetFill: 0.9,
  minPopularity: 0.4,
  maxPopularity: 2.0,
}

export const CUSTOMER_EMOJI = ['🧑', '👩', '👨', '👵', '👴', '🧒', '👱‍♀️', '🧔', '👩‍🦱', '🧑‍🦰']
