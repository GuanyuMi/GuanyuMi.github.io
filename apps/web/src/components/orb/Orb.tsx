import { useLayoutEffect, useRef } from 'react'
import { makePrint, type Motion } from './print'
import type { PrintRequest } from './print.worker'

function initialMotion(): Motion {
  return {
    time: 0, flow: 0, x: 0, y: 0, focus: 0, pressure: 0,
    targetX: 0, targetY: 0, proximity: 0, held: false,
    pulse: 2, originX: 0, originY: 0,
  }
}

function introSpeed(elapsed: number) {
  const u = Math.max(0, Math.min(1, (elapsed - 1.6) / 3.2))
  return u * u * (3 - 2 * u)
}

function advance(s: Motion, dt: number) {
  const follow = 1 - Math.exp(-dt * 9)
  s.x += (s.targetX - s.x) * follow
  s.y += (s.targetY - s.y) * follow
  // Notice a visitor quickly, but let attention linger after they leave.
  const target = s.held ? 1 : s.proximity
  s.focus += (target - s.focus) * (1 - Math.exp(-dt * (target > s.focus ? 7 : 2.2)))
  s.pressure += (Number(s.held) - s.pressure) * (1 - Math.exp(-dt * 4))
  s.pulse += dt
  s.time += dt
  s.flow += dt * (.35 + .09 * Math.sin(s.time * .73) + .15 * s.focus + .65 * s.pressure)
}

// Prints the orb into its canvas. Where the browser can hand a canvas to a
// worker, the rasteriser runs there and the page only sends the latest state,
// keeping pointer input and scrolling free; otherwise it prints in place.
type Printer = { size: number; resize(size: number): void; paint(state: Motion, turn: number): void; dispose(): void }
const printers = new WeakMap<HTMLCanvasElement, Printer>()

function workerPrinter(canvas: HTMLCanvasElement): Printer | undefined {
  if (typeof Worker === 'undefined' || !('transferControlToOffscreen' in canvas)) return
  const offscreen = canvas.transferControlToOffscreen()
  const worker = new Worker(new URL('./print.worker.ts', import.meta.url), { type: 'module' })
  worker.postMessage({ canvas: offscreen } satisfies PrintRequest, [offscreen])
  let busy = false
  let waiting: [Motion, number] | undefined
  const send = (state: Motion, turn: number) => {
    busy = true
    worker.postMessage({ state, turn, size: printer.size } satisfies PrintRequest)
  }
  // One frame in flight at most; if the page runs ahead, only the newest state is kept.
  worker.onmessage = () => {
    busy = false
    if (waiting) send(...waiting)
    waiting = undefined
  }
  const printer: Printer = {
    size: 0,
    resize(size) { printer.size = size },
    paint(state, turn) {
      if (!printer.size) return
      if (busy) waiting = [{ ...state }, turn]
      else send(state, turn)
    },
    dispose() { worker.terminate() },
  }
  return printer
}

function inPlacePrinter(canvas: HTMLCanvasElement): Printer {
  let paint: ReturnType<typeof makePrint> | undefined
  const printer: Printer = {
    size: 0,
    resize(size) {
      if (size === printer.size) return
      printer.size = size
      paint = makePrint(canvas, size)
    },
    paint(state, turn) { paint?.(state, turn) },
    dispose() {},
  }
  return printer
}

function printerFor(canvas: HTMLCanvasElement) {
  let printer = printers.get(canvas)
  if (!printer) {
    try { printer = workerPrinter(canvas) } catch { printer = undefined }
    printer ??= inPlacePrinter(canvas)
    printers.set(canvas, printer)
  }
  return printer
}

type OrbProps = { playing: boolean; interactive: boolean; origin?: DOMRect }

