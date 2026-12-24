import { ChevronRight } from 'lucide-react'

export type WatchSeries = {
  number: string
  title: string
  subtitle: string
  className: string
  category: 'Events' | 'Interviews' | 'Highlights'
}

type SeriesCardProps = {
  series: WatchSeries
  onSelect: (category: WatchSeries['category']) => void
}

function SeriesCard({
  series,
  onSelect,
}: SeriesCardProps) {
  return (
    <button
      className={`cx-watch-series-card ${series.className}`}
      onClick={() => onSelect(series.category)}
    >
      <span className="cx-watch-series-number">
        {series.number}
      </span>

      <span className="cx-watch-series-title">
        {series.title}
      </span>

      <span className="cx-watch-series-subtitle">
        {series.subtitle}
      </span>

      <ChevronRight size={18} />
    </button>
  )
}

export default SeriesCard
