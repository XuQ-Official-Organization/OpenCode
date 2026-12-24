
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  SlidersHorizontal,
  X,
  Search,
  ChevronRight,
  Trophy,
  Clock3,
  Users,
  CalendarDays,
  Crown,
  Check,
  Medal,
  Radio,
  Bookmark,
} from 'lucide-react'

import {
  tournaments,
  getSavedTournamentIds,
  getRegisteredTournamentIds,
  toggleSavedTournament,
} from '../data/tournaments'

import type {
  Tournament,
  TournamentStatus,
} from '../data/tournaments'

import '../styles/PlayTournamentsPage.css'

type ViewMode = 'All' | 'My Tournaments' | 'Saved Tournaments'

const statusTabs: TournamentStatus[] = [
  'Ended',
  'Live',
  'Upcoming',
]

const formats = [
  'Arena',
  'Swiss System',
  'Knockout',
  'Round Robin',
]

const timeControls = [
  'Bullet',
  'Blitz',
  'Rapid',
  'Classical',
  'Daily',
]

const variants = [
  'Standard',
  'Chess960',
  'King of the Hill',
  'Three-Check',
  'Crazyhouse',
  'Anti-Chess',
  'Atomic',
  'Horde',
  'Racing Kings',
]

const gameModes = [
  'Casual',
  'Unrated',
  'Rated',
  'CCC-Rated',
]

