import { useEffect, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { LiquidGlass } from 'simple-liquid-glass'
import { LiquidGlassInteractive } from 'simple-liquid-glass/interactive'
import GlassSurface from './GlassSurface'
import { currentGlassQuality } from './glassQuality'

export type LiquidGlassPreset = 'hero' | 'card' | 'nav' | 'modal'

type Props = {
  preset?: LiquidGlassPreset
  interactive?: boolean
  className?: string
  style?: CSSProperties
  children?: ReactNode
  /** Accessible label forwarded to the underlying surface element. */
  'aria-label'?: string
  role?: string
  onPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void
  onPointerMove?: (event: React.PointerEvent<HTMLDivElement>) => void
  onPointerUp?: (event: React.PointerEvent<HTMLDivElement>) => void
  onPointerCancel?: (event: React.PointerEvent<HTMLDivElement>) => void
  onPointerLeave?: (event: React.PointerEvent<HTMLDivElement>) => void
}

const PRESETS: Record<
  LiquidGlassPreset,
  { radius: number; displacementScale: number; level: 2 | 3 | 4 }
> = {
  hero: { radius: 28, displacementScale: 84, level: 2 },
  card: { radius: 24, displacementScale: 30, level: 2 },
  nav: { radius: 26, displacementScale: 64, level: 3 },
  modal: { radius: 24, displacementScale: 48, level: 4 },
}

/**
 * App-wide liquid glass surface powered by simple-liquid-glass (MIT,
 * Copyright (c) 2025 lucaperullo — see docs/liquid-glass/LICENSE_AUDIT.md).
 *
 * Rendering is forced to the SVG displacement path on mobile via
 * `mobileFallback="svg"`: real background refraction in Chromium/Android
 * without spawning WebGL contexts. On low-end devices (quality tier
 * `low`: Save-Data, reduced motion, ≤2 cores / ≤1 GiB) it falls back to
 * the plain CSS glass surface so no filter work is done at all.
 */
function LiquidGlassSurface({
  preset = 'card',
  interactive = false,
  className = '',
  style,
  children,
  'aria-label': ariaLabel,
  role,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
}: Props) {
  const [quality] = useState(() => currentGlassQuality())
  const [isDark, setIsDark] = useState(
    () =>
      typeof document !== 'undefined' &&
      document.documentElement.dataset.theme !== 'light',
  )

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.dataset.theme !== 'light')
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    return () => observer.disconnect()
  }, [])

  const spec = PRESETS[preset]

  if (quality === 'low') {
    return (
      <GlassSurface
        level={spec.level}
        interactive={interactive}
        className={className}
        style={style}
        aria-label={ariaLabel}
        role={role}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={onPointerLeave}
      >
        {children}
      </GlassSurface>
    )
  }

  const Component = interactive ? LiquidGlassInteractive : LiquidGlass
  const extraProps = interactive
    ? ({ elasticity: 0.25 } as const)
    : ({} as const)

  return (
    <Component
      {...extraProps}
      renderer="auto"
      mobileFallback="svg"
      backdropSelector=".app-shell"
      refraction="lens"
      displacementScale={spec.displacementScale}
      radius={spec.radius}
      aberrationIntensity={1.6}
      saturation={150}
      frost={0.12}
      border={0.06}
      borderColor="rgba(240, 212, 138, 0.5)"
      glassColor={
        isDark ? 'rgba(28, 28, 38, 0.42)' : 'rgba(255, 255, 255, 0.34)'
      }
      quality={quality === 'high' ? 'high' : 'standard'}
      reveal="immediate"
      className={className}
      style={style}
      aria-label={ariaLabel}
      role={role}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={onPointerLeave}
    >
      {children}
    </Component>
  )
}

export default LiquidGlassSurface
