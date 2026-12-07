import { Fragment, useMemo, useState } from 'react'
import { productById } from '../game/config'
import { fmt } from '../game/engine'
import type { GameState, OpSource, OpType, Operation } from '../game/types'

export const OP_LABEL: Record<OpType, string> = {
  capital: '💵 Капитал',
  purchase: '🚚 Поставка',
  sale: '💰 Продажа',
  expense: '🧾 Расход',
  withdrawal: '👛 Владельцу',
  upgrade: '🏗️ Расширение',
  open_store: '🏙️ Открытие',
  transfer_out: '↗ Перевод',
  transfer_in: '↘ Перевод',
  price_change: '🏷️ Цена',
  rejected: '⛔ Отказ',
}

const SOURCE_LABEL: Record<OpSource, string> = {
  player: 'Игрок',
  customer: 'Покупатель',
  auto: 'Автоправило',
  system: 'Система',
}

const PAGE = 50

export function Operations({ s, version }: { s: GameState; version: number }) {
  const [q, setQ] = useState('')
  const [type, setType] = useState<OpType | ''>('')
  const [store, setStore] = useState('')
  const [source, setSource] = useState<OpSource | ''>('')
  const [product, setProduct] = useState('')
  const [fromDay, setFromDay] = useState('')
  const [toDay, setToDay] = useState('')
  const [batchOnly, setBatchOnly] = useState(false)
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState<number | null>(null)

  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase()
    const fd = fromDay ? Number(fromDay) : -Infinity
    const td = toDay ? Number(toDay) : Infinity
    const res: Operation[] = []
    for (let i = s.ops.length - 1; i >= 0; i--) {
      const o = s.ops[i]
      if (type && o.type !== type) continue
      if (store && o.storeId !== store) continue
      if (source && o.source !== source) continue
      if (o.day < fd || o.day > td) continue
      if (batchOnly && !o.batch) continue
      if (product && !o.lines.some((l) => l.productId === product)) continue
      if (ql) {
        const hay = `${o.id} ${o.note} ${o.lines.map((l) => productById[l.productId]?.name).join(' ')}`.toLowerCase()
        if (!hay.includes(ql)) continue
      }
      res.push(o)
    }
    return res
    // version — чтобы пересчитать при новых операциях (массив мутируется)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, version, q, type, store, source, product, fromDay, toDay, batchOnly])

  const totals = useMemo(() => {
    let inflow = 0
    let outflow = 0
    let owner = 0
    let units = 0
    for (const o of filtered) {
      if (o.cashDelta > 0) inflow += o.cashDelta
      else outflow += o.cashDelta
      owner += o.ownerDelta
      for (const l of o.lines) units += l.stockAfter - l.stockBefore
    }
    return { inflow, outflow, owner, units }
  }, [filtered])

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE))
  const cur = Math.min(page, pages - 1)
  const rows = filtered.slice(cur * PAGE, cur * PAGE + PAGE)
  const reset = () => {
    setQ(''); setType(''); setStore(''); setSource(''); setProduct(''); setFromDay(''); setToDay(''); setBatchOnly(false); setPage(0)
  }
  const on = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v)
    setPage(0)
  }

  return (
    <div>
      <div className="toolbar wrap">
        <input type="search" placeholder="🔍 Поиск: №, товар, примечание" value={q} onChange={(e) => on(setQ)(e.target.value)} />
        <select value={type} onChange={(e) => on(setType)(e.target.value as OpType | '')} aria-label="Тип">
          <option value="">Все типы</option>
          {Object.entries(OP_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        {s.stores.length > 1 && (
          <select value={store} onChange={(e) => on(setStore)(e.target.value)} aria-label="Магазин">
            <option value="">Все магазины</option>
            {s.stores.map((x) => (
              <option key={x.id} value={x.id}>{x.name}</option>
            ))}
          </select>
        )}
        <select value={source} onChange={(e) => on(setSource)(e.target.value as OpSource | '')} aria-label="Источник">
          <option value="">Все источники</option>
          {Object.entries(SOURCE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select value={product} onChange={(e) => on(setProduct)(e.target.value)} aria-label="Товар">
          <option value="">Все товары</option>
          {Object.values(productById).map((p) => (
            <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>
          ))}
        </select>
        <label className="small">
          дни <input className="w-day" type="number" min={1} placeholder="с" value={fromDay} onChange={(e) => on(setFromDay)(e.target.value)} />–
          <input className="w-day" type="number" min={1} placeholder="по" value={toDay} onChange={(e) => on(setToDay)(e.target.value)} />
        </label>
        <label className="small">
          <input type="checkbox" checked={batchOnly} onChange={(e) => on(setBatchOnly)(e.target.checked)} /> только сгенерированные
        </label>
        <button className="btn tiny ghost" onClick={reset}>Сбросить фильтры</button>
      </div>

      <div className="totals">
        <div><small>Найдено операций</small><b>{filtered.length.toLocaleString('ru-RU')}</b></div>
        <div><small>Приход в кассу</small><b className="pos">+{fmt(totals.inflow)}</b></div>
        <div><small>Расход из кассы</small><b className="neg">{fmt(totals.outflow)}</b></div>
        <div><small>Итого по кассе</small><b>{fmt(totals.inflow + totals.outflow)}</b></div>
        <div><small>Владельцу</small><b className="owner">{fmt(totals.owner)}</b></div>
        <div><small>Изменение остатков</small><b>{totals.units > 0 ? '+' : ''}{totals.units} шт</b></div>
      </div>

      <div className="table-wrap">
        <table className="tbl ops">
          <thead>
            <tr>
              <th>№</th>
              <th>Время</th>
              {s.stores.length > 1 && <th>Магазин</th>}
              <th>Тип</th>
              <th>Источник</th>
              <th>Товары</th>
              <th className="num">Сумма</th>
              <th className="num">Касса после</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o) => (
              <Fragment key={o.id}>
                <tr className={`op-${o.type} ${open === o.id ? 'open' : ''}`} onClick={() => setOpen(open === o.id ? null : o.id)}>
                  <td className="muted">{o.id}</td>
                  <td className="nowrap">Д{o.day} {String(o.hour).padStart(2, '0')}:00</td>
                  {s.stores.length > 1 && <td className="nowrap">{s.stores.find((x) => x.id === o.storeId)?.name}</td>}
                  <td className="nowrap">{OP_LABEL[o.type]}</td>
                  <td className="nowrap">
                    <span className={`src src-${o.source}`}>{SOURCE_LABEL[o.source]}{o.ruleId ? ` #${o.ruleId}` : ''}</span>
                    {o.batch ? <span className="src src-batch" title="Создано пакетной генерацией">⏩{o.batch}</span> : null}
                  </td>
                  <td className="lines">
                    {o.lines.length
                      ? o.lines.map((l) => `${productById[l.productId].emoji}${l.stockAfter !== l.stockBefore ? (l.stockAfter > l.stockBefore ? '+' : '−') + l.qty : ''}`).join(' ')
                      : <span className="muted">{o.note}</span>}
                  </td>
                  <td className={`num ${o.cashDelta > 0 ? 'pos' : o.cashDelta < 0 ? 'neg' : 'muted'}`}>
                    {o.cashDelta > 0 ? '+' : ''}{fmt(o.cashDelta)}
                  </td>
                  <td className="num">{fmt(o.cashAfter)}</td>
                </tr>
                {open === o.id && (
                  <tr className="detail">
                    <td colSpan={s.stores.length > 1 ? 8 : 7}>
                      <p>{o.note}</p>
                      <p>
                        Касса: {fmt(o.cashBefore)} → <b>{fmt(o.cashAfter)}</b> ({o.cashDelta >= 0 ? '+' : ''}{fmt(o.cashDelta)})
                        {o.ownerDelta ? <> · Личные деньги владельца: +{fmt(o.ownerDelta)}</> : null}
                      </p>
                      {o.lines.length > 0 && (
                        <table className="tbl mini">
                          <thead>
                            <tr><th>Товар</th><th className="num">Кол-во</th><th className="num">Цена</th><th className="num">Сумма</th><th className="num">Остаток</th></tr>
                          </thead>
                          <tbody>
                            {o.lines.map((l, i) => (
                              <tr key={i}>
                                <td>{productById[l.productId].emoji} {productById[l.productId].name}</td>
                                <td className="num">{l.qty}</td>
                                <td className="num">{fmt(l.unitPrice)}</td>
                                <td className="num">{fmt(l.amount)}</td>
                                <td className="num">{l.stockBefore} → <b>{l.stockAfter}</b></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {rows.length === 0 && (
              <tr><td colSpan={8} className="muted center">Операций не найдено</td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <button className="btn tiny" disabled={cur === 0} onClick={() => setPage(0)}>«</button>
        <button className="btn tiny" disabled={cur === 0} onClick={() => setPage(cur - 1)}>‹</button>
        <span>стр. {cur + 1} из {pages}</span>
        <button className="btn tiny" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>›</button>
        <button className="btn tiny" disabled={cur >= pages - 1} onClick={() => setPage(pages - 1)}>»</button>
        <span className="muted small">Нажмите на строку, чтобы увидеть, как операция изменила остатки и кассу</span>
      </div>
    </div>
  )
}