export function Orb({ playing, interactive, origin }: OrbProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const motion = useRef(initialMotion())
  const intro = useRef(0)
  const active = interactive && playing

  useLayoutEffect(() => {
    const canvas = ref.current!
    const state = motion.current
    let previous = performance.now()
    let frame = 0
    // A canvas can be handed to a worker only once, so the printer outlives
    // this effect and stays with the canvas element.
    const printer = printerFor(canvas)
    function fit() {
      // Past 2× density the grain is finer than the eye resolves; cap the work there.
      const size = Math.min(880, Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2)))
      if (!size) return
      printer.resize(size)
      printer.paint(state, interactive ? 0 : 1)
    }
    const resize = new ResizeObserver(fit)

    // Invert the layout change before the first paint, then turn the actual
    // mesh as the same canvas settles into its place beside the résumé.
    if (origin) {
      const target = canvas.getBoundingClientRect()
      const dx = origin.left + origin.width / 2 - target.left - target.width / 2
      const dy = origin.top + origin.height / 2 - target.top - target.height / 2
      const scale = origin.width / target.width
      const start = performance.now()
      const focus = state.focus
      const pressure = state.pressure
      function settle(now: number) {
        const u = Math.min(1, Math.max(0, (now - start) / 1250))
        // Clear the text early, leaving a longer, slower finish.
        const p = 1 - (1-u)**3 * (1 + 3*u)
        if (u < 1) {
          const lift = Math.min(52, Math.abs(dx) * .12) * 4*p*(1-p)
          canvas.style.transform = `translate3d(${dx*(1-p)}px, ${dy*(1-p)-lift}px, 0) scale(${1 + (scale-1)*(1-p)})`
          state.focus = focus * (1-p)
          state.pressure = pressure * (1-p)
          printer.paint(state, p)
          frame = requestAnimationFrame(settle)
        } else {
          canvas.style.transform = ''
          state.focus = state.pressure = 0
          resize.observe(canvas)
        }
      }
      settle(start)
    } else {
      resize.observe(canvas)
    }

    function animate(now: number) {
      frame = requestAnimationFrame(animate)
      const dt = Math.min((now - previous) / 1000, .08)
      if (!printer.size || dt < .015) return
      previous = now
      intro.current += dt
      const speed = introSpeed(intro.current)
      if (!speed) return
      advance(state, dt * speed)
      printer.paint(state, 0)
    }

    function track(event: PointerEvent) {
      if (!event.isPrimary || (event.pointerType === 'touch' && !state.held)) return
      const rect = canvas.getBoundingClientRect()
      const x = 2 * (event.clientX - rect.left) / rect.width - 1
      const y = 2 * (event.clientY - rect.top) / rect.height - 1
      const distance = Math.hypot(x, y)
      const near = Math.min(1, Math.max(0, (1.95 - distance) / 1.15))
      state.proximity = near * near * (3 - 2 * near)
      if (!near && !state.held) return
      const scale = Math.min(1, .82 / distance)
      state.targetX = x * scale
      state.targetY = y * scale
    }
    function reset() {
      state.held = false
      state.proximity = 0
    }
    if (!playing) intro.current = Infinity
    if (active) {
      frame = requestAnimationFrame(animate)
      window.addEventListener('pointermove', track)
      window.addEventListener('blur', reset)
      document.documentElement.addEventListener('pointerleave', reset)
    }
    return () => {
      reset()
      cancelAnimationFrame(frame)
      canvas.style.transform = ''
      resize.disconnect()
      window.removeEventListener('pointermove', track)
      window.removeEventListener('blur', reset)
      document.documentElement.removeEventListener('pointerleave', reset)
      // Release the worker only once the canvas itself is gone, not on a re-run.
      setTimeout(() => {
        if (canvas.isConnected) return
        printer.dispose()
        printers.delete(canvas)
      })
    }
  }, [active, interactive, playing, origin])

  function release() {
    const s = motion.current
    if (!s.held) return
    s.held = false
    s.originX = s.targetX
    s.originY = s.targetY
    s.pulse = 0
  }

  return <canvas ref={ref} role={active ? 'button' : 'img'} tabIndex={active ? 0 : undefined}
    aria-label={active ? 'Hold to focus the ink. Release to send a ripple.' : 'A sphere of black ink on paper'}
    onPointerDown={event => {
      if (!active || !event.isPrimary || event.button !== 0) return
      intro.current = Infinity
      event.currentTarget.setPointerCapture(event.pointerId)
      const rect = event.currentTarget.getBoundingClientRect()
      const s = motion.current
      s.targetX = 2 * (event.clientX - rect.left) / rect.width - 1
      s.targetY = 2 * (event.clientY - rect.top) / rect.height - 1
      s.held = true
    }}
    onPointerUp={event => {
      if (!event.isPrimary) return
      if (event.pointerType === 'touch') motion.current.proximity = 0
      release()
    }}
    onLostPointerCapture={release}
    onKeyDown={event => {
      if (!active || ![' ', 'Enter'].includes(event.key)) return
      event.preventDefault()
      intro.current = Infinity
      motion.current.targetX = motion.current.targetY = 0
      motion.current.held = true
    }}
    onKeyUp={event => { if ([' ', 'Enter'].includes(event.key)) release() }}
    onBlur={release}
  />
}
