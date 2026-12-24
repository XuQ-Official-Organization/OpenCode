import { useCallback, useEffect, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

export type GlassLightPosition = { x: number; y: number }

/** Pointer position as percentages of the element box, clamped to 0–100. */
export function glassLightPercent(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): GlassLightPosition {
  const toPercent = (value: number, start: number, size: number) => {
    if (size <= 0) return 50
    const percent = ((value - start) / size) * 100
    return Math.round(Math.min(100, Math.max(0, percent)))
  }
  return {
    x: toPercent(clientX, rect.left, rect.width),
    y: toPercent(clientY, rect.top, rect.height),
  }
}

/**
 * Touch-responsive illumination for glass controls.
 *
 * Tracks the pointer while pressed and drives two CSS variables:
 * `--glass-light-x / --glass-light-y` (position %) and `--glass-press`
 * (0 or 1), which the stylesheet turns into a localized highlight and a
 * subtle press deformation. Updates are rAF-throttled and cleaned up on
 * release/cancel; pointer capture keeps drags stable on touch screens.
 */
export function useGlassInteraction<T extends HTMLElement>() {
  const ref = useRef<T | null>(null)
  const pressedRef = useRef(false)
  const frameRef = useRef<number | null>(null)
  const pendingRef = useRef<GlassLightPosition | null>(null)

  // Do not leave a queued animation frame behind when a surface unmounts.
  // This matters for route transitions and rapidly dismissed glass overlays.
  useEffect(() => {
    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current)
        frameRef.current = null
      }
      pendingRef.current = null
      pressedRef.current = false
    }
  }, [])

  const applyPosition = useCallback((event: ReactPointerEvent<T>) => {
    const element = ref.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    const pos = glassLightPercent(event.clientX, event.clientY, rect)
    pendingRef.current = pos
    if (frameRef.current !== null) return
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null
      const latest = pendingRef.current
      if (!latest || !ref.current) return
      ref.current.style.setProperty('--glass-light-x', `${latest.x}%`)
      ref.current.style.setProperty('--glass-light-y', `${latest.y}%`)
    })
  }, [])

  const setPressed = useCallback((pressed: boolean) => {
    pressedRef.current = pressed
    ref.current?.style.setProperty('--glass-press', pressed ? '1' : '0')
  }, [])

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<T>) => {
      setPressed(true)
      applyPosition(event)
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // Pointer capture is a progressive enhancement only.
      }
    },
    [applyPosition, setPressed],
  )

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (!pressedRef.current) return
      applyPosition(event)
    },
    [applyPosition],
  )

  const endPress = useCallback(() => {
    setPressed(false)
  }, [setPressed])

  return {
    ref,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endPress,
      onPointerCancel: endPress,
      onPointerLeave: endPress,
    },
  }
}
