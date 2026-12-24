import { useMemo, useState } from 'react'
import { Bookmark } from 'lucide-react'
import FeaturedVideo from '../components/FeaturedVideo'
import VideoCard from '../components/VideoCard'
import WatchToolbar from '../components/WatchToolbar'
import VideoPreviewModal from '../components/VideoPreviewModal'
import SeriesCard, {
  type WatchSeries,
} from '../components/SeriesCard'
import EmptyState from '../components/EmptyState'
import { videos } from '../data/videos'
import { categories } from '../data/categories'
import type {
  WatchCategory,
  WatchItem,
} from '../types/watch'
import { repository } from '../../../shared/data/repository'
import '../styles/WatchPage.css'

const series: WatchSeries[] = [
  {
    number: '01',
    title: 'Tournament Series',
    subtitle: 'Events and competitions',
    className: 'series-events',
    category: 'Events',
  },
  {
    number: '02',
    title: 'Player Stories',
    subtitle: 'People behind the board',
    className: 'series-stories',
    category: 'Interviews',
  },
  {
    number: '03',
    title: 'Best of Chess',
    subtitle: 'Memorable chess moments',
    className: 'series-highlights',
    category: 'Highlights',
  },
]

function WatchPage() {
  const [activeCategory, setActiveCategory] =
    useState<WatchCategory>('All')
  const [searchQuery, setSearchQuery] = useState('')
  const [savedVideos, setSavedVideos] = useState<number[]>(() =>
    repository().watchLater(),
  )
  const [showWatchLater, setShowWatchLater] = useState(false)
  const [selectedVideo, setSelectedVideo] =
    useState<WatchItem | null>(null)

  const filteredVideos = useMemo(() => {
    return videos.filter((video) => {
      const matchesCategory =
        activeCategory === 'All' ||
        video.category === activeCategory

      const matchesSearch =
        video.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        video.description.toLowerCase().includes(searchQuery.toLowerCase())

      const matchesSaved =
        !showWatchLater || savedVideos.includes(video.id)

      return matchesCategory && matchesSearch && matchesSaved
    })
  }, [
    activeCategory,
    searchQuery,
    showWatchLater,
    savedVideos,
  ])

  const featuredVideo = videos.find((video) => video.featured)

  const toggleSaved = (id: number) => {
    const next = savedVideos.includes(id)
      ? savedVideos.filter((savedId) => savedId !== id)
      : [...savedVideos, id]
    setSavedVideos(next)
    repository().saveWatchLater(next)
  }

  const openVideo = (video: WatchItem) => {
    setSelectedVideo(video)
  }

  const shareVideo = async (video: WatchItem) => {
    const shareText = `${video.title} — CheckmaîtréX Chess Club`

    if (navigator.share) {
      try {
        await navigator.share({
          title: video.title,
          text: shareText,
          url: window.location.href,
        })
      } catch {
        // Sharing was cancelled or is unavailable.
      }
    } else if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(
          `${shareText}\n${window.location.href}`,
        )
        window.alert('Link copied.')
      } catch {
        window.alert('Unable to copy the link on this device.')
      }
    }
  }

  const visibleVideos = showWatchLater
    ? filteredVideos
    : filteredVideos.filter((video) => !video.featured)

  const handleExplore = () => {
    setSearchQuery('')
    setActiveCategory('All')
    setShowWatchLater(false)
  }

  const selectSeries = (category: WatchSeries['category']) => {
    setActiveCategory(category)
    setShowWatchLater(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="cx-watch-page">
      <header className="cx-watch-header">
        <div className="cx-watch-header-copy">
          <span className="cx-watch-eyebrow">
            CHECKMAÎTRÉX CHESS CLUB
          </span>
          <h1>Watch</h1>
          <p>
            Events, stories, announcements, and moments from the
            chess community.
          </p>
          <span className="glass-badge" data-tone="gold">
            SAMPLE CONTENT — NO VIDEO FILES ATTACHED
          </span>
        </div>

        <div className="cx-watch-header-actions">
          <button
            className="cx-watch-icon-button"
            aria-label="Watch Later"
            onClick={() => {
              setShowWatchLater((value) => !value)
              setActiveCategory('All')
            }}
            title="Watch Later"
          >
            <Bookmark size={19} />
            {savedVideos.length > 0 && (
              <span className="cx-watch-count">
                {savedVideos.length}
              </span>
            )}
          </button>
        </div>
      </header>

      <main className="cx-watch-content">
        {!showWatchLater && featuredVideo && (
          <FeaturedVideo
            video={featuredVideo}
            isSaved={savedVideos.includes(featuredVideo.id)}
            onOpen={openVideo}
            onToggleSaved={toggleSaved}
          />
        )}

        <section className="cx-watch-library-section">
          <div className="cx-watch-section-heading">
            <div>
              <span className="cx-watch-overline">
                EXPLORE CONTENT
              </span>
              <h2>
                {showWatchLater ? 'Watch Later' : 'Discover'}
              </h2>
            </div>

            {showWatchLater && (
              <button
                className="cx-watch-clear-filter"
                onClick={() => setShowWatchLater(false)}
              >
                Back to Watch
              </button>
            )}
          </div>

          <WatchToolbar
            categories={categories}
            activeCategory={activeCategory}
            searchQuery={searchQuery}
            onCategoryChange={setActiveCategory}
            onSearchChange={setSearchQuery}
          />

          <div className="cx-watch-results-heading">
            <div>
              <h3>
                {showWatchLater ? 'Saved videos' : 'Latest content'}
              </h3>
              <span>
                {visibleVideos.length}{' '}
                {visibleVideos.length === 1 ? 'video' : 'videos'}
              </span>
            </div>
          </div>

          {visibleVideos.length > 0 ? (
            <div className="cx-watch-grid">
              {visibleVideos.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  isSaved={savedVideos.includes(video.id)}
                  onOpen={openVideo}
                  onToggleSaved={toggleSaved}
                  onShare={shareVideo}
                />
              ))}
            </div>
          ) : (
            <EmptyState
              showWatchLater={showWatchLater}
              onExplore={handleExplore}
            />
          )}
        </section>

        <section className="cx-watch-playlists">
          <div className="cx-watch-section-heading">
            <div>
              <span className="cx-watch-overline">
                CURATED FOR YOU
              </span>
              <h2>Explore Series</h2>
            </div>
          </div>

          <div className="cx-watch-series-grid">
            {series.map((item) => (
              <SeriesCard
                key={item.number}
                series={item}
                onSelect={selectSeries}
              />
            ))}
          </div>
        </section>

        <footer className="cx-watch-footer">
          <span>CHECKMAÎTRÉX CHESS CLUB</span>
          <p>Every move has a story.</p>
        </footer>
      </main>

      {selectedVideo && (
        <VideoPreviewModal
          video={selectedVideo}
          isSaved={savedVideos.includes(selectedVideo.id)}
          onClose={() => setSelectedVideo(null)}
          onToggleSaved={toggleSaved}
          onShare={shareVideo}
        />
      )}
    </div>
  )
}

export default WatchPage
