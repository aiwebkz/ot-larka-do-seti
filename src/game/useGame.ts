// React-обёртка над движком: хранит состояние в ref, перерисовывает по счётчику
// версий и сохраняет игру в IndexedDB (с задержкой, чтобы не писать на каждый тик).
import { del, get, set } from 'idb-keyval'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createInitialState, tick, type Ctx } from './engine'
import type { GameState, VisualEvent } from './types'

const SAVE_KEY = 'ot-larka-do-seti/game-v1'

export const SPEEDS = [
  { label: '×1', ms: 1500 },
  { label: '×3', ms: 500 },
  { label: '×10', ms: 150 },
]

export interface Toast {
  id: number
  ok: boolean
  text: string
}

let toastId = 1

export function useGame() {
  const ref = useRef<GameState | null>(null)
  const [version, setVersion] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [running, setRunning] = useState(false)
  const [speed, setSpeed] = useState(0)
  const [visuals, setVisuals] = useState<VisualEvent[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const [saveState, setSaveState] = useState<'saved' | 'pending' | 'error'>('saved')
  const saveTimer = useRef<number | undefined>(undefined)

  const scheduleSave = useCallback(() => {
    setSaveState('pending')
    // троттлинг, а не debounce: при быстрой игре сохранение всё равно происходит раз в ~0,7 с
    if (saveTimer.current !== undefined) return
    saveTimer.current = window.setTimeout(() => {
      saveTimer.current = undefined
      if (!ref.current) return
      set(SAVE_KEY, ref.current)
        .then(() => setSaveState('saved'))
        .catch(() => setSaveState('error'))
    }, 700)
  }, [])

  useEffect(() => {
    get<GameState>(SAVE_KEY)
      .then((saved) => {
        ref.current = saved && saved.version === 1 ? saved : createInitialState()
      })
      .catch(() => {
        ref.current = createInitialState()
      })
      .finally(() => {
        setLoaded(true)
        setVersion((v) => v + 1)
      })
  }, [])

  const toast = useCallback((ok: boolean, text: string) => {
    const t = { id: toastId++, ok, text }
    setToasts((ts) => [...ts.slice(-3), t])
    window.setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== t.id)), ok ? 4000 : 7000)
  }, [])

  /** Выполнить действие над состоянием. Если функция вернула {ok, message} — показываем тост. */
  const act = useCallback(
    <R,>(fn: (s: GameState, ctx: Ctx) => R): R => {
      const ctx: Ctx = { visuals: [] }
      const r = fn(ref.current!, ctx)
      if (ctx.visuals!.length) {
        const fresh = ctx.visuals!.slice(-12).map((v, i) => ({ ...v, delay: i * 280 }))
        setVisuals((v) => [...v.slice(-24), ...fresh])
      }
      if (r && typeof r === 'object' && 'ok' in r && 'message' in r) {
        const res = r as unknown as { ok: boolean; message: string }
        toast(res.ok, res.message)
      }
      setVersion((v) => v + 1)
      scheduleSave()
      return r
    },
    [scheduleSave, toast],
  )

  useEffect(() => {
    if (!running || !loaded) return
    const id = window.setInterval(() => {
      act((s, ctx) => tick(s, ctx))
    }, SPEEDS[speed].ms)
    return () => window.clearInterval(id)
  }, [running, speed, loaded, act])

  const resetGame = useCallback(async () => {
    setRunning(false)
    await del(SAVE_KEY)
    ref.current = createInitialState()
    setVisuals([])
    setVersion((v) => v + 1)
    scheduleSave()
    toast(true, 'Новая игра начата')
  }, [scheduleSave, toast])

  const dropVisual = useCallback((id: number) => setVisuals((v) => v.filter((x) => x.id !== id)), [])

  return {
    s: ref.current,
    version,
    loaded,
    running,
    setRunning,
    speed,
    setSpeed,
    act,
    visuals,
    dropVisual,
    toasts,
    toast,
    resetGame,
    saveState,
  }
}

export type Game = ReturnType<typeof useGame>
