
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Search,
  History,
  Puzzle,
  CheckCircle2,
  CircleX,
  Clock3,
  CalendarDays,
  ChevronRight,
  RotateCcw,
} from 'lucide-react'
import '../styles/PuzzleHistory.css'

type PuzzleStatus = 'solved' | 'unsolved'

type PuzzleRecord = {
  id: string
  mode: string
  status: PuzzleStatus
  difficulty: string
  theme: string
  date: string
  attempts: number
  timeSpent: string
}

const puzzleRecords: PuzzleRecord[] = []

const modes = [
  'Play Puzzles',
  'Puzzle Rush',
  'Puzzle Storm',
  'Puzzle Turbo',
  'Puzzle Battle',
  'Puzzle Streak',
  'Puzzle XStreak',
  'Puzzle Journey',
  'Puzzle Themes',
]

function PuzzleHistoryPage() {
  const navigate = useNavigate()

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [modeFilter, setModeFilter] = useState('all')
  const [difficultyFilter, setDifficultyFilter] = useState('all')
  const [dateFilter, setDateFilter] = useState('all')
  const [selectedRecord, setSelectedRecord] =
    useState<PuzzleRecord | null>(null)

  const filteredRecords = useMemo(() => {
    return puzzleRecords.filter((record) => {
      const matchesSearch =
        record.id.toLowerCase().includes(search.toLowerCase()) ||
        record.theme.toLowerCase().includes(search.toLowerCase()) ||
        record.mode.toLowerCase().includes(search.toLowerCase())

      const matchesStatus =
        statusFilter === 'all' || record.status === statusFilter

      const matchesMode =
        modeFilter === 'all' || record.mode === modeFilter

      const matchesDifficulty =
        difficultyFilter === 'all' ||
        record.difficulty === difficultyFilter

      const recordDate = new Date(record.date)
      const now = new Date()
      const today = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate()
      )
      const weekAgo = new Date(today)
      weekAgo.setDate(today.getDate() - 6)
      const monthStart = new Date(
        now.getFullYear(),
        now.getMonth(),
        1
      )

      const matchesDate =
        dateFilter === 'all' ||
        (dateFilter === 'today' && recordDate >= today) ||
        (dateFilter === 'week' && recordDate >= weekAgo) ||
        (dateFilter === 'month' && recordDate >= monthStart)

      return (
        matchesSearch &&
        matchesStatus &&
        matchesMode &&
        matchesDifficulty &&
        matchesDate
      )
    })
  }, [
    search,
    statusFilter,
    modeFilter,
    difficultyFilter,
    dateFilter,
  ])

  const solvedCount = puzzleRecords.filter(
    (record) => record.status === 'solved'
  ).length

  const unsolvedCount = puzzleRecords.filter(
    (record) => record.status === 'unsolved'
  ).length

  const formatDate = (date: string) =>
    new Date(date).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })

  const clearFilters = () => {
    setSearch('')
    setStatusFilter('all')
    setModeFilter('all')
    setDifficultyFilter('all')
    setDateFilter('all')
  }

  const goBack = () => {
    if (selectedRecord) {
      setSelectedRecord(null)
      return
    }

    navigate('/puzzles')
  }

  if (selectedRecord) {
    return (
      <main className="cx-history-page">
        <header className="cx-history-header">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back to Puzzle History"
          >
            <ArrowLeft size={20} />
          </button>
          <h1>Puzzle Record</h1>
          <span />
        </header>

        <div className="cx-history-content">
          <section className="cx-history-detail-hero">
            <span>PUZZLE RECORD</span>
            <h2>{selectedRecord.id}</h2>
            <div
              className={`cx-history-status ${selectedRecord.status}`}
            >
              {selectedRecord.status === 'solved'
                ? <CheckCircle2 size={16} />
                : <CircleX size={16} />}
              {selectedRecord.status === 'solved'
                ? 'Solved'
                : 'Unsolved'}
            </div>
          </section>

          <section className="cx-history-section">
            <h2>Attempt Details</h2>
            <div className="cx-history-detail-grid">
              <div>
                <span>Mode</span>
                <strong>{selectedRecord.mode}</strong>
              </div>
              <div>
                <span>Difficulty</span>
                <strong>{selectedRecord.difficulty}</strong>
              </div>
              <div>
                <span>Theme</span>
                <strong>{selectedRecord.theme}</strong>
              </div>
              <div>
                <span>Attempts</span>
                <strong>{selectedRecord.attempts}</strong>
              </div>
              <div>
                <span>Time Spent</span>
                <strong>{selectedRecord.timeSpent}</strong>
              </div>
              <div>
                <span>Date</span>
                <strong>{formatDate(selectedRecord.date)}</strong>
              </div>
            </div>
          </section>

          <section className="cx-history-empty">
            <Puzzle size={28} />
            <strong>Solution Review</strong>
            <p>
              The chessboard and move review will be available
              when puzzle solution data is saved.
            </p>
          </section>
        </div>
      </main>
    )
  }

  return (
    <main className="cx-history-page">
      <header className="cx-history-header">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back to Puzzles"
        >
          <ArrowLeft size={20} />
        </button>
        <h1>Puzzle History</h1>
        <span />
      </header>

      <div className="cx-history-content">
        <section className="cx-history-hero">
          <span>CHECKMAÎTRÉX PUZZLES</span>
          <h2>Your Puzzle History</h2>
          <p>
            Review your solved puzzles, unsuccessful attempts,
            and recent puzzle activity.
          </p>
        </section>

        <section className="cx-history-section">
          <div className="cx-history-section-heading">
            <div>
              <span>YOUR RECORDS</span>
              <h2>History Overview</h2>
            </div>
            <History size={19} />
          </div>

          <div className="cx-history-overview">
            <article>
              <Puzzle size={19} />
              <strong>
                {puzzleRecords.length || '—'}
              </strong>
              <span>Total Attempted</span>
            </article>
            <article>
              <CheckCircle2 size={19} />
              <strong>{solvedCount || '—'}</strong>
              <span>Solved</span>
            </article>
            <article>
              <CircleX size={19} />
              <strong>{unsolvedCount || '—'}</strong>
              <span>Unsolved</span>
            </article>
            <article>
              <Clock3 size={19} />
              <strong>
                {puzzleRecords.length || '—'}
              </strong>
              <span>Recorded Attempts</span>
            </article>
          </div>

          <p className="cx-history-note">
            History statistics will appear when actual puzzle
            attempts are saved.
          </p>
        </section>

        <section className="cx-history-section">
          <div className="cx-history-section-heading">
            <div>
              <span>PUZZLE DATABASE</span>
              <h2>Puzzle Records</h2>
            </div>
            <CalendarDays size={19} />
          </div>

          <label className="cx-history-search">
            <Search size={17} />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search puzzle ID, theme, or mode"
            />
          </label>

          <div className="cx-history-filter-group">
            <label>
              <span>Status</span>
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="all">All Status</option>
                <option value="solved">Solved</option>
                <option value="unsolved">Unsolved</option>
              </select>
            </label>

            <label>
              <span>Mode</span>
              <select
                value={modeFilter}
                onChange={(event) => setModeFilter(event.target.value)}
              >
                <option value="all">All Modes</option>
                {modes.map((mode) => (
                  <option value={mode} key={mode}>
                    {mode}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>Difficulty</span>
              <select
                value={difficultyFilter}
                onChange={(event) =>
                  setDifficultyFilter(event.target.value)
                }
              >
                <option value="all">All Difficulties</option>
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
                <option value="Expert">Expert</option>
              </select>
            </label>

            <label>
              <span>Date</span>
              <select
                value={dateFilter}
                onChange={(event) => setDateFilter(event.target.value)}
              >
                <option value="all">All Time</option>
                <option value="today">Today</option>
                <option value="week">This Week</option>
                <option value="month">This Month</option>
              </select>
            </label>
          </div>

          <button
            type="button"
            className="cx-history-clear"
            onClick={clearFilters}
          >
            <RotateCcw size={14} />
            Clear Filters
          </button>

          <div className="cx-history-results-heading">
            <strong>All Puzzle Attempts</strong>
            <span>{filteredRecords.length} records</span>
          </div>

          {filteredRecords.length > 0 ? (
            <div className="cx-history-record-list">
              {filteredRecords.map((record) => (
                <button
                  type="button"
                  className="cx-history-record"
                  key={record.id}
                  onClick={() => setSelectedRecord(record)}
                >
                  <span className="cx-history-record-icon">
                    {record.status === 'solved'
                      ? <CheckCircle2 size={20} />
                      : <CircleX size={20} />}
                  </span>

                  <span className="cx-history-record-info">
                    <strong>{record.id}</strong>
                    <small>
                      {record.mode} · {record.difficulty}
                    </small>
                    <small>{formatDate(record.date)}</small>
                  </span>

                  <span
                    className={`cx-history-status ${record.status}`}
                  >
                    {record.status === 'solved'
                      ? 'Solved'
                      : 'Unsolved'}
                  </span>

                  <ChevronRight size={17} />
                </button>
              ))}
            </div>
          ) : (
            <div className="cx-history-empty">
              <History size={31} />
              <strong>
                {puzzleRecords.length === 0
                  ? 'No Puzzle History Yet'
                  : 'No Matching Records'}
              </strong>
              <p>
                {puzzleRecords.length === 0
                  ? 'Your solved and unsolved puzzle attempts will appear here once puzzle results are saved.'
                  : 'Try changing your search or filters to find puzzle records.'}
              </p>
              {puzzleRecords.length > 0 && (
                <button type="button" onClick={clearFilters}>
                  Clear Filters
                </button>
              )}
            </div>
          )}
        </section>

        <section className="cx-history-section">
          <div className="cx-history-section-heading">
            <div>
              <span>YOUR LATEST ACTIVITY</span>
              <h2>Recent Activity</h2>
            </div>
            <Clock3 size={19} />
          </div>

          <div className="cx-history-empty compact">
            <p>
              Recent puzzle activity will appear here when
              attempts are recorded.
            </p>
          </div>
        </section>
      </div>
    </main>
  )
}

export default PuzzleHistoryPage
