import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'

export function FeatureRow({ icon, title, detail }: {
  icon: ReactNode
  title: string
  detail: string
}) {
  return (
    <article className="learn-feature-row">
      <span>{icon}</span><div><strong>{title}</strong><small>{detail}</small></div><ChevronRight size={17} />
    </article>
  )
}
