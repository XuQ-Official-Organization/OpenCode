import type { ReactNode } from 'react'

export function StatCard({ icon, value, label }: {
  icon: ReactNode
  value: string
  label: string
}) {
  return <article className="learn-stat-card"><span>{icon}</span><strong>{value}</strong><small>{label}</small></article>
}
