
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Menu,
  X,
  Puzzle,
  CalendarDays,
  Layers,
  Flame,
  Zap,
  Swords,
  Gauge,
  LayoutDashboard,
  History,
  Lock,
  Check,
  ChevronRight,
  Play,
  Crown,
  Target,
  Map,
  BarChart3,
} from 'lucide-react'
import { puzzleAreas, puzzleRegions, type PuzzleArea } from '../data'
import FirstLandsMap from '../components/FirstLandsMap'
import '../styles/PuzzlesPage.css'
import '../styles/PuzzleWorldThemes.css'

const puzzleMenu = [
  { label: 'Play Puzzles', path: 'play', icon: Puzzle },
  { label: 'Daily Puzzle', path: 'daily', icon: CalendarDays },
  { label: 'Puzzle Themes', path: 'themes', icon: Layers },
  { label: 'Puzzle XStreak', path: 'streak', icon: Flame },
  { label: 'Puzzle Storm', path: 'storm', icon: Zap },
  { label: 'Puzzle Rush', path: 'rush', icon: Gauge },
  { label: 'Puzzle Battle', path: 'battle', icon: Swords },
  { label: 'Puzzle Turbo', path: 'turbo', icon: Target },
  { label: 'Puzzle Dashboard', path: 'dashboard', icon: LayoutDashboard },
  { label: 'Puzzle History', path: 'history', icon: History },
]

function PuzzlesPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const initialArea = puzzleAreas.find(
    (area) => area.id === searchParams.get('area')
  )

  const [menuOpen, setMenuOpen] = useState(false)
  const [activeArea, setActiveArea] = useState<PuzzleArea | null>(initialArea ?? null)
  const [selectedRegionId, setSelectedRegionId] = useState(
    initialArea?.regionId ?? puzzleRegions[0].id
  )

  const selectedRegion = puzzleRegions.find(
    (region) => region.id === selectedRegionId
  ) ?? puzzleRegions[0]

  const visibleAreas = puzzleAreas.filter(
    (area) => area.regionId === selectedRegion.id
  )

  const goBack = () => navigate('/play')

  const openArea = (area: PuzzleArea) => {
    setSelectedRegionId(area.regionId)
    setActiveArea(area)
  }

  const openLevel = (level: number) => {
    if (!activeArea) return
    navigate(`/puzzles/area/${activeArea.id}/level/${level}`)
  }

  return (
    <main className="cx-puzzles-page">
      <header className="cx-puzzles-header">
        <button type="button" className="cx-puzzles-back" onClick={goBack} aria-label="Back to Play">
          <ArrowLeft size={21} />
        </button>
        <h1>Puzzles</h1>
        <div />
      </header>

      <div className="cx-puzzles-content">
        {!activeArea ? (
          <>
            <section className="cx-puzzles-intro">
              <div>
                <span className="cx-puzzles-eyebrow">CHECKMAÎTRÉX TRAINING</span>
                <h2>Your Puzzle Journey</h2>
                <p>Explore different chess worlds, solve challenges, and progress through every stage.</p>
              </div>
              <div className="cx-puzzles-intro-icon"><Puzzle size={29} /></div>
            </section>

            <section className="cx-overall-section">
              <div className="cx-puzzles-section-heading">
                <div>
                  <span>YOUR PROGRESSION</span>
                  <h2>Overall Journey</h2>
                </div>
                <span className="cx-puzzles-area-count">SWIPE TO EXPLORE</span>
              </div>

              <div className="cx-overall-slider" tabIndex={0} aria-label="Overall progress cards">
                <article className="cx-overall-card main">
                  <div className="cx-overall-card-top">
                    <span className="cx-overall-icon"><Crown size={19} /></span>
                    <span className="cx-overall-tag">YOUR RANK</span>
                  </div>

                  <h3>Explorer</h3>
                  <p>Complete puzzle levels to make progress on your chess journey.</p>

                  <div className="cx-overall-stats">
                    <div>
                      <strong>0/500</strong>
                      <span>Areas completed</span>
                    </div>
                    <div>
                      <strong>0/5,000</strong>
                      <span>Levels completed</span>
                    </div>
                  </div>

                  <div className="cx-overall-track">
                    <span style={{ width: '0%' }} />
                  </div>
                  <small>Overall completion · 0%</small>
                </article>

                <article className="cx-overall-card">
                  <div className="cx-overall-card-top">
                    <span className="cx-overall-icon"><Map size={19} /></span>
                    <span className="cx-overall-tag">YOUR WORLDS</span>
                  </div>

                  <h3>500 Puzzle Areas</h3>
                  <p>Explore 25 regions with 20 locations in each region.</p>

                  <div className="cx-overall-highlight">
                    5,000 <span>total levels</span>
                  </div>

                  <div className="cx-overall-mini-list">
                    <span>25 regions</span>
                    <span>20 areas per region</span>
                    <span>10 levels per area</span>
                    <span>+1 Puzzlee per level</span>
                  </div>
                </article>

                <article className="cx-overall-card record">
                  <div className="cx-overall-card-top">
                    <span className="cx-overall-icon"><BarChart3 size={19} /></span>
                    <span className="cx-overall-tag">YOUR RECORD</span>
                  </div>

                  <h3>Training Stats</h3>
                  <p>Your puzzle performance at a glance.</p>

                  <div className="cx-overall-record-stats">
                    <div>
                      <strong>—</strong>
                      <span>Puzzles attempted</span>
                    </div>
                    <div>
                      <strong>—</strong>
                      <span>Puzzles solved</span>
                    </div>
                    <div>
                      <strong>—</strong>
                      <span>Accuracy</span>
                    </div>
                    <div>
                      <strong>—</strong>
                      <span>Perfect levels</span>
                    </div>
                  </div>

                  <small>Statistics will appear when puzzle results are saved.</small>
                </article>
              </div>
            </section>

            <section className="cx-puzzles-areas">
              <div className="cx-puzzles-section-heading">
                <div>
                  <span>CHOOSE YOUR WORLD</span>
                  <h2>Puzzle Areas</h2>
                </div>
                <span className="cx-puzzles-area-count">
                  {String(visibleAreas.length).padStart(2, '0')} AREAS
                </span>
              </div>

              <div className="cx-puzzles-region-row" role="tablist" aria-label="Puzzle regions">
                {puzzleRegions.map((region, index) => (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={selectedRegionId === region.id}
                    key={region.id}
                    className={`cx-puzzles-region-tab region-theme-${String(index + 1).padStart(2, '0')} ${selectedRegionId === region.id ? 'active' : ''}`}
                    onClick={() => setSelectedRegionId(region.id)}
                  >
                    <span>REGION {String(index + 1).padStart(2, '0')}</span>
                    {region.name}
                  </button>
                ))}
              </div>

              <div className="cx-puzzles-selected-region">
                <span>{selectedRegion.name}</span>
                <small>AREAS {String((puzzleRegions.indexOf(selectedRegion) * 20) + 1).padStart(3, '0')}–{String((puzzleRegions.indexOf(selectedRegion) + 1) * 20).padStart(3, '0')}</small>
              </div>

{selectedRegion.id === 'region-01' ? (
  <FirstLandsMap
    areas={visibleAreas}
    onSelectArea={openArea}
  />
) : (
  <div className="cx-puzzles-area-row">
    {visibleAreas.map((area) => (
      <button
        type="button"
        key={area.id}
        className={`cx-puzzles-area-card ${area.theme} region-theme-${String(puzzleRegions.findIndex((region) => region.id === area.regionId) + 1).padStart(2, '0')} area-stage-${String(((area.number - 1) % 20) + 1).padStart(2, '0')}`}
        onClick={() => openArea(area)}
      >
        <div className="cx-puzzles-area-card-top">
          <span className="cx-puzzles-area-symbol">{area.icon}</span>
          <span className="cx-puzzles-area-number">
            AREA {String(area.number).padStart(3, '0')}
          </span>
        </div>
        <h3>{area.name}</h3>
        <p>{area.regionName.toUpperCase()}</p>
        <div className="cx-puzzles-area-progress">
          <span>0/10 Levels</span><span>0%</span>
        </div>
        <div className="cx-puzzles-area-track">
          <span style={{ width: '0%' }} />
        </div>
        <div className="cx-puzzles-area-bottom">
          <span>Explore Area</span><ChevronRight size={16} />
        </div>
      </button>
    ))}
  </div>
)}
            </section>
          </>
        ) : (
          <section className={`cx-area-journey ${activeArea.theme} region-theme-${String(puzzleRegions.findIndex((region) => region.id === activeArea.regionId) + 1).padStart(2, '0')}`}>
            <div className="cx-area-topline">
              <button type="button" onClick={() => setActiveArea(null)} className="cx-area-back">
                <ArrowLeft size={18} /> All Areas
              </button>
              <span>{activeArea.regionName.toUpperCase()}</span>
            </div>

            <div className="cx-area-title">
              <div>
                <span>AREA {String(activeArea.number).padStart(3, '0')}</span>
                <h2>{activeArea.name}</h2>
                <p>Explore this location and complete all 10 levels to continue your journey.</p>
              </div>
              <div className="cx-area-emblem">{activeArea.icon}</div>
            </div>

            <div className="cx-area-progress-summary">
              <div><span>AREA PROGRESS</span><strong>0 / 10 Levels</strong></div>
              <div><span>PUZZLEE EARNED</span><strong>0 / 10</strong></div>
            </div>
            <div className="cx-puzzles-area-track large"><span style={{ width: '0%' }} /></div>

            <div className="cx-level-map-heading">
              <div><span>YOUR PATH</span><h3>Level Journey</h3></div>
              <span>10 LEVELS</span>
            </div>

            <div className="cx-level-path">
              <div className="cx-level-path-line" />
              {activeArea.levels.map((name, index) => {
                const level = index + 1
                const locked = level > 1
                return (
                  <button
                    type="button"
                    key={name}
                    className={`cx-level-node node-${level} level-stage-${String(level).padStart(2, '0')} ${locked ? 'locked' : 'available'}`}
                    onClick={() => openLevel(level)}
                    disabled={locked}
                  >
                    <span className="cx-level-node-circle">
                      {locked ? <Lock size={16} /> : <span>{level}</span>}
                    </span>
                    <span className="cx-level-node-name">{name}</span>
                    <small>LEVEL {level}</small>
                  </button>
                )
              })}
            </div>

            <div className="cx-area-rule">
              <Check size={17} />
              <div>
                <strong>8 out of 10 to advance</strong>
                <p>Answer at least 8 puzzles correctly. If you do not pass, only missed puzzles are repeated.</p>
              </div>
            </div>
          </section>
        )}
      </div>

      <div className="cx-puzzles-bottom-bar">
        <button
          type="button"
          className={`cx-puzzles-menu-button ${menuOpen ? 'active' : ''}`}
          onClick={() => setMenuOpen((value) => !value)}
          aria-label="Open puzzle menu"
        >
          {menuOpen ? <X size={21} /> : <Menu size={22} />}
        </button>
        <button
          type="button"
          className="cx-puzzles-solve-button"
          onClick={() => navigate('/puzzles/area/opening/level/1')}
        >
          <Play size={17} fill="currentColor" />
          <span>Solve Puzzles</span>
        </button>
      </div>

      {menuOpen && (
        <>
          <button className="cx-puzzles-menu-backdrop" onClick={() => setMenuOpen(false)} aria-label="Close menu" />
          <nav className="cx-puzzles-menu-panel">
            <div className="cx-puzzles-menu-heading">
              <div><span>CHECKMAÎTRÉX</span><h2>Puzzle Menu</h2></div>
              <button type="button" onClick={() => setMenuOpen(false)}><X size={19} /></button>
            </div>
            <div className="cx-puzzles-menu-items">
              {puzzleMenu.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    type="button"
                    key={item.path}
                    onClick={() => {
                      setMenuOpen(false)
                      navigate(item.path === 'play' ? '/puzzles/play' : `/puzzles/${item.path}`)
                    }}
                  >
                    <span className="cx-puzzles-menu-item-icon"><Icon size={18} /></span>
                    <span>{item.label}</span><ChevronRight size={16} />
                  </button>
                )
              })}
            </div>
          </nav>
        </>
      )}
    </main>
  )
}

export default PuzzlesPage
