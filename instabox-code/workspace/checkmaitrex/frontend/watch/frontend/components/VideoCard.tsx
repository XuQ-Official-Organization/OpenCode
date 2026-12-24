import {
  Bookmark,
  Check,
  Clock3,
  Eye,
  Play,
  Share2,
} from 'lucide-react'
import type { WatchItem } from '../types/watch'

type VideoCardProps = {
  video: WatchItem
  isSaved: boolean
  onOpen: (video: WatchItem) => void
  onToggleSaved: (id: number) => void
  onShare: (video: WatchItem) => void
}

function VideoCard({
  video,
  isSaved,
  onOpen,
  onToggleSaved,
  onShare,
}: VideoCardProps) {
  return (
    <article className="cx-watch-card">
      <button
        className={`cx-watch-thumbnail ${video.thumbnail}`}
        onClick={() => onOpen(video)}
      >
        <span className="cx-watch-thumbnail-brand">
          CHECKMAÎTRÉX
        </span>

        {video.live && (
          <span className="cx-watch-live-badge">
            LIVE
          </span>
        )}

        <span className="cx-watch-thumbnail-play">
          <Play size={19} fill="currentColor" />
        </span>

        <span className="cx-watch-duration">
          {video.duration}
        </span>
        <span className="cx-sr-only">Play {video.title}</span>
      </button>

      <div className="cx-watch-card-info">
        <div className="cx-watch-card-topline">
          <span className="cx-watch-card-category">
            {video.category}
          </span>

          <button
            className={`cx-watch-save-button ${
              isSaved ? 'saved' : ''
            }`}
            aria-label={
              isSaved
                ? 'Remove from Watch Later'
                : 'Save to Watch Later'
            }
            onClick={() => onToggleSaved(video.id)}
          >
            {isSaved ? (
              <Check size={16} />
            ) : (
              <Bookmark size={16} />
            )}
          </button>
        </div>

        <button
          className="cx-watch-card-title"
          onClick={() => onOpen(video)}
        >
          {video.title}
        </button>

        <p>{video.description}</p>

        <div className="cx-watch-card-meta">
          <span>
            <Eye size={13} />
            {video.views}
          </span>
          <span>
            <Clock3 size={13} />
            {video.date}
          </span>
        </div>

        <button
          className="cx-watch-share-link"
          onClick={() => onShare(video)}
        >
          <Share2 size={13} />
          Share
        </button>
      </div>
    </article>
  )
}

export default VideoCard
