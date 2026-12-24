import { Video } from 'lucide-react'

type EmptyStateProps = {
  showWatchLater: boolean
  onExplore: () => void
}

function EmptyState({
  showWatchLater,
  onExplore,
}: EmptyStateProps) {
  return (
    <div className="cx-watch-empty">
      <div className="cx-watch-empty-icon">
        <Video size={27} />
      </div>

      <h3>
        {showWatchLater
          ? 'No saved videos yet'
          : 'No content found'}
      </h3>

      <p>
        {showWatchLater
          ? 'Save videos to find them here later.'
          : 'Try another category or search term.'}
      </p>

      <button onClick={onExplore}>
        Explore content
      </button>
    </div>
  )
}

export default EmptyState
