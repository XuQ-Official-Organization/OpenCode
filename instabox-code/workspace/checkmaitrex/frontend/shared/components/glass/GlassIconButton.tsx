import type { ButtonHTMLAttributes, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { useGlassInteraction } from './useGlassInteraction'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  children?: ReactNode
}

function GlassIconButton({
  className = '',
  children,
  type = 'button',
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  ...rest
}: Props) {
  const glass = useGlassInteraction<HTMLButtonElement>()
  const chain =
    (glassHandler: (e: ReactPointerEvent<HTMLButtonElement>) => void, userHandler?: typeof glassHandler) =>
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      glassHandler(event)
      userHandler?.(event)
    }

  return (
    <button
      type={type}
      ref={glass.ref}
      className={`glass-icon-button ${className}`.trim()}
      onPointerDown={chain(glass.handlers.onPointerDown, onPointerDown)}
      onPointerMove={chain(glass.handlers.onPointerMove, onPointerMove)}
      onPointerUp={chain(glass.handlers.onPointerUp, onPointerUp)}
      onPointerCancel={chain(glass.handlers.onPointerCancel, onPointerCancel)}
      onPointerLeave={chain(glass.handlers.onPointerLeave, onPointerLeave)}
      {...rest}
    >
      {children}
    </button>
  )
}

export default GlassIconButton
