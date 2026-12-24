import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Flame,
  Gauge,
  Layers,
  Map,
  Swords,
  Target,
  Trophy,
  Zap,
} from 'lucide-react'
import '../styles/PuzzleDashboard.css'

type ModeInfo = {
  title: string
  description: string
  icon: typeof Target
  slug: string
  stats: string[]
}

const puzzleModes: ModeInfo[] = [
  {
    title: 'Play Puzzles',
    description: 'Your performance in random puzzle solving.',
    icon: Target,
    slug: 'play',
    stats: [
      'Puzzles Attempted',
      'Puzzles Solved',
      'Accuracy',
      'Current Streak',
      'Best Streak',
      'Average Solving Time',
    ],
  },
  {
    title: 'Puzzle Rush',
    description: 'Your timed puzzle challenge records.',
    icon: Gauge,
    slug: 'rush',
    stats: [
      'Highest Score',
      'Highest Puzzles Solved',
      'Total Games',
      'Best 3-Minute Score',
      'Best 5-Minute Score',
      'Average Score',
    ],
  },
  {
    title: 'Puzzle Storm',
    description: 'Your continuous puzzle-solving records.',
    icon: Zap,
    slug: 'storm',
    stats: [
      'Best Score',
      'Highest Combo',
      'Total Games',
      'Average Score',
      'Total Puzzles Solved',
      'Best Session',
    ],
  },
  {
    title: 'Puzzle Turbo',
    description: 'Your performance across all Turbo time controls.',
    icon: Target,
    slug: 'turbo',
    stats: [
      'Best 60-Second Score',
      'Best 30-Second Score',
      'Best 10-Second Score',
      'Highest Combo',
      'Total Games',
      'Average Score',
    ],
  },
  {
    title: 'Puzzle Battle',
    description: 'Your competitive puzzle match records.',
    icon: Swords,
    slug: 'battle',
    stats: [
      'Total Matches',
      'Wins',
      'Losses',
      'Draws',
      'Win Rate',
      'Total Puzzles Solved',
    ],
  },
  {
    title: 'Puzzle Streak',
    description: 'Your consecutive correct-answer records.',
    icon: Flame,
    slug: 'streak',
    stats: [
      'Current Streak',
      'Highest Streak',
      'Total Attempts',
      'Total Puzzles Solved',
      'Best Record',
      'Success Rate',
    ],
  },
  {
    title: 'Puzzle XStreak',
    description: 'Your XStreak session performance.',
    icon: Flame,
    slug: 'xstreak',
    stats: [
      'Current Streak',
      'Best Record',
      'Total Sessions',
      'Total Puzzles Solved',
      'Average Streak',
      'Success Rate',
    ],
  },
  {
    title: 'Puzzle Journey',
    description: 'Your progress across all puzzle regions and areas.',
    icon: Map,
    slug: 'journey',
    stats: [
      'Regions Completed',
      'Areas Completed',
      'Levels Completed',
      'Puzzles Solved',
      'Perfect Levels',
      'Overall Progress',
    ],
  },
  {
    title: 'Puzzle Themes',
    description: 'Your performance across tactical and strategic themes.',
    icon: Layers,
    slug: 'themes',
    stats: [
      'Themes Practiced',
      'Puzzles Attempted',
      'Puzzles Solved',
      'Overall Accuracy',
      'Strongest Theme',
      'Needs Improvement',
    ],
  },
]

const overviewStats = [
  { label: 'Puzzles Solved', value: '—', icon: CheckCircle2 },
  { label: 'Overall Accuracy', value: '—', icon: Target },
  { label: 'Current Streak', value: '—', icon: Flame },
  { label: 'Best Streak', value: '—', icon: Trophy },
]

const activityDays = [
  'MON',
  'TUE',
  'WED',
  'THU',
  'FRI',
  'SAT',
  'SUN',
]

