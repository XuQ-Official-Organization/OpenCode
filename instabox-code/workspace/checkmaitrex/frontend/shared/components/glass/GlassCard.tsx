import GlassSurface from './GlassSurface'
import type { HTMLAttributes, ReactNode } from 'react'

type Props = HTMLAttributes<HTMLDivElement> & {
  interactive?: boolean
  children?: ReactNode
}

/** Elevated interactive glass card (Level 2). */
function GlassCard({ interactive = true, className = '', children, ...rest }: Props) {
  return (
    <GlassSurface
      level={2}
      interactive={interactive}
      className={`glass-card ${className}`.trim()}
      {...rest}
    >
      {children}
    </GlassSurface>
  )
}

export default GlassCard
