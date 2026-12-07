import { useMemo, useState } from 'react'
import { Adaptation } from './components/Adaptation'
import { Inventory } from './components/Inventory'
import { Operations } from './components/Operations'
import { Report } from './components/Report'
import { Rules } from './components/Rules'
import { Scene } from './components/Scene'
import { EventFeed, MoneyPanel, StagePanel } from './components/Side'
import { CLOSE_HOUR, STAGES } from './game/config'
import { fmt, simulateDays, tick, totalRevenue } from './game/engine'
import { SPEEDS, useGame } from './game/useGame'

type Tab = 'stock' | 'ops' | 'rules' | 'report' | 'adapt'

const TABS: { id: Tab; label: string }[] = [
  { id: 'stock', label: '📦 Склад и цены' },
  { id: 'ops', label: '🧾 Операции' },
  { id: 'rules', label: '⚙️ Автоматизация' },
  { id: 'report', label: '📊 Отчёт и сверка' },
  { id: 'adapt', label: '🧠 Адаптация' },
]

export default function App() {
  const g = useGame()
  const { s, version } = g
  const [tab, setTab] = useState<Tab>('stock')
  const [storeId, setStoreId] = useState('S1')
  const [simDays, setSimDays] = useState(7)
  const [busy, setBusy] = useState(false)

  const revenue = useMemo(() => (s ? totalRevenue(s) : 0), [s, version])
  const today = useMemo(() => {
    if (!s) return { revenue: 0, result: 0, customers: 0 }
    let revenue = 0, result = 0, customers = 0
    for (let i = s.ops.length - 1; i >= 0 && s.ops[i].day === s.day; i--) {
      const o = s.ops[i]
      if (o.type === 'sale') { revenue += o.cashDelta; result += o.cashDelta; customers++ }
      if (o.type === 'purchase' || o.type === 'expense') result += o.cashDelta
    }
    return { revenue, result, customers }
  }, [s, version])

  if (!g.loaded || !s) return <div className="loading">Загрузка сохранения…</div>
  const store = s.stores.find((x) => x.id === storeId) ?? s.stores[0]
  const networkCash = s.stores.reduce((a, x) => a + x.cash, 0)

  const runBulk = (days: number) => {
    g.setRunning(false)
    setBusy(true)
    // даём интерфейсу отрисовать «Генерация…»
    window.setTimeout(() => {
      const t0 = performance.now()
      const r = g.act((st) => simulateDays(st, days))
      setBusy(false)
      g.toast(true, `Сгенерировано ${days} дн.: ${r.ops.toLocaleString('ru-RU')} операций за ${Math.round(performance.now() - t0)} мс. Сверка — во вкладке «Отчёт и сверка».`)
    }, 30)
  }

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="logo">{STAGES[s.stage].icon}</span>
          <div>
            <h1>От ларька до сети</h1>
            <span className={`stage-chip stage-${s.stage}`}>Этап: {STAGES[s.stage].title}</span>
          </div>
        </div>

        <div className="clock">
          <div className="time">
            <b>День {s.day}</b>
            <span>{String(s.hour).padStart(2, '0')}:00</span>
            <div className="bar small day-bar"><i style={{ width: `${((s.hour - 8) / (CLOSE_HOUR - 8)) * 100}%` }} /></div>
          </div>
          <button className={`btn ${g.running ? '' : 'primary'}`} onClick={() => g.setRunning(!g.running)}>
            {g.running ? '⏸ Пауза' : '▶ Играть'}
          </button>
          <div className="seg">
            {SPEEDS.map((sp, i) => (
              <button key={sp.label} className={g.speed === i ? 'on' : ''} onClick={() => g.setSpeed(i)} title={`1 игровой час = ${sp.ms} мс`}>
                {sp.label}
              </button>
            ))}
          </div>
          <button className="btn" onClick={() => g.act((st, ctx) => tick(st, ctx))} title="Прожить один игровой час">+1 час</button>
        </div>

        <div className="bulk">
          <span className="small muted">Сгенерировать поток:</span>
          <input type="number" min={1} max={365} value={simDays} onChange={(e) => setSimDays(Math.max(1, Math.min(365, Number(e.target.value))))} aria-label="Дней" />
          <span className="small">дн.</span>
          <button className="btn" disabled={busy} onClick={() => runBulk(simDays)}>{busy ? '⏳ Генерация…' : '⏩ Симулировать'}</button>
        </div>
      </header>

      <section className="kpis">
        <div className="kpi">
          <small>Касса «{store.name}»</small>
          <b className={store.cash < 0 ? 'neg' : ''}>{fmt(store.cash)}</b>
        </div>
        {s.stores.length > 1 && (
          <div className="kpi">
            <small>Кассы сети ({s.stores.length})</small>
            <b>{fmt(networkCash)}</b>
          </div>
        )}
        <div className="kpi">
          <small>Выручка сегодня · чеков</small>
          <b>{fmt(today.revenue)} <span className="muted">· {today.customers}</span></b>
        </div>
        <div className="kpi">
          <small>Результат сегодня (без аренды)</small>
          <b className={today.result < 0 ? 'neg' : 'pos'}>{fmt(today.result)}</b>
        </div>
        <div className="kpi">
          <small>Накопленная выручка</small>
          <b>{fmt(revenue)}</b>
        </div>
        <div className="kpi wallet">
          <small>👛 Личные деньги владельца</small>
          <b>{fmt(s.ownerWallet)}</b>
        </div>
      </section>

      {s.stores.length > 1 && (
        <nav className="store-tabs">
          {s.stores.map((x) => (
            <button key={x.id} className={x.id === store.id ? 'on' : ''} onClick={() => setStoreId(x.id)}>
              🏪 {x.name} <small>{fmt(x.cash)}</small>
            </button>
          ))}
        </nav>
      )}

      <main className="main-grid">
        <div className="col-main">
          <Scene s={s} store={store} visuals={g.visuals} onDone={g.dropVisual} />
          <details className="card howto" open={s.day === 1 && s.ops.length < 5}>
            <summary>❓ Как играть</summary>
            <ol className="small">
              <li>Во вкладке «Склад и цены» закажите товар у поставщика (🚚) — касса уменьшится, остаток вырастет.</li>
              <li>Нажмите «▶ Играть» — покупатели начнут приходить и покупать. Можно продать и вручную (💰).</li>
              <li>Настройте правило автозаказа, чтобы товар не заканчивался, пока вас нет.</li>
              <li>«⏩ Симулировать» прогоняет несколько дней за секунду — тысячи операций для проверки отчётов.</li>
              <li>Копите выручку → расширяйтесь до магазина → откройте сеть. Условия — справа.</li>
              <li>Популярность товаров подстраивается под то, как вы обслуживаете покупателей (вкладка «Адаптация»).</li>
            </ol>
          </details>
        </div>
        <aside className="col-side">
          <StagePanel s={s} g={g} store={store} revenue={revenue} />
          <MoneyPanel s={s} g={g} store={store} />
          <EventFeed s={s} />
        </aside>
      </main>

      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      <section className="tab-body">
        {tab === 'stock' && <Inventory key={store.id} s={s} g={g} store={store} />}
        {tab === 'ops' && <Operations s={s} version={version} />}
        {tab === 'rules' && <Rules key={store.id} s={s} g={g} storeId={store.id} />}
        {tab === 'report' && <Report s={s} version={version} />}
        {tab === 'adapt' && <Adaptation s={s} g={g} store={store} />}
      </section>

      <footer className="foot">
        <span className="muted small">
          Прогресс сохраняется в браузере (IndexedDB) · {g.saveState === 'saved' ? '✓ сохранено' : g.saveState === 'pending' ? '… сохраняю' : '⚠ ошибка сохранения'}
          {' '}· операций в журнале: {s.ops.length.toLocaleString('ru-RU')}
        </span>
        <button
          className="btn tiny danger"
          onClick={() => {
            if (confirm('Начать новую игру? Весь прогресс, операции и параметры адаптации будут удалены.')) g.resetGame()
          }}
        >
          Новая игра
        </button>
      </footer>

      <div className="toasts" aria-live="polite">
        {g.toasts.map((t) => (
          <div key={t.id} className={`toast ${t.ok ? 'ok' : 'err'}`}>{t.ok ? '✅' : '⛔'} {t.text}</div>
        ))}
      </div>
    </div>
  )
}
