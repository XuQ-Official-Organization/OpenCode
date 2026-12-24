import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookmarkX, Play } from 'lucide-react'
import { PanelIntro } from '../PanelIntro'
import GlassButton from '../../../../shared/components/glass/GlassButton'
import { repository } from '../../../../shared/data/repository'
import { videos } from '../../../../watch/frontend/data/videos'

export function WatchLaterPanel() {
  const navigate = useNavigate()
  const [savedIds, setSavedIds] = useState<number[]>(() =>
    repository().watchLater(),
  )
  const saved = videos.filter((video) => savedIds.includes(video.id))

  const remove = (id: number) => {
    const next = savedIds.filter((savedId) => savedId !== id)
    setSavedIds(next)
    repository().saveWatchLater(next)
  }

  return (
    <>
      <PanelIntro
        eyebrow="CCC ACADEMY"
        title="Watch Later"
        description="Videos you bookmarked on the Watch page. Saved on this device in the same library the Watch page uses."
      />

      {saved.length === 0 ? (
        <div className="learn-panel-card">
          <h3>Nothing saved yet</h3>
          <p>Open Watch and tap the bookmark on any sample video to save it here.</p>
          <GlassButton variant="primary" onClick={() => navigate('/watch')}>
            <Play size={15} /> Go to Watch
          </GlassButton>
        </div>
      ) : (
        saved.map((video) => (
          <div className="learn-panel-card" key={video.id}>
            <h3>{video.title}</h3>
            <p>
              {video.category} · {video.duration} · sample content
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <GlassButton onClick={() => navigate('/watch')}>
                <Play size={15} /> Open in Watch
              </GlassButton>
              <GlassButton variant="danger" onClick={() => remove(video.id)}>
                <BookmarkX size={15} /> Remove
              </GlassButton>
            </div>
          </div>
        ))
      )}
    </>
  )
}

export default WatchLaterPanel
