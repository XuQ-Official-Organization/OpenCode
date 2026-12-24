import { playerProfile } from '../../../shared/data/playerProfile'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import MaitronXAssistant from '../../../shared/features/assistant/frontend/components/MaitronXAssistant'
import DailyQuote from '../components/DailyQuote'
import LiquidGlassSurface from '../../../shared/components/glass/LiquidGlassSurface'
type DailyChessCornerContent = ReturnType<typeof import('../lib/chessCornerContent').getDailyChessCornerContent>
import StreakBadge from '../../../shared/features/streak/frontend/components/StreakBadge'
import '../styles/HomePage.css'
import {
  ChevronRight,
  Bell,
  Store,
  Search,
  Puzzle,
  Bot,
  GraduationCap,
  BookOpen,
  Trophy,
  Clock3,
  Crown,
  Swords,
  CircleUserRound,
  UsersRound,
  Grid2X2,
  ChevronDown,
  CalendarDays,
  Lightbulb,
  Sparkles,
  Target,
  Newspaper,
} from 'lucide-react'

const featuredChessNews = [
  { category: 'TOURNAMENT SPOTLIGHT', label: 'SAMPLE STORY', headline: 'The Moments That Define a Championship Run', summary: 'A closer look at preparation, momentum, and the critical decisions that shape elite tournament performances.', meta: 'CHECKMAÎTRÉX NEWS DESK', accent: 'championship' },
  { category: 'PLAYER STORIES', label: 'SAMPLE STORY', headline: 'How the Next Generation Is Changing the Game', summary: 'New approaches to training, technology, and competition are influencing how ambitious players develop.', meta: 'CHECKMAÎTRÉX NEWS DESK', accent: 'players' },
  { category: 'CHESS CULTURE', label: 'SAMPLE STORY', headline: 'Beyond the Board: The Global Chess Community', summary: 'From local clubs to international events, explore the people and ideas bringing more players into chess.', meta: 'CHECKMAÎTRÉX NEWS DESK', accent: 'community' },
]

const features = [
  {
    title: 'Puzzles',
    description: 'Improve your tactical vision',
    icon: Puzzle,
    label: 'TRAINING',
    color: 'gold',
  },
  {
    title: 'Play Bots',
    description: 'Challenge chess personalities',
    icon: Bot,
    label: 'PLAY',
    color: 'blue',
  },
  {
    title: 'Play Coach',
    description: 'Practice with your chess coach',
    icon: GraduationCap,
    label: 'PRACTICE',
    color: 'purple',
  },
  {
    title: 'Learn',
    description: 'Explore chess lessons',
    icon: BookOpen,
    label: 'EDUCATION',
    color: 'green',
  },
]

const featureDestinations: Record<string, string> = {
  Puzzles: '/puzzles',
  'Play Bots': '/play/computer',
  'Play Coach': '/play/coach',
  Learn: '/learn',
}

const ratings = [
  { name: 'Bullet', rating: '—' },
  { name: 'Blitz', rating: '—' },
  { name: 'Rapid', rating: '—' },
  { name: 'Classical', rating: '—' },
  { name: 'Daily', rating: '—' },
  { name: 'All Stats', rating: '—' },
]

const friends = [
  { name: 'PlayerOne', username: '@playerone', status: 'online', rating: 1842 },
  { name: 'KnightMaster', username: '@knightmaster', status: 'online', rating: 1720 },
  { name: 'ChessFan', username: '@chessfan', status: 'online', rating: 1650 },
  { name: 'QueenSide', username: '@queenside', status: 'offline', rating: 1904 },
  { name: 'EndgamePro', username: '@endgamepro', status: 'offline', rating: 2012 },
]

const games = [
  {
    opponent: 'Opponent One',
    result: 'Victory',
    color: 'win',
    mode: 'Blitz',
    time: '5 + 0',
    date: 'Today',
    rating: '+12',
  },
  {
    opponent: 'Opponent Two',
    result: 'Defeat',
    color: 'loss',
    mode: 'Rapid',
    time: '10 + 0',
    date: 'Yesterday',
    rating: '-8',
  },
  {
    opponent: 'Opponent Three',
    result: 'Draw',
    color: 'draw',
    mode: 'Bullet',
    time: '1 + 0',
    date: 'Yesterday',
    rating: '0',
  },
]

