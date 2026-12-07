import { useMemo, useState } from 'react'
import { productById } from '../game/config'
import { fmt } from '../game/engine'
import { dailySeries, periodReport, reconcile } from '../game/reconcile'
import type { GameState } from '../game/types'
import { LineChart } from './Chart'

const k = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}к` : String(Math.round(v)))

export function Report({ s, version }: { s: GameState; version: number }) {
  const [storeId, setStoreId] = useState<string>('all')
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState<number | ''>('')
  const toDay = to === '' ? s.day : to
  const rep = useMemo(() => periodReport(s, storeId, from, toDay), [s, version, storeId, from, toDay]) // eslint-disable-line react-hooks/exhaustive-deps
  const rec = useMemo(() => reconcile(s), [s, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const series = useMemo(() => dailySeries(s, storeId), [s, version, storeId]) // eslint-disable-line react-hooks/exhaustive-deps
  const diff = rep.cashEnd - rep.cashEndFromFormula

  const lines: [string, number, string?][] = [
    ['Выручка (продажи)', rep.revenue],
    ['− Закупки у поставщика', -rep.purchases],
    ['− Аренда', -rep.rent],
    ['− Зарплата', -rep.salary],
  ]

  return (
    <div className="report">
      <div className="toolbar wrap">
        {s.stores.length > 1 && (
          <select value={storeId} onChange={(e) => setStoreId(e.target.value)} aria-label="Магазин">
            <option value="all">Вся сеть</option>
            {s.stores.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        )}
        <label className="small">Период: день <input className="w-day" type="number" min={1} value={from} onChange={(e) => setFrom(Math.max(1, Number(e.target.value)))} /></label>
        <label className="small">по <input className="w-day" type="number" min={1} placeholder={String(s.day)} value={to} onChange={(e) => setTo(e.target.value === '' ? '' : Number(e.target.value))} /></label>
        <button className="btn tiny ghost" onClick={() => { setFrom(Math.max(1, s.day - 6)); setTo('') }}>Последние 7 дней</button>
        <button className="btn tiny ghost" onClick={() => { setFrom(1); setTo('') }}>Всё время</button>
        <span className="muted small">День {s.day} ещё идёт — его аренда спишется при закрытии.</span>
      </div>

      <div className="report-grid">
        <section className="card">
          <h3>📊 Результат за период (дни {from}–{toDay})</h3>
          <table className="tbl pl">
            <tbody>
              {lines.map(([label, v]) => (
                <tr key={label}><td>{label}</td><td className={`num ${v < 0 ? 'neg' : ''}`}>{fmt(v)}</td></tr>
              ))}
              <tr className="total"><td>= Операционный результат</td><td className={`num ${rep.operatingResult < 0 ? 'neg' : 'pos'}`}>{fmt(rep.operatingResult)}</td></tr>
              <tr className="muted"><td>Себестоимость проданного (справочно)</td><td className="num">{fmt(rep.cogs)}</td></tr>
              <tr className="muted"><td>Валовая прибыль = выручка − себестоимость (справочно)</td><td className="num">{fmt(rep.revenue - rep.cogs)}</td></tr>
            </tbody>
          </table>
          <p className="muted small">
            Результат считается кассовым методом: закупка — расход в момент поставки, даже если товар ещё на полке.
            Поэтому в дни крупных закупок результат ниже, а «валовая прибыль» показывает маржу только по проданному.
            Инвестиции в расширение, вклад капитала, переводы и деньги, забранные владельцем, в результат не входят.
          </p>
        </section>

        <section className="card">
          <h3>💵 Движение кассы</h3>
          <table className="tbl pl">
            <tbody>
              <tr><td>Касса на начало дня {from}</td><td className="num">{fmt(rep.cashStart)}</td></tr>
              <tr><td>+ Вклад капитала</td><td className="num">{fmt(rep.capital)}</td></tr>
              <tr><td>+ Операционный результат</td><td className="num">{fmt(rep.operatingResult)}</td></tr>
              <tr><td>− Инвестиции (расширение, открытие)</td><td className="num">{fmt(-rep.investments)}</td></tr>
              <tr><td>± Переводы между магазинами</td><td className="num">{fmt(rep.transfersNet)}</td></tr>
              <tr className="owner-row"><td>− Забрано владельцем себе</td><td className="num">{fmt(-rep.withdrawals)}</td></tr>
              <tr className="total"><td>= Касса на конец (по формуле)</td><td className="num">{fmt(rep.cashEndFromFormula)}</td></tr>
              <tr><td>Касса на конец (сумма операций)</td><td className="num">{fmt(rep.cashEnd)}</td></tr>
            </tbody>
          </table>
          <p className={`check ${Math.abs(diff) < 0.01 ? 'ok' : 'bad'}`}>
            {Math.abs(diff) < 0.01 ? '✅ Формула сходится с операциями' : `❌ Расхождение ${fmt(diff)}`} · {rep.opsCount.toLocaleString('ru-RU')} операций,
            {' '}{rep.salesCount.toLocaleString('ru-RU')} чеков, {rep.unitsSold.toLocaleString('ru-RU')} шт продано
          </p>
        </section>
      </div>

      <section className="card">
        <h3>📈 По дням</h3>
        <LineChart
          yFormat={k}
          series={[
            { name: 'Выручка', color: '#f97316', points: series.map((p) => [p.day, p.revenue]) },
            { name: 'Операционный результат', color: '#16a34a', points: series.map((p) => [p.day, p.result]) },
          ]}
        />
      </section>

      <section className="card">
        <h3>🔎 Сверка состояния с журналом</h3>
        <p className="muted small">
          Кассы, остатки и личные деньги пересчитываются заново из всех {rec.opsChecked.toLocaleString('ru-RU')} операций и сравниваются с
          текущим состоянием игры. Дополнительно проверяется, что у каждой операции «касса до» совпадает с «кассой после» предыдущей.
        </p>
        <p className={`check ${rec.ok ? 'ok' : 'bad'}`}>{rec.ok ? '✅ Всё сходится' : '❌ Найдены расхождения'}</p>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr><th>Магазин</th><th className="num">Касса (состояние)</th><th className="num">Σ операций</th><th>Остатки: состояние / Σ операций</th><th>Цепочка</th></tr>
            </thead>
            <tbody>
              {rec.stores.map((r) => (
                <tr key={r.storeId}>
                  <td>{r.ok ? '✅' : '❌'} {r.name}</td>
                  <td className="num">{fmt(r.cashState)}</td>
                  <td className="num">{fmt(r.cashFromOps)}</td>
                  <td className="small">
                    {r.stock.map((x) => (
                      <span key={x.productId} className={`chip ${x.state === x.fromOps ? '' : 'bad'}`}>
                        {productById[x.productId].emoji} {x.state}/{x.fromOps}
                      </span>
                    ))}
                  </td>
                  <td>{r.chainBreaks === 0 ? 'без разрывов' : `${r.chainBreaks} разрывов`}</td>
                </tr>
              ))}
              <tr className="owner-row">
                <td>👛 Личные деньги владельца</td>
                <td className="num">{fmt(rec.ownerState)}</td>
                <td className="num">{fmt(rec.ownerFromOps)}</td>
                <td colSpan={2} className="muted small">Учитываются отдельно от касс магазинов</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
