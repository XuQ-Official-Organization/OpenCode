import type { HTMLAttributes, ReactNode } from 'react'

type Props = HTMLAttributes<HTMLSpanElement> & {
  tone?: 'neutral' | 'gold' | 'success' | 'error'
  children?: ReactNode
}

function GlassBadge({ tone = 'neutral', className = '', children, ...rest }: Props) {
  return (
    <span
      className={`glass-badge ${className}`.trim()}
      data-tone={tone === 'neutral' ? undefined : tone}
      {...rest}
    >
      {children}
    </span>
  )
}

export default GlassBadge