const homeVariantGroups = [
  { title: 'CLASSIC & MAINSTREAM', items: [
    ['Standard', true], ['Chess960', true], ['King of the Hill', true], ['Three-Check', true],
    ['Crazyhouse', true], ['Anti-Chess', true], ['Atomic', true], ['Horde', true], ['Racing Kings', true],
  ] },
  { title: 'ADVANCED VARIANTS', items: [
    ['Bughouse Chess', false], ['Fog of War Chess', false], ['Duck Chess', false], ['Four-Player Chess', false],
    ['Blindfold Chess', false], ['Seirawan Chess', false], ['No Castling Chess', false], ['Torpedo Chess', false],
    ['Capture Anything Chess', false], ['Chaturanga', false], ['Spell Chess', false],
  ] },
  { title: 'MULTIPLAYER & ALTERNATIVE BOARDS', items: [
    ['Three-Player Chess', false], ['Five-Player Chess', false], ['Circular Chess', false], ['Cylinder Chess', false],
    ['Alice Chess', false], ['Capablanca Chess', false], ['Grand Chess', false], ['Embassy Chess', false],
  ] },
  { title: 'INTERNATIONAL CHESS GAMES', items: [
    ['Xiangqi (Chinese Chess)', false], ['Shogi (Japanese Chess)', false], ['Makruk (Thai Chess)', false],
    ['Janggi (Korean Chess)', false], ['Sittuyin (Burmese Chess)', false], ['Shatranj', false],
    ['Ouk Chatrang (Cambodian Chess)', false],
  ] },
  { title: 'EXPERIMENTAL & COMMUNITY', items: [
    ['Gothic Chess', false], ['Omega Chess', false], ['Gothic Random Chess', false], ['Monster Chess', false],
    ['Extinction Chess', false], ['Benedict Chess', false], ['Knightmate Chess', false],
    ['Maharajah and the Sepoys', false], ['Double Chess', false], ['Progressive Chess', false],
  ] },
].flatMap((group) => group.items.map(([name, selectable]) => ({
  name: String(name),
  group: group.title,
  selectable: Boolean(selectable),
})))



