import {
  Bookmark,
  Check,
  Play,
  Sparkles,
} from 'lucide-react'
import type { WatchItem } from '../types/watch'

type FeaturedVideoProps = {
  video: WatchItem
  isSaved: boolean
  onOpen: (video: WatchItem) => void
  onToggleSaved: (id: number) => void
}

function FeaturedVideo({
  video,
  isSaved,
  onOpen,
  onToggleSaved,
}: FeaturedVideoProps) {
  return (
    <section className="cx-watch-featured-section">
      <div className="cx-watch-section-heading">
        <div>
          <span className="cx-watch-overline">
            EDITOR'S PICK
          </span>
          <h2>Featured</h2>
        </div>
      </div>

      <article className="cx-watch-featured">
        <div
          className={`cx-watch-featured-art ${video.thumbnail}`}
        >
          <div className="cx-watch-art-label">
            <Sparkles size={13} />
            FEATURED
          </div>

          <div className="cx-watch-featured-watermark">
            <span>CHECKMAÎTRÉX</span>
            <strong>CHESS CLUB</strong>
          </div>

          <button
            className="cx-watch-featured-play"
            aria-label="Play featured video"
            onClick={() => onOpen(video)}
          >
            <Play size={25} fill="currentColor" />
          </button>

          <span className="cx-watch-duration">
            {video.duration}
          </span>
        </div>

        <div className="cx-watch-featured-info">
          <div className="cx-watch-featured-meta">
            <span>{video.category}</span>
            <span>•</span>
            <span>{video.views} views</span>
          </div>

          <h3>{video.title}</h3>
          <p>{video.description}</p>

          <div className="cx-watch-featured-actions">
            <button
              className="cx-watch-primary-button"
              onClick={() => onOpen(video)}
            >
              <Play size={16} fill="currentColor" />
              Watch now
            </button>

            <button
              className={`cx-watch-secondary-button ${
                isSaved ? 'saved' : ''
              }`}
              onClick={() => onToggleSaved(video.id)}
            >
              {isSaved ? (
                <Check size={16} />
              ) : (
                <Bookmark size={16} />
              )}
              {isSaved ? 'Saved' : 'Watch Later'}
            </button>
          </div>
        </div>
      </article>
    </section>
  )
}

export default FeaturedVideo