function PlayTournamentsPage() {
  const navigate = useNavigate()

  const [activeTab, setActiveTab] = useState<TournamentStatus>('Live')
  const [viewMode, setViewMode] = useState<ViewMode>('All')
  const [filterOpen, setFilterOpen] = useState(false)
  const [search, setSearch] = useState('')

  const [formatFilter, setFormatFilter] = useState<string[]>([])
  const [timeFilter, setTimeFilter] = useState<string[]>([])
  const [variantFilter, setVariantFilter] = useState<string[]>([])
  const [modeFilter, setModeFilter] = useState<string[]>([])
  const [minRating, setMinRating] = useState(0)
  const [maxRating, setMaxRating] = useState(3000)

  const [savedIds, setSavedIds] = useState<number[]>(
    getSavedTournamentIds,
  )

  const [registeredIds] = useState<number[]>(
    getRegisteredTournamentIds,
  )

  function toggleArrayValue(
    value: string,
    current: string[],
    setter: (next: string[]) => void,
  ) {
    setter(
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    )
  }

  const filteredTournaments = useMemo(() => {
    let result = tournaments.filter(
      (item) => item.status === activeTab,
    )

    if (viewMode === 'My Tournaments') {
      result = result.filter((item) =>
        registeredIds.includes(item.id),
      )
    }

    if (viewMode === 'Saved Tournaments') {
      result = result.filter((item) =>
        savedIds.includes(item.id),
      )
    }

    if (search.trim()) {
      const query = search.toLowerCase()

      result = result.filter((item) =>
        [
          item.name,
          item.organizer,
          item.format,
          item.category,
          item.timeControl,
          item.variant,
          item.mode,
        ]
          .join(' ')
          .toLowerCase()
          .includes(query),
      )
    }

    if (formatFilter.length) {
      result = result.filter((item) =>
        formatFilter.includes(item.format),
      )
    }

    if (timeFilter.length) {
      result = result.filter((item) =>
        timeFilter.includes(item.category),
      )
    }

    if (variantFilter.length) {
      result = result.filter((item) =>
        variantFilter.includes(item.variant),
      )
    }

    if (modeFilter.length) {
      result = result.filter((item) =>
        modeFilter.includes(item.mode),
      )
    }

    result = result.filter(
      (item) =>
        item.maxRating >= minRating &&
        item.minRating <= maxRating,
    )

    return result
  }, [
    activeTab,
    viewMode,
    search,
    formatFilter,
    timeFilter,
    variantFilter,
    modeFilter,
    minRating,
    maxRating,
    savedIds,
    registeredIds,
  ])

  const activeFilterCount =
    formatFilter.length +
    timeFilter.length +
    variantFilter.length +
    modeFilter.length +
    (minRating > 0 || maxRating < 3000 ? 1 : 0)

  const resetFilters = () => {
    setFormatFilter([])
    setTimeFilter([])
    setVariantFilter([])
    setModeFilter([])
    setMinRating(0)
    setMaxRating(3000)
  }

  const handleSave = (id: number) => {
    setSavedIds(toggleSavedTournament(id))
  }

  const featuredTournament = filteredTournaments.find(
    (item) => item.status === 'Live',
  )

  const visibleTournaments = filteredTournaments.filter(
    (item) =>
      !(
        activeTab === 'Live' &&
        viewMode === 'All' &&
        item.id === featuredTournament?.id
      ),
  )

  const renderTournamentCard = (
    item: Tournament,
    featured = false,
  ) => {
    const isSaved = savedIds.includes(item.id)
    const isRegistered = registeredIds.includes(item.id)

    return (
      <article
        className={`cx-tournament-card ${featured ? 'featured' : ''}`}
        key={item.id}
      >
        <div className="cx-tournament-card-top">
          <div className="cx-tournament-card-heading">
            <div className="cx-tournament-icon">
              <Trophy size={22} />
            </div>

            <div className="cx-tournament-card-name">
              <h3>{item.name}</h3>
              <span>{item.organizer}</span>
            </div>
          </div>

          <span
            className={`cx-tournament-status ${item.status.toLowerCase()}`}
          >
            {item.status === 'Live' && <Radio size={12} />}
            {item.status}
          </span>
        </div>

        <div className="cx-tournament-tags">
          <span>{item.format}</span>
          <span>{item.category}</span>
          <span>{item.mode}</span>
          <span>{item.variant}</span>
        </div>

        <div className="cx-tournament-info-grid">
          <div>
            <Clock3 size={15} />
            <span>
              <small>TIME CONTROL</small>
              <strong>{item.timeControl}</strong>
            </span>
          </div>

          <div>
            <Crown size={15} />
            <span>
              <small>RATING REQUIREMENT</small>
              <strong>
                {item.minRating}–{item.maxRating}
              </strong>
            </span>
          </div>

          <div>
            <Users size={15} />
            <span>
              <small>PARTICIPANTS</small>
              <strong>
                {item.players} / {item.capacity}
              </strong>
            </span>
          </div>

          <div>
            <Medal size={15} />
            <span>
              <small>ROUNDS</small>
              <strong>{item.rounds} Rounds</strong>
            </span>
          </div>
        </div>

        <div className="cx-tournament-card-bottom">
          <div className="cx-tournament-date">
            <CalendarDays size={14} />
            <span>
              {new Date(item.startAt).toLocaleString([], {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </span>
          </div>

          <div className="cx-tournament-card-actions">
            {isRegistered && (
              <span className="cx-tournament-joined-label">
                Joined
              </span>
            )}

            <button
              type="button"
              className={`cx-tournament-save ${isSaved ? 'saved' : ''}`}
              onClick={() => handleSave(item.id)}
              aria-label={
                isSaved
                  ? 'Remove saved tournament'
                  : 'Save tournament'
              }
              aria-pressed={isSaved}
            >
              <Bookmark size={17} />
            </button>

            <button
              type="button"
              className="cx-tournament-details-button"
              onClick={() =>
                navigate(`/play/tournaments/${item.id}`)
              }
            >
              Details
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </article>
    )
  }

  return (
    <main className="cx-tournaments-page">
      <header className="cx-tournaments-header">
        <button
          type="button"
          className="cx-tournaments-back"
          onClick={() => navigate('/play')}
          aria-label="Back to Play"
        >
          <ArrowLeft size={21} />
        </button>

        <h1>Tournaments</h1>

        <button
          type="button"
          className={`cx-tournaments-filter-button ${
            filterOpen ? 'active' : ''
          }`}
          onClick={() => setFilterOpen(true)}
          aria-label="Open tournament filters"
        >
          <SlidersHorizontal size={20} />

          {activeFilterCount > 0 && (
            <span className="cx-tournament-filter-count">
              {activeFilterCount}
            </span>
          )}
        </button>
      </header>

      {/* MAIN STATUS TABS: ONLY THREE */}
      <nav
        className="cx-tournaments-tabs"
        aria-label="Tournament status"
      >
        {statusTabs.map((tab) => (
          <button
            type="button"
            key={tab}
            className={activeTab === tab ? 'active' : ''}
            onClick={() => setActiveTab(tab)}
          >
            {tab}
            {tab === 'Live' && (
              <span className="cx-tournaments-live-dot" />
            )}
          </button>
        ))}
      </nav>

      <div className="cx-tournaments-content">
        {/* SECONDARY VIEWS */}
        <nav
          className="cx-tournament-view-tabs"
          aria-label="Tournament views"
        >
          {(
            [
              'All',
              'My Tournaments',
              'Saved Tournaments',
            ] as ViewMode[]
          ).map((view) => (
            <button
              type="button"
              key={view}
              className={viewMode === view ? 'active' : ''}
              onClick={() => setViewMode(view)}
            >
              {view}

              {view === 'My Tournaments' && (
                <span>{registeredIds.length}</span>
              )}

              {view === 'Saved Tournaments' && (
                <span>{savedIds.length}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="cx-tournaments-search-row">
          <label className="cx-tournaments-search">
            <Search size={18} />

            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search tournaments..."
            />

            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
              >
                <X size={16} />
              </button>
            )}
          </label>
        </div>

        {activeTab === 'Live' &&
          viewMode === 'All' &&
          featuredTournament && (
            <section className="cx-tournaments-featured">
              <div className="cx-tournaments-section-heading">
                <div>
                  <span className="cx-tournaments-overline">
                    HAPPENING NOW
                  </span>
                  <h2>Featured Tournament</h2>
                </div>

                <span className="cx-tournaments-live-label">
                  <Radio size={13} /> LIVE
                </span>
              </div>

              {renderTournamentCard(featuredTournament, true)}
            </section>
          )}

        <section className="cx-tournaments-list-section">
          <div className="cx-tournaments-section-heading">
            <div>
              <span className="cx-tournaments-overline">
                {viewMode === 'All'
                  ? `${activeTab.toUpperCase()} TOURNAMENTS`
                  : viewMode.toUpperCase()}
              </span>

              <h2>
                {viewMode === 'All'
                  ? `${activeTab} Tournaments`
                  : viewMode}

                <span className="cx-tournaments-result-count">
                  {visibleTournaments.length}
                </span>
              </h2>
            </div>
          </div>

          {visibleTournaments.length > 0 ? (
            <div className="cx-tournaments-list">
              {visibleTournaments.map((item) =>
                renderTournamentCard(item),
              )}
            </div>
          ) : (
            <div className="cx-tournaments-empty">
              <Trophy size={34} />

              <h3>
                {viewMode === 'My Tournaments'
                  ? 'No Joined Tournaments'
                  : viewMode === 'Saved Tournaments'
                    ? 'No Saved Tournaments'
                    : 'No Tournaments Found'}
              </h3>

              <p>
                {viewMode === 'My Tournaments'
                  ? `You have no joined tournaments under ${activeTab}.`
                  : viewMode === 'Saved Tournaments'
                    ? `You have no saved tournaments under ${activeTab}.`
                    : 'No tournaments match your search or selected filters.'}
              </p>

              <button
                type="button"
                onClick={() => {
                  resetFilters()
                  setSearch('')
                  setViewMode('All')
                }}
              >
                {viewMode === 'All'
                  ? 'Clear Filters'
                  : 'Browse All Tournaments'}
              </button>
            </div>
          )}
        </section>
      </div>

      {filterOpen && (
        <div
          className="cx-tournament-overlay"
          onClick={() => setFilterOpen(false)}
        >
          <section
            className="cx-tournament-filter-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Tournament filters"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="cx-tournament-panel-header">
              <div>
                <span className="cx-tournaments-overline">
                  CUSTOMIZE RESULTS
                </span>
                <h2>Filter Tournaments</h2>
              </div>

              <button
                type="button"
                onClick={() => setFilterOpen(false)}
                aria-label="Close filters"
              >
                <X size={20} />
              </button>
            </div>

            <div className="cx-tournament-filter-body">
              {[
                {
                  title: 'Tournament Format',
                  values: formats,
                  selected: formatFilter,
                  setter: setFormatFilter,
                },
                {
                  title: 'Time Control',
                  values: timeControls,
                  selected: timeFilter,
                  setter: setTimeFilter,
                },
                {
                  title: 'Variant',
                  values: variants,
                  selected: variantFilter,
                  setter: setVariantFilter,
                },
                {
                  title: 'Game Mode',
                  values: gameModes,
                  selected: modeFilter,
                  setter: setModeFilter,
                },
              ].map((group) => (
                <div
                  className="cx-tournament-filter-group"
                  key={group.title}
                >
                  <h3>{group.title}</h3>

                  <div className="cx-tournament-filter-chips">
                    {group.values.map((value) => (
                      <button
                        type="button"
                        key={value}
                        className={
                          group.selected.includes(value)
                            ? 'selected'
                            : ''
                        }
                        onClick={() =>
                          toggleArrayValue(
                            value,
                            group.selected,
                            group.setter,
                          )
                        }
                      >
                        {value}

                        {group.selected.includes(value) && (
                          <Check size={14} />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              <div className="cx-tournament-filter-group">
                <h3>Rating Filter</h3>

                <p className="cx-tournament-rating-help">
                  Show tournaments whose rating requirements overlap your selected range.
                </p>

                <div className="cx-tournament-rating-values">
                  <span>
                    Minimum <strong>{minRating}</strong>
                  </span>

                  <span>
                    Maximum <strong>{maxRating}</strong>
                  </span>
                </div>

                <label className="cx-tournament-range">
                  <span>Minimum rating</span>

                  <input
                    type="range"
                    min="0"
                    max="3000"
                    step="100"
                    value={minRating}
                    onChange={(event) =>
                      setMinRating(
                        Math.min(
                          Number(event.target.value),
                          maxRating,
                        ),
                      )
                    }
                  />
                </label>

                <label className="cx-tournament-range">
                  <span>Maximum rating</span>

                  <input
                    type="range"
                    min="0"
                    max="3000"
                    step="100"
                    value={maxRating}
                    onChange={(event) =>
                      setMaxRating(
                        Math.max(
                          Number(event.target.value),
                          minRating,
                        ),
                      )
                    }
                  />
                </label>
              </div>
            </div>

            <div className="cx-tournament-filter-footer">
              <button
                type="button"
                className="cx-tournament-reset-button"
                onClick={resetFilters}
              >
                Reset
              </button>

              <button
                type="button"
                className="cx-tournament-apply-button"
                onClick={() => setFilterOpen(false)}
              >
                Show Results
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  )
}

export default PlayTournamentsPage