function RatingIcon({ name }: { name: string }) {
  const common = {
    width: 25,
    height: 25,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  }

  switch (name) {

    case 'Bullet':
      return (
        <svg {...common}>
          <path
            d="M4 17.5 15.2 6.3c1.5-1.5 3.5-2 5.3-1.5.5 1.8 0 3.8-1.5 5.3L7.8 21.3 4 17.5Z"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinejoin="round"
          />
          <path d="m7.8 13.7 2.5 2.5" stroke="#171717" strokeWidth="1.3" />
        </svg>
      )


    case 'Blitz':
      return (
        <svg {...common}>
          <path d="M13 2 4 14h7l-1 8 10-13h-7l1-7Z" />
        </svg>
      )

    case 'Rapid':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l4 2" />
          <path d="M9 2h6" />
        </svg>
      )


    case 'Classical':
      return (
        <svg {...common}>
          <path d="M7 7V4.5h3V7m4 0V4.5h3V7" />
          <rect x="3" y="7" width="18" height="14" rx="2.5" />
          <path d="M12 7v14" />
          <rect x="5.5" y="10" width="4.5" height="4" rx=".5" />
          <rect x="14" y="10" width="4.5" height="4" rx=".5" />
          <path d="M6.5 17h3m5 0h3" />
        </svg>
      )


    case 'Daily':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
        </svg>
      )

    case 'All Stats':
      return (
        <svg {...common}>
          <path d="M4 20V10m5 10V4m5 16v-7m5 7V7" />
          <path d="M2 20h20" />
        </svg>
      )

    default:
      return null
  }
}


  function HomePage() {
  const navigate = useNavigate() 
  const featureTrackRef = useRef<HTMLDivElement>(null)
  const newsTrackRef = useRef<HTMLDivElement>(null)
  const newsAutoScrollPauseUntilRef = useRef(0)
  const chessCornerTrackRef = useRef<HTMLDivElement>(null)
  const autoScrollPauseUntilRef = useRef(0)
  const [featureIndex, setFeatureIndex] = useState(0)
  const [newsIndex, setNewsIndex] = useState(0)
  const [chessCornerIndex, setChessCornerIndex] = useState(0)
  const [isCommandDockOpen, setIsCommandDockOpen] = useState(false)
  const [currentTime, setCurrentTime] = useState(() => new Date())
  const [chessCornerContent, setChessCornerContent] = useState<DailyChessCornerContent | null>(null)
  const currentDateKey = currentTime.toDateString()

  // Keep the sizeable Chess Corner libraries out of the initial Home chunk.
  // The content module is fetched asynchronously and cached by the browser.
  useEffect(() => {
    let cancelled = false
    void import('../lib/chessCornerContent')
      .then(({ getDailyChessCornerContent }) => {
        if (!cancelled) setChessCornerContent(getDailyChessCornerContent(currentTime))
      })
      .catch(() => {
        if (!cancelled) setChessCornerContent(null)
      })
    return () => {
      cancelled = true
    }
  }, [currentDateKey])

  useEffect(() => {
    const clock = window.setInterval(() => {
      setCurrentTime(new Date())
    }, 60_000)

    return () => window.clearInterval(clock)
  }, [])

  useEffect(() => {
    if (!isCommandDockOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsCommandDockOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [isCommandDockOpen])

  useEffect(() => {
    const interval = window.setInterval(() => {
      const track = newsTrackRef.current
      if (!track || featuredChessNews.length < 2 || document.visibilityState !== 'visible' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        Date.now() < newsAutoScrollPauseUntilRef.current) return
      const cards = Array.from(track.children) as HTMLElement[]
      if (cards.length < 2) return
      const nextIndex = (newsIndex + 1) % cards.length
      const nextCard = cards[nextIndex]
      track.scrollTo({ left: nextCard.offsetLeft - track.offsetLeft, behavior: 'smooth' })
      setNewsIndex(nextIndex)
    }, 6500)
    return () => window.clearInterval(interval)
  }, [newsIndex])

  useEffect(() => {
    const interval = window.setInterval(() => {
      const track = chessCornerTrackRef.current
      if (
        !track ||
        document.visibilityState !== 'visible' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        Date.now() < autoScrollPauseUntilRef.current
      ) return

      const cards = Array.from(track.children) as HTMLElement[]
      if (cards.length < 2) return

      let activeIndex = 0
      let nearestDistance = Number.POSITIVE_INFINITY

      cards.forEach((card, index) => {
        const distance = Math.abs(
          card.offsetLeft - track.offsetLeft - track.scrollLeft
        )
        if (distance < nearestDistance) {
          nearestDistance = distance
          activeIndex = index
        }
      })

      const nextIndex = (activeIndex + 1) % cards.length
      const nextCard = cards[nextIndex]

      track.scrollTo({
        left: nextCard.offsetLeft - track.offsetLeft,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
      setChessCornerIndex(nextIndex)
    }, 5000)

    return () => window.clearInterval(interval)
  }, [])
  const [savedProfile] = useState<{
    accountName?: string
    username?: string
    profilePhoto?: string
  }>(() => {
    try {
      const saved = localStorage.getItem('cx-profile-preview')
      if (!saved) return {}

      const parsed: unknown = JSON.parse(saved)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {}
      }

      const profile = parsed as Record<string, unknown>

      return {
        accountName:
          typeof profile.accountName === 'string'
            ? profile.accountName
            : undefined,
        username:
          typeof profile.username === 'string'
            ? profile.username
            : undefined,
        profilePhoto:
          typeof profile.profilePhoto === 'string'
            ? profile.profilePhoto
            : undefined,
      }
    } catch {
      return {}
    }
  })

  const displayName =
    savedProfile.accountName?.trim() ||
    savedProfile.username?.trim() ||
    playerProfile.accountName

  const welcomeName =
    (savedProfile.accountName?.trim() &&
      savedProfile.accountName.trim() !== 'Player Name'
      ? savedProfile.accountName.trim()
      : '') ||
    savedProfile.username?.trim() ||
    (playerProfile.accountName !== 'Player Name'
      ? playerProfile.accountName
      : 'Chess Player')

  const hour = currentTime.getHours()
  const welcomeGreeting =
    hour >= 5 && hour < 12
      ? 'Good morning'
      : hour >= 12 && hour < 17
        ? 'Good afternoon'
        : hour >= 17 && hour < 21
          ? 'Good evening'
          : 'Welcome, night owl'

  const welcomeMessage =
    hour >= 5 && hour < 12
      ? 'Start your day with a smart move.'
      : hour >= 12 && hour < 17
        ? 'Take a moment to sharpen your game.'
        : hour >= 17 && hour < 21
          ? 'Your next great move starts here.'
          : 'A quiet moment for a sharper game.'

  const welcomeDate = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(currentTime)

  const verifiedTitle =
    playerProfile.chessTitle &&
    playerProfile.chessTitle.verificationStatus === 'verified' &&
    !playerProfile.chessTitle.isSample
      ? playerProfile.chessTitle.value.trim()
      : ''
    const updateFeatureIndex = () => {
  const track = featureTrackRef.current
    if (!track) return

    const cards = Array.from(track.children) as HTMLElement[]
    if (!cards.length) return

    let closestIndex = 0
    let smallestDistance = Infinity

    cards.forEach((card, index) => {
      const distance = Math.abs(card.offsetLeft - track.scrollLeft - track.offsetLeft)

      if (distance < smallestDistance) {
        smallestDistance = distance
        closestIndex = index
      }
    })

    setFeatureIndex(closestIndex)
  }

  const goToFeature = (index: number) => {
    const track = featureTrackRef.current
    const card = track?.children[index] as HTMLElement | undefined

    if (!track || !card) return

    track.scrollTo({
      left: card.offsetLeft - track.offsetLeft,
      behavior: 'smooth',
    })

    setFeatureIndex(index)
  }

  const visibleFriends = [
    ...friends.filter((friend) => friend.status === 'online'),
    ...friends.filter((friend) => friend.status !== 'online'),
  ]

  return (
    <div className="cx-home">
      <header className="cx-topbar">
                <div className="cx-user-area">
          <button
            type="button"
            className="cx-avatar"
            aria-label="Player profile"
            onClick={() => navigate('/profile')}
                      >
            {savedProfile.profilePhoto ? (
              <img
                src={savedProfile.profilePhoto}
                alt=""
              />
            ) : (
              <CircleUserRound size={25} />
            )}
          </button>

          <div className="cx-user-details">
            <div className="cx-player-name-line">
              {verifiedTitle && (
                <span className="cx-player-title">
                  {verifiedTitle}
                </span>
              )}

              <strong className="cx-player-name">
                {displayName}
              </strong>

              <button
                className="cx-user-streak cx-user-streak-button"
                type="button"
                aria-label={`Open CheckmaîtréX Streak — ${playerProfile.streak}`}
                onClick={() => navigate('/streak')}
              >
                <StreakBadge
                  days={playerProfile.streak}
                  size="compact"
                />
                <strong>{playerProfile.streak}</strong>
              </button>
            </div>
          </div>
        </div>

        <div className="cx-top-actions">
          <div className="cx-standard-actions" aria-label="Home quick actions">
            <button className="cx-icon-button" aria-label="Notifications" type="button" onClick={() => navigate('/notifications')}><Bell size={19} /></button>
            <button className="cx-icon-button" aria-label="Search" type="button" onClick={() => navigate('/search')}><Search size={19} /></button>
            <button className="cx-icon-button" aria-label="Open CheckmaîtréX Official Store" type="button" onClick={() => window.open('https://checkmaitrex-official-store.pages.dev', '_blank', 'noopener,noreferrer')}><Store size={19} /></button>
            <a className="cx-icon-button" href="https://checkmaitrex-chess-club.pages.dev" target="_blank" rel="noopener noreferrer" aria-label="Open CheckmaîtréX Chess Club (opens in a new tab)" title="CheckmaîtréX Chess Club"><UsersRound size={19} aria-hidden="true" /></a>
            <a className="cx-icon-button" href="https://checkmaitrex-chess-academy.pages.dev" target="_blank" rel="noopener noreferrer" aria-label="Open CheckmaîtréX Chess Academy (opens in a new tab)" title="CheckmaîtréX Chess Academy"><GraduationCap size={19} aria-hidden="true" /></a>
          </div>
          <div className="cx-command-dock">
            <button type="button" className={`cx-command-trigger ${isCommandDockOpen ? 'is-open' : ''}`} aria-label="TOOLS — open Home command dock" aria-expanded={isCommandDockOpen} aria-controls="cx-home-command-panel" onClick={() => setIsCommandDockOpen((open) => !open)}>
              <Grid2X2 size={18} aria-hidden="true" /><span>TOOLS</span><ChevronDown size={14} aria-hidden="true" />
            </button>
            {isCommandDockOpen && (
              <div className="cx-command-panel glass-morph-in" id="cx-home-command-panel" role="group" aria-label="Home tools">
                <div className="cx-command-panel-heading">
                  <div><span>QUICK ACCESS</span><strong>Command Dock</strong></div>
                  <button type="button" className="cx-command-close" aria-label="Close command dock" onClick={() => setIsCommandDockOpen(false)}>×</button>
                </div>
                <div className="cx-command-grid">
                  <button type="button" className="cx-command-item" onClick={() => { setIsCommandDockOpen(false); navigate('/notifications') }}><Bell size={19} /><span>Notifications</span></button>
                  <button type="button" className="cx-command-item" onClick={() => { setIsCommandDockOpen(false); navigate('/search') }}><Search size={19} /><span>Search</span></button>
                  <button type="button" className="cx-command-item" onClick={() => { setIsCommandDockOpen(false); window.open('https://checkmaitrex-official-store.pages.dev', '_blank', 'noopener,noreferrer') }}><Store size={19} /><span>Official Store</span></button>
                  <a className="cx-command-item" href="https://checkmaitrex-chess-club.pages.dev" target="_blank" rel="noopener noreferrer" onClick={() => setIsCommandDockOpen(false)}><UsersRound size={19} /><span>Chess Club</span></a>
                  <a className="cx-command-item" href="https://checkmaitrex-chess-academy.pages.dev" target="_blank" rel="noopener noreferrer" onClick={() => setIsCommandDockOpen(false)}><GraduationCap size={19} /><span>Chess Academy</span></a>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>
       <main className="cx-main-content">
  <section className="cx-section">
    <LiquidGlassSurface preset="hero" className="cx-welcome-card" role="region" aria-label="Personalized welcome">
      <div className="cx-welcome-copy">
        <span className="cx-welcome-date">{welcomeDate}</span>
        <h1>
          {welcomeGreeting}, <span>{welcomeName}</span>
        </h1>
        <p>{welcomeMessage}</p>
      </div>
      <div className="cx-welcome-emblem" aria-hidden="true">
        <span>♞</span>
        <small>MAKE YOUR NEXT MOVE</small>
      </div>
    </LiquidGlassSurface>

    <section className="cx-section cx-news-section" aria-labelledby="cx-news-title">
      <div className="cx-section-heading cx-news-heading">
        <div>
          <span className="cx-overline">LATEST NEWS & UPDATES</span>
          <h2 id="cx-news-title">Chess World Today</h2>
        </div>
        <span className="cx-news-hint">Auto-scroll · Swipe to explore</span>
      </div>
      <div
        className="cx-news-track glass-edge-fade-x"
        ref={newsTrackRef}
        role="region"
        aria-label="Chess World Today featured stories"
        aria-roledescription="carousel"
        tabIndex={0}
        onScroll={() => {
          const track = newsTrackRef.current
          if (!track) return
          const cards = Array.from(track.children) as HTMLElement[]
          let closest = 0
          let distance = Number.POSITIVE_INFINITY
          cards.forEach((card, index) => {
            const current = Math.abs(card.offsetLeft - track.offsetLeft - track.scrollLeft)
            if (current < distance) { distance = current; closest = index }
          })
          setNewsIndex(closest)
        }}
        onPointerDown={() => { newsAutoScrollPauseUntilRef.current = Date.now() + 10000 }}
        onTouchStart={() => { newsAutoScrollPauseUntilRef.current = Date.now() + 10000 }}
        onWheel={() => { newsAutoScrollPauseUntilRef.current = Date.now() + 10000 }}
        onKeyDown={(event) => {
          newsAutoScrollPauseUntilRef.current = Date.now() + 10000
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
          event.preventDefault()
          const track = newsTrackRef.current
          if (!track) return
          const cards = Array.from(track.children) as HTMLElement[]
          if (!cards.length) return
          const direction = event.key === 'ArrowRight' ? 1 : -1
          const nextIndex = (newsIndex + direction + cards.length) % cards.length
          track.scrollTo({
            left: cards[nextIndex].offsetLeft - track.offsetLeft,
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          })
          setNewsIndex(nextIndex)
        }}
      >
        {featuredChessNews.map((story, index) => (
          <article className={"cx-news-card cx-news-" + story.accent} key={story.headline} aria-label={"Story " + (index + 1) + " of " + featuredChessNews.length}>
            <div className="cx-news-card-copy">
              <div className="cx-news-card-topline">
                <span className="cx-news-category">{story.category}</span>
                <span className="cx-news-preview-label">{story.label}</span>
              </div>
              <h3>{story.headline}</h3>
              <p>{story.summary}</p>
              <div className="cx-news-card-footer">
                <span className="cx-news-author-line" />
                <strong>{story.meta}</strong>
              </div>
            </div>
            <div className="cx-news-art" aria-hidden="true">
              <div className="cx-news-art-grid" />
              <span className="cx-news-art-piece">♞</span>
              <span className="cx-news-art-mark">{String(index + 1).padStart(2, '0')}</span>
              <Newspaper className="cx-news-art-icon" size={22} />
            </div>
          </article>
        ))}
      </div>
      {featuredChessNews.length > 1 && (
        <div className="cx-news-indicators" aria-label="Featured news slides">
          {featuredChessNews.map((story, index) => (
            <button
              key={story.headline}
              type="button"
              className={"cx-news-dot " + (newsIndex === index ? 'active' : '')}
              aria-label={"Show story " + (index + 1) + ": " + story.headline}
              aria-current={newsIndex === index ? 'true' : undefined}
              onClick={() => {
                const track = newsTrackRef.current
                const card = track?.children[index] as HTMLElement | undefined
                if (!track || !card) return
                newsAutoScrollPauseUntilRef.current = Date.now() + 10000
                track.scrollTo({ left: card.offsetLeft - track.offsetLeft, behavior: 'smooth' })
                setNewsIndex(index)
              }}
            />
          ))}
        </div>
      )}
    </section>

    <section className="cx-section cx-home-discovery" aria-label="Chess events and daily discovery">
      <section className="cx-section cx-puzzle-day" aria-labelledby="cx-puzzle-day-title">
        <div className="cx-section-heading">
          <div>
            <span className="cx-overline">DAILY TACTICAL CHALLENGE</span>
            <h2 id="cx-puzzle-day-title">Puzzle of the Day</h2>
          </div>
          <span className="cx-preview-tag">DAILY FEATURE</span>
        </div>
        <div className="cx-puzzle-day-card">
          <div className="cx-puzzle-board" role="img" aria-label="Illustrative chess puzzle board">
            {['♜','','','♚','','','', '', '','','♟','','♟','','','', '','','','','♙','','','', '','','♙','','','','','', '','','','','♕','','','', '','','','','','','','', '','','','','','','','', '','','','','♔','','',''].map((piece, index) => (
              <span className={(Math.floor(index / 8) + index % 8) % 2 === 0 ? 'light' : 'dark'} key={index}>{piece}</span>
            ))}
          </div>
          <div className="cx-puzzle-copy">
            <span className="cx-puzzle-kicker">TODAY'S POSITION · PREVIEW</span>
            <h3>Find the best move</h3>
            <p>Test your calculation with one carefully selected position. Solve it to reveal the tactical idea.</p>
            <div className="cx-puzzle-meta"><span>Difficulty: Intermediate</span><span>White to move</span></div>
            <button type="button" className="cx-discovery-action" onClick={() => navigate('/puzzles')}>Solve Puzzle <ChevronRight size={16} /></button>
          </div>
        </div>
      </section>

      <div className="cx-discovery-grid" role="region" aria-label="More chess features. Scroll horizontally to explore." tabIndex={0}>
        <section className="cx-discovery-card cx-tournaments" aria-labelledby="cx-tournaments-title">
          <div className="cx-section-heading">
            <div><span className="cx-overline">PLAN YOUR NEXT EVENT</span><h2 id="cx-tournaments-title">Upcoming Tournaments</h2></div>
            <Trophy size={21} />
          </div>
          <div className="cx-event-list">
            <article><span className="cx-event-date">JAN<br /><strong>08</strong></span><div><strong>Open Championship</strong><span>Classical · International</span></div><em>PREVIEW</em></article>
            <article><span className="cx-event-date">JAN<br /><strong>16</strong></span><div><strong>Rapid Masters</strong><span>Rapid · Open</span></div><em>PREVIEW</em></article>
            <article><span className="cx-event-date">JAN<br /><strong>24</strong></span><div><strong>Weekend Blitz Cup</strong><span>Blitz · Online</span></div><em>PREVIEW</em></article>
          </div>
          <p className="cx-discovery-footnote">Illustrative entries only. Official event data is not connected.</p>
        </section>

        <section className="cx-discovery-card cx-chess-calendar" aria-labelledby="cx-calendar-title">
          <div className="cx-section-heading">
            <div><span className="cx-overline">EVENT SCHEDULE</span><h2 id="cx-calendar-title">Chess Calendar</h2></div>
            <CalendarDays size={21} />
          </div>
          <div className="cx-calendar-month"><strong>December 2026</strong><span>EVENT OVERVIEW</span></div>
          <div className="cx-calendar-weekdays">{['S','M','T','W','T','F','S'].map((day, i) => <span key={day + i}>{day}</span>)}</div>
          <div className="cx-calendar-days">{Array.from({length: 35}, (_, i) => i < 2 || i > 32 ? null : i - 1).map((day, i) => <span className={day === 13 ? 'is-today' : [15, 19, 26].includes(day || 0) ? 'has-event' : ''} key={i}>{day}</span>)}</div>
          <p className="cx-discovery-footnote">Sample calendar layout · event dates require a verified schedule.</p>
        </section>

        <section className="cx-discovery-card cx-live-rankings" aria-labelledby="cx-rankings-title">
          <div className="cx-section-heading">
            <div><span className="cx-overline">PLAYER STANDINGS</span><h2 id="cx-rankings-title">Live Chess Rankings</h2></div>
            <Crown size={21} />
          </div>
          <div className="cx-ranking-list">
            {['Top-ranked player','Second-ranked player','Third-ranked player'].map((player, i) => <article key={player}><span>{i + 1}</span><div><strong>{player}</strong><small>Global leaderboard preview</small></div><b>—</b></article>)}
          </div>
          <p className="cx-discovery-footnote">No live ratings are displayed until a trusted ranking source is connected.</p>
        </section>

        <section className="cx-discovery-card cx-highlights" aria-labelledby="cx-highlights-title">
          <div className="cx-section-heading">
            <div><span className="cx-overline">GAME ANALYSIS & MOMENTS</span><h2 id="cx-highlights-title">Recent Chess Highlights</h2></div>
            <Sparkles size={21} />
          </div>
          <div className="cx-highlight-list">
            <article><span className="cx-highlight-number">01</span><div><strong>Decisive tactical combinations</strong><p>Key moments that changed the course of a game.</p></div></article>
            <article><span className="cx-highlight-number">02</span><div><strong>Endgame technique</strong><p>Precision and planning in critical positions.</p></div></article>
            <article><span className="cx-highlight-number">03</span><div><strong>Opening ideas in practice</strong><p>Practical ideas from high-level chess.</p></div></article>
          </div>
          <p className="cx-discovery-footnote">Editorial preview cards · no video or external highlight feed.</p>
        </section>
      </div>
    </section>

    <MaitronXAssistant homepageMode />

<div
  className="cx-feature-track glass-edge-fade-x"
  ref={featureTrackRef}
  onScroll={updateFeatureIndex}
  role="region"
  aria-label="Home training and play shortcuts"
  tabIndex={0}
>
{features.map((feature) => {
  const Icon = feature.icon

  return (
    <Link
      to={featureDestinations[feature.title]}
      className={`cx-feature-card cx-${feature.color}`}
      key={feature.title}
    >
      <div className="cx-feature-top">
        <span>{feature.label}</span>
        <Icon size={23} />
      </div>

      <div className="cx-feature-bottom">
        <h2>{feature.title}</h2>
        <p>{feature.description}</p>
        <span className="cx-feature-arrow">
          Explore <ChevronRight size={15} />
        </span>
      </div>
    </Link>
  )
})}
</div>

<div className="cx-carousel-indicators" aria-label="Feature slides">
            {features.map((feature, index) => (
              <button
                key={feature.title}
                className={`cx-carousel-dot ${featureIndex === index ? 'active' : ''}`}
                type="button"
                aria-label={`Go to ${feature.title}`}
                aria-current={featureIndex === index ? 'true' : undefined}
                onClick={() => goToFeature(index)}
              />
            ))}
          </div>
        </section>


        <section className="cx-section">
                    <div className="cx-section-heading">
            <div>
              <span className="cx-overline">YOUR CHESS PERFORMANCE</span>
              <h2>Ratings</h2>
            </div>
<button
  className="cx-text-link"
  type="button"
  onClick={() => navigate('/profile/ratings')}
>
  View all <ChevronRight size={15} />
</button>
</div>

<div className="cx-rating-track" role="region" aria-label="Chess ratings" tabIndex={0}>
            {ratings.map((rating) => (
              <article className="cx-rating-card" key={rating.name}>
                <div className="cx-rating-icon">
                  <RatingIcon name={rating.name} />
                </div>

                <span className="cx-rating-name">{rating.name}</span>
                <strong>{rating.rating}</strong>
                <span className="cx-rating-label">Rating</span>
              </article>
            ))}
          </div>
        </section>

        <section className="cx-section">
          <div className="cx-section-heading">
            <div>
              <span className="cx-overline">YOUR NETWORK</span>
              <h2>Friends</h2>
            </div>
<button
  className="cx-text-link"
  type="button"
  onClick={() => navigate('/profile/friends')}
>
  View all <ChevronRight size={15} />
</button>
</div>

<div className="cx-friends-track" role="region" aria-label="Friends list" tabIndex={0}>
            {visibleFriends.map((friend) => (
              <article className="cx-friend-card" key={friend.username}>
                <div className="cx-friend-avatar">
                  <CircleUserRound size={31} />
                  <span
                    className={`cx-online-indicator ${
                      friend.status === 'online' ? 'is-online' : ''
                    }`}
                  />
                </div>

                <strong>{friend.name}</strong>
                <span className="cx-friend-username">{friend.username}</span>
                <span className="cx-friend-rating">
                  {friend.rating} <span>Rating</span>
                </span>
                <span
                  className={`cx-friend-status ${
                    friend.status === 'online' ? 'online' : ''
                  }`}
                >
                  {friend.status}
                </span>
              </article>
            ))}
          </div>
        </section>

        <section className="cx-section cx-history-section">
          <div className="cx-section-heading">
            <div>
              <span className="cx-overline">YOUR RECENT ACTIVITY</span>
              <h2>Game History</h2>
            </div>
<button
  className="cx-text-link"
  type="button"
  onClick={() => navigate('/profile/games')}
>
  View All Games <ChevronRight size={15} />
</button>
</div>

<div className="cx-history-list">
            {games.map((game, index) => (
              <article className="cx-game-row" key={`${game.opponent}-${index}`}>
                <div className={`cx-game-result ${game.color}`}>
                  {game.result === 'Victory' ? (
                    <Trophy size={18} />
                  ) : (
                    <Swords size={18} />
                  )}
                </div>

                <div className="cx-game-opponent">
                  <strong>{game.opponent}</strong>
                  <span>{game.mode} · {game.time}</span>
                </div>

                <div className="cx-game-date">
                  <Clock3 size={13} />
                  {game.date}
                </div>

                <div className={`cx-game-rating ${game.color}`}>
                  {game.rating}
                </div>

                <ChevronRight className="cx-game-arrow" size={17} />
              </article>
            ))}
          </div>
        </section>

        <section className="cx-section cx-live-showcase-section" aria-labelledby="cx-live-showcase-title">
          <div className="cx-section-heading cx-live-showcase-heading">
            <div>
              <span className="cx-overline">45 CHESS VARIANTS</span>
              <h2 id="cx-live-showcase-title">Featured Live Games</h2>
              <p className="cx-live-showcase-subtitle">Currently Playing Across All Variants</p>
            </div>
            <span className="cx-live-showcase-hint">Swipe to Explore</span>
          </div>

          <div
            className="cx-live-showcase-track"
            role="region"
            aria-label="All 45 chess variant board previews"
            aria-roledescription="carousel"
            tabIndex={0}
          >
            {homeVariantGroups.map((variant) => (
              <article className={`cx-live-board-card ${variant.selectable ? 'is-selectable' : 'is-planned'}`} key={variant.name}>
                <div className="cx-live-board-preview" aria-hidden="true">
                  <div className="cx-live-board-pattern">
                    {Array.from({ length: 64 }, (_, index) => (
                      <span
                        className={(Math.floor(index / 8) + index % 8) % 2 === 0 ? 'light' : 'dark'}
                        key={index}
                      />
                    ))}
                  </div>
                  <span className="cx-live-board-knight">♞</span>
                </div>
                <div className="cx-live-board-meta">
                  <span className="cx-live-board-kicker">{variant.selectable ? 'AVAILABLE IN MENU' : 'PLANNED'} · {variant.group}</span>
                  <h3>{variant.name}</h3>
                </div>
              </article>
            ))}
          </div>
          <p className="cx-live-showcase-note">45 visual previews · 9 currently selectable · 36 planned. Concept boards only; no live games or external feeds.</p>
        </section>

        <section className="cx-section cx-chess-corner-section" aria-label="The Chess Corner">
          <div className="cx-section-heading cx-chess-corner-heading">
            <div>
              <span className="cx-overline">DAILY CHESS DISCOVERY</span>
              <h2>The Chess Corner</h2>
            </div>
            <span className="cx-chess-corner-hint">Auto-scroll · Swipe to explore</span>
          </div>

          <div
            className="cx-chess-corner-track"
            ref={chessCornerTrackRef}
            role="region"
            aria-label="The Chess Corner cards"
            aria-roledescription="carousel"
            tabIndex={0}
            onPointerEnter={() => { autoScrollPauseUntilRef.current = Number.POSITIVE_INFINITY }}
            onPointerLeave={() => { autoScrollPauseUntilRef.current = Date.now() + 2500 }}
            onFocus={() => { autoScrollPauseUntilRef.current = Number.POSITIVE_INFINITY }}
            onBlur={() => { autoScrollPauseUntilRef.current = Date.now() + 2500 }}
            onTouchStart={() => { autoScrollPauseUntilRef.current = Number.POSITIVE_INFINITY }}
            onTouchEnd={() => { autoScrollPauseUntilRef.current = Date.now() + 2500 }}
            onTouchCancel={() => { autoScrollPauseUntilRef.current = Date.now() + 2500 }}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
              event.preventDefault()
              const track = chessCornerTrackRef.current
              if (!track) return
              const cards = Array.from(track.children) as HTMLElement[]
              if (!cards.length) return
              const direction = event.key === 'ArrowRight' ? 1 : -1
              const nextIndex = (chessCornerIndex + direction + cards.length) % cards.length
              autoScrollPauseUntilRef.current = Date.now() + 10000
              track.scrollTo({ left: cards[nextIndex].offsetLeft - track.offsetLeft, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
              setChessCornerIndex(nextIndex)
            }}
            onScroll={() => {
              const track = chessCornerTrackRef.current
              if (!track) return
              const cards = Array.from(track.children) as HTMLElement[]
              let closest = 0
              let distance = Number.POSITIVE_INFINITY
              cards.forEach((card, index) => {
                const current = Math.abs(card.offsetLeft - track.offsetLeft - track.scrollLeft)
                if (current < distance) { distance = current; closest = index }
              })
              setChessCornerIndex(closest)
            }}
          >
            <DailyQuote />

            <article className="cx-corner-card cx-corner-challenge" aria-label="Slide 2 of 5: Daily Chess Challenge">
              <div className="cx-corner-card-top">
                <span>PLAY & THINK</span>
                <Target size={22} aria-hidden="true" />
              </div>
              <div className="cx-corner-card-copy">
                <h3>Daily Chess Challenge</h3>
                <p>Give your tactical vision a workout. Find a strong move and calculate the response before you play.</p>
              </div>
              <button type="button" className="cx-corner-card-action" onClick={() => navigate('/puzzles')}>
                Explore puzzles <ChevronRight size={15} />
              </button>
            </article>

            <article className="cx-corner-card cx-corner-fact" aria-label="Slide 3 of 5: Chess Fact">
              <div className="cx-corner-card-top">
                <span>KNOW YOUR GAME</span>
                <Sparkles size={22} aria-hidden="true" />
              </div>
              <div className="cx-corner-card-copy">
                <h3>Chess Fact</h3>
                <p>{chessCornerContent?.fact.text ?? 'Loading today’s chess fact…'}</p>
              </div>
              {chessCornerContent && <a className="cx-corner-card-footnote" href={chessCornerContent.fact.sourceUrl} target="_blank" rel="noopener noreferrer">Source: {chessCornerContent.fact.sourceTitle}</a>}
            </article>

            <article className="cx-corner-card cx-corner-history" aria-label="Slide 4 of 5: Today in Chess">
              <div className="cx-corner-card-top">
                <span>FROM THE CHESS ARCHIVE</span>
                <CalendarDays size={22} aria-hidden="true" />
              </div>
              <div className="cx-corner-card-copy">
                <span className="cx-corner-year">{chessCornerContent?.history.year ?? "—"}</span>
                <h3>Today in Chess</h3>
                <strong>{chessCornerContent?.history.title ?? "Loading chess history…"}</strong>
                <p>{chessCornerContent?.history.detail ?? "Today’s chess archive is loading."}</p>
              </div>
              {chessCornerContent && <a className="cx-corner-card-footnote" href={chessCornerContent.history.sourceUrl} target="_blank" rel="noopener noreferrer">{chessCornerContent.historyIsExactDate ? "On this date" : "Chess history spotlight"} · {chessCornerContent.history.sourceTitle}</a>}
            </article>

            <article className="cx-corner-card cx-corner-tip" aria-label="Slide 5 of 5: Chess Tip of the Day">
              <div className="cx-corner-card-top">
                <span>LEVEL UP YOUR PLAY</span>
                <Lightbulb size={22} aria-hidden="true" />
              </div>
              <div className="cx-corner-card-copy">
                <h3>Chess Tip of the Day</h3>
                <p>{chessCornerContent?.tip.text ?? 'Loading today’s chess tip…'}</p>
              </div>
              <span className="cx-corner-card-footnote">Small habits. Stronger decisions.</span>
            </article>
          </div>

          <div className="cx-chess-corner-indicators" aria-label="Chess Corner card navigation">
            {[0, 1, 2, 3, 4].map((index) => (
              <button
                key={index}
                type="button"
                className={chessCornerIndex === index ? 'active' : ''}
                aria-label={`Go to card ${index + 1} of 5`}
                aria-current={chessCornerIndex === index ? 'true' : undefined}
                onClick={() => {
                  const track = chessCornerTrackRef.current
                  const card = track?.children[index] as HTMLElement | undefined
                  if (!track || !card) return
                  autoScrollPauseUntilRef.current = Date.now() + 10000
                  track.scrollTo({ left: card.offsetLeft - track.offsetLeft, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
                  setChessCornerIndex(index)
                }}
              />
            ))}
          </div>
        </section>

        <footer className="cx-home-footer">
          © {new Date().getFullYear()} CheckmaîtréX • All rights reserved.
          <span>Calculate. Conquer. Checkmate.</span>
        </footer>
      </main>
    </div>
  )
}

export default HomePage
