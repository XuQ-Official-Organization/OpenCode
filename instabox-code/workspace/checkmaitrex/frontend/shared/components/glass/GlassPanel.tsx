import GlassSurface from './GlassSurface'
import type { GlassLevel } from './GlassSurface'
import type { HTMLAttributes, ReactNode } from 'react'

type Props = HTMLAttributes<HTMLDivElement> & {
  level?: Exclude<GlassLevel, 0>
  children?: ReactNode
}

/** Standard glass panel (Level 1 by default). Keeps legacy .glass-panel styling. */
function GlassPanel({ level = 1, className = '', children, ...rest }: Props) {
  return (
    <GlassSurface
      level={level}
      className={`glass-panel ${className}`.trim()}
      {...rest}
    >
      {children}
    </GlassSurface>
  )
}

export default GlassPanel
