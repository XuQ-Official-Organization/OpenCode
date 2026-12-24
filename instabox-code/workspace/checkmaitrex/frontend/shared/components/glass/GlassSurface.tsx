import type { CSSProperties, HTMLAttributes, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { useGlassInteraction } from './useGlassInteraction'

export type GlassLevel = 0 | 1 | 2 | 3 | 4

type Props = HTMLAttributes<HTMLDivElement> & {
  level?: GlassLevel
  interactive?: boolean
  children?: ReactNode
  style?: CSSProperties
}

/**
 * Base Liquid Glass surface. Level 0 is transparent (ambient),
 * 1 = standard panel, 2 = elevated card, 3 = floating, 4 = modal.
 */
function GlassSurface({
  level = 1,
  interactive = false,
  className = '',
  children,
  style,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  ...rest
}: Props) {
  const glass = useGlassInteraction<HTMLDivElement>()
  const levelClass = level === 0 ? '' : `glass-level-${level}`
  const classes = [
    level === 0 ? '' : 'glass-surface',
    levelClass,
    interactive ? 'glass-interactive' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  const chain =
    (glassHandler: (e: ReactPointerEvent<HTMLDivElement>) => void, userHandler?: typeof glassHandler) =>
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (interactive) glassHandler(event)
      userHandler?.(event)
    }

  return (
    <div
      ref={glass.ref}
      className={classes}
      style={style}
      onPointerDown={chain(glass.handlers.onPointerDown, onPointerDown)}
      onPointerMove={chain(glass.handlers.onPointerMove, onPointerMove)}
      onPointerUp={chain(glass.handlers.onPointerUp, onPointerUp)}
      onPointerCancel={chain(glass.handlers.onPointerCancel, onPointerCancel)}
      onPointerLeave={chain(glass.handlers.onPointerLeave, onPointerLeave)}
      {...rest}
    >
      {children}
    </div>
  )
}

export default GlassSurface
