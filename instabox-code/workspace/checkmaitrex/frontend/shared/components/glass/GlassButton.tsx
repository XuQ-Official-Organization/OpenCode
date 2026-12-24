import type { ButtonHTMLAttributes, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { useGlassInteraction } from './useGlassInteraction'

export type GlassButtonVariant = 'default' | 'primary' | 'danger' | 'ghost'

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: GlassButtonVariant
  children?: ReactNode
}

function GlassButton({
  variant = 'default',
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
  const variantClass =
    variant === 'primary'
      ? 'glass-button-primary'
      : variant === 'danger'
        ? 'glass-button-danger'
        : variant === 'ghost'
          ? 'glass-button-ghost'
          : ''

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
      className={`glass-button ${variantClass} ${className}`.trim()}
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

export default GlassButton
