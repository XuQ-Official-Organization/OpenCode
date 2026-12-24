import {
  Bookmark,
  Check,
  Clock3,
  Eye,
  Play,
  Share2,
  X,
} from 'lucide-react'
import type { WatchItem } from '../types/watch'

type VideoPreviewModalProps = {
  video: WatchItem
  isSaved: boolean
  onClose: () => void
  onToggleSaved: (id: number) => void
  onShare: (video: WatchItem) => void
}

function VideoPreviewModal({
  video,
  isSaved,
  onClose,
  onToggleSaved,
  onShare,
}: VideoPreviewModalProps) {
  return (
    <div
      className="cx-watch-modal-backdrop"
      onClick={onClose}
      role="presentation"
    >
      <section
        className="cx-watch-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cx-watch-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="cx-watch-modal-header">
          <span>VIDEO PREVIEW</span>
          <button
            onClick={onClose}
            aria-label="Close preview"
          >
            <X size={20} />
          </button>
        </div>

        <div
          className={`cx-watch-modal-player ${video.thumbnail}`}
        >
          <div className="cx-watch-modal-player-content">
            <Play size={34} />
            <strong>Sample preview</strong>
            <span>
              Sample content only — no video file is attached. Playback
              arrives with real published videos.
            </span>
          </div>
        </div>

        <div className="cx-watch-modal-details">
          <span className="cx-watch-card-category">
            {video.category}
          </span>

          <h2 id="cx-watch-modal-title">
            {video.title}
          </h2>

          <p>{video.description}</p>

          <div className="cx-watch-modal-meta">
            <span>
              <Eye size={14} />
              {video.views}
            </span>
            <span>
              <Clock3 size={14} />
              {video.duration}
            </span>
          </div>

          <div className="cx-watch-modal-actions">
            <button
              className="cx-watch-primary-button"
              onClick={() => onToggleSaved(video.id)}
            >
              {isSaved ? (
                <Check size={16} />
              ) : (
                <Bookmark size={16} />
              )}
              {isSaved ? 'Saved' : 'Watch Later'}
            </button>

            <button
              className="cx-watch-secondary-button"
              onClick={() => onShare(video)}
            >
              <Share2 size={16} />
              Share
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}

export default VideoPreviewModal