function PuzzleDashboardPage() {
  const navigate = useNavigate()
  const { mode } = useParams()

  const selectedMode = puzzleModes.find(
    (item) => item.slug === mode
  )

  const openMode = (slug: string) => {
    navigate(`/puzzles/dashboard/${slug}`)
  }

  const goBack = () => {
    if (mode) {
      navigate('/puzzles/dashboard')
      return
    }

    navigate('/puzzles')
  }

  if (mode && !selectedMode) {
    return (
      <main className="cx-dashboard-page">
        <header className="cx-dashboard-header">
          <button type="button" onClick={goBack}>
            <ArrowLeft size={20} />
          </button>
          <h1>Puzzle Statistics</h1>
          <span />
        </header>

        <section className="cx-dashboard-empty">
          <BarChart3 size={35} />
          <h2>Statistics Not Found</h2>
          <p>This puzzle statistics page does not exist.</p>
          <button
            type="button"
            onClick={() => navigate('/puzzles/dashboard')}
          >
            Back to Dashboard
          </button>
        </section>
      </main>
    )
  }

  if (selectedMode) {
    const Icon = selectedMode.icon

    return (
      <main className="cx-dashboard-page">
        <header className="cx-dashboard-header">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back to Puzzle Dashboard"
          >
            <ArrowLeft size={20} />
          </button>
          <h1>{selectedMode.title} Statistics</h1>
          <span />
        </header>

        <div className="cx-dashboard-content">
          <section className="cx-dashboard-mode-hero">
            <div className="cx-dashboard-mode-icon">
              <Icon size={29} />
            </div>

            <span>INDIVIDUAL PERFORMANCE</span>
            <h2>{selectedMode.title}</h2>
            <p>{selectedMode.description}</p>
          </section>

          <section className="cx-dashboard-section">
            <div className="cx-dashboard-section-heading">
              <div>
                <span>PERFORMANCE SUMMARY</span>
                <h2>Overview</h2>
              </div>
            </div>

            <div className="cx-dashboard-detail-grid">
              {selectedMode.stats.map((label) => (
                <article
                  className="cx-dashboard-detail-card"
                  key={label}
                >
                  <span>{label}</span>
                  <strong>—</strong>
                </article>
              ))}
            </div>
          </section>

          <section className="cx-dashboard-section">
            <div className="cx-dashboard-section-heading">
              <div>
                <span>YOUR PROGRESS</span>
                <h2>Activity</h2>
              </div>
              <CalendarDays size={19} />
            </div>

            <div className="cx-dashboard-empty-panel">
              <BarChart3 size={27} />
              <strong>No activity recorded yet</strong>
              <p>
                Your activity chart will appear when puzzle
                results are recorded.
              </p>
            </div>
          </section>

          <section className="cx-dashboard-section">
            <div className="cx-dashboard-section-heading">
              <div>
                <span>SESSION HISTORY</span>
                <h2>Recent Activity</h2>
              </div>
              <Clock3 size={19} />
            </div>

            <div className="cx-dashboard-empty-panel compact">
              <p>No recorded sessions yet.</p>
            </div>
          </section>

          <p className="cx-dashboard-footnote">
            Statistics will be available when this mode saves
            actual puzzle results.
          </p>
        </div>
      </main>
    )
  }

  return (
    <main className="cx-dashboard-page">
      <header className="cx-dashboard-header">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back to Puzzles"
        >
          <ArrowLeft size={20} />
        </button>
        <h1>Puzzle Dashboard</h1>
        <span />
      </header>

      <div className="cx-dashboard-content">
        <section className="cx-dashboard-hero">
          <span>CHECKMAÎTRÉX PUZZLES</span>
          <h2>Your Puzzle Performance</h2>
          <p>
            Track your progress, review your records, and
            understand your puzzle-solving performance.
          </p>
        </section>

        <section className="cx-dashboard-section">
          <div className="cx-dashboard-section-heading">
            <div>
              <span>YOUR PERFORMANCE</span>
              <h2>Overall Overview</h2>
            </div>
            <BarChart3 size={19} />
          </div>

          <div className="cx-dashboard-overview-grid">
            {overviewStats.map((stat) => {
              const Icon = stat.icon

              return (
                <article
                  className="cx-dashboard-overview-card"
                  key={stat.label}
                >
                  <Icon size={19} />
                  <strong>{stat.value}</strong>
                  <span>{stat.label}</span>
                </article>
              )
            })}
          </div>

          <p className="cx-dashboard-note">
            Your overall statistics will appear when puzzle
            results are saved.
          </p>
        </section>

        <section className="cx-dashboard-section">
          <div className="cx-dashboard-section-heading">
            <div>
              <span>YOUR TRAINING HISTORY</span>
              <h2>Puzzle Activity</h2>
            </div>
            <CalendarDays size={19} />
          </div>

          <div className="cx-dashboard-activity">
            <div className="cx-dashboard-activity-top">
              <div>
                <strong>—</strong>
                <span>Puzzles solved this week</span>
              </div>
              <span className="cx-dashboard-period">
                LAST 7 DAYS
              </span>
            </div>

            <div className="cx-dashboard-chart">
              {activityDays.map((day) => (
                <div className="cx-dashboard-chart-column" key={day}>
                  <div className="cx-dashboard-chart-track">
                    <span />
                  </div>
                  <small>{day}</small>
                </div>
              ))}
            </div>

            <p>No activity data available yet.</p>
          </div>
        </section>

        <section className="cx-dashboard-section">
          <div className="cx-dashboard-section-heading">
            <div>
              <span>INDIVIDUAL RECORDS</span>
              <h2>Performance by Mode</h2>
            </div>
            <Trophy size={19} />
          </div>

          <div className="cx-dashboard-mode-list">
            {puzzleModes.map((item) => {
              const Icon = item.icon

              return (
                <button
                  type="button"
                  className="cx-dashboard-mode-card"
                  key={item.slug}
                  onClick={() => openMode(item.slug)}
                >
                  <span className="cx-dashboard-mode-card-icon">
                    <Icon size={20} />
                  </span>

                  <span className="cx-dashboard-mode-card-info">
                    <strong>{item.title}</strong>
                    <small>{item.description}</small>
                  </span>

                  <span className="cx-dashboard-mode-card-value">
                    —
                  </span>

                  <ChevronRight size={17} />
                </button>
              )
            })}
          </div>
        </section>

        <section className="cx-dashboard-section">
          <div className="cx-dashboard-section-heading">
            <div>
              <span>TRAINING INSIGHTS</span>
              <h2>Difficulty Statistics</h2>
            </div>
            <Target size={19} />
          </div>

          <div className="cx-dashboard-insight-grid">
            {['Easy', 'Medium', 'Hard', 'Expert'].map((level) => (
              <article
                className="cx-dashboard-insight-card"
                key={level}
              >
                <span>{level}</span>
                <strong>—</strong>
                <small>Accuracy</small>
              </article>
            ))}
          </div>
        </section>

        <section className="cx-dashboard-section">
          <div className="cx-dashboard-section-heading">
            <div>
              <span>TACTICAL PERFORMANCE</span>
              <h2>Puzzle Themes</h2>
            </div>
            <Layers size={19} />
          </div>

          <button
            type="button"
            className="cx-dashboard-link-card"
            onClick={() => openMode('themes')}
          >
            <span>
              <strong>View Theme Statistics</strong>
              <small>
                Review your performance across puzzle themes.
              </small>
            </span>
            <ChevronRight size={18} />
          </button>
        </section>

        <section className="cx-dashboard-section">
          <div className="cx-dashboard-section-heading">
            <div>
              <span>YOUR RECORDS</span>
              <h2>Personal Records</h2>
            </div>
            <Trophy size={19} />
          </div>

          <div className="cx-dashboard-record-card">
            <Trophy size={25} />
            <strong>No records available</strong>
            <p>
              Your best scores, highest streaks, and personal
              achievements will appear here.
            </p>
          </div>
        </section>

        <section className="cx-dashboard-section">
          <div className="cx-dashboard-section-heading">
            <div>
              <span>RECENT PERFORMANCE</span>
              <h2>Recent Activity</h2>
            </div>
            <Clock3 size={19} />
          </div>

          <div className="cx-dashboard-empty-panel compact">
            <p>No recent puzzle activity.</p>
          </div>
        </section>
      </div>
    </main>
  )
}

export default PuzzleDashboardPage
