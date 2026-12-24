
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Flame,
  Play,
  RotateCcw,
  Trophy,
  Target,
} from 'lucide-react'

import '../styles/PuzzleXStreak.css'

type XStreakScreen = 'overview' | 'active' | 'results'

type XStreakStats = {
  personalBest: number
  totalSolved: number
}

const STORAGE_KEY = 'cx-puzzle-xstreak-stats'

const DEFAULT_STATS: XStreakStats = {
  personalBest: 0,
  totalSolved: 0,
}

function readStats(): XStreakStats {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return DEFAULT_STATS

    const parsed = JSON.parse(saved) as Partial<XStreakStats>

    return {
      personalBest: Math.max(0, Number(parsed.personalBest) || 0),
      totalSolved: Math.max(0, Number(parsed.totalSolved) || 0),
    }
  } catch {
    return DEFAULT_STATS
  }
}

function getFlameTier(streak: number) {
  if (streak >= 100) return 'Legendary Flame'
  if (streak >= 50) return 'Inferno'
  if (streak >= 25) return 'Blazing Flame'
  if (streak >= 10) return 'Golden Flame'
  return 'Small Flame'
}

function PuzzleXStreakPage() {
  const navigate = useNavigate()
  const [screen, setScreen] = useState<XStreakScreen>('overview')
  const [currentStreak, setCurrentStreak] = useState(0)
  const [stats, setStats] = useState<XStreakStats>(readStats)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stats))
    } catch {
      // Statistics remain available for the current session.
    }
  }, [stats])

  const startRun = () => {
    setCurrentStreak(0)
    setScreen('active')
  }

  const simulateCorrectAnswer = () => {
    const nextStreak = currentStreak + 1

    setCurrentStreak(nextStreak)
    setStats((previous) => ({
      personalBest: Math.max(previous.personalBest, nextStreak),
      totalSolved: previous.totalSolved + 1,
    }))
  }

  const simulateIncorrectAnswer = () => {
    setScreen('results')
  }

  const returnToOverview = () => {
    setCurrentStreak(0)
    setScreen('overview')
  }

  const flameTier = getFlameTier(
    screen === 'active' ? currentStreak : stats.personalBest
  )

  return (
    <main className="cx-xstreak-page">
      <header className="cx-xstreak-header">
        <button
          type="button"
          className="cx-xstreak-back"
          onClick={() => navigate('/puzzles')}
          aria-label="Back to Puzzles"
        >
          <ArrowLeft size={20} />
        </button>

        <h1>Puzzle XStreak</h1>

        <span className="cx-xstreak-header-spacer" />
      </header>

      {screen === 'overview' && (
        <div className="cx-xstreak-content">
          <section className="cx-xstreak-hero">
            <div className="cx-xstreak-flame-emblem">
              <Flame size={43} strokeWidth={1.7} />
            </div>

            <span className="cx-xstreak-eyebrow">CONSECUTIVE PUZZLE CHALLENGE</span>
            <h2>Build Your Streak</h2>
            <p>
              Solve as many puzzles as you can. One incorrect answer ends your run.
            </p>

            <div className="cx-xstreak-best-display">
              <strong>{stats.personalBest}</strong>
              <span>PERSONAL BEST</span>
            </div>
          </section>

          <section className="cx-xstreak-stat-grid" aria-label="Puzzle XStreak statistics">
            <article className="cx-xstreak-stat-card">
              <Trophy size={19} />
              <span>PERSONAL BEST</span>
              <strong>{stats.personalBest}</strong>
            </article>

            <article className="cx-xstreak-stat-card">
              <Target size={19} />
              <span>TOTAL SOLVED</span>
              <strong>{stats.totalSolved}</strong>
            </article>
          </section>

          <section className="cx-xstreak-rules">
            <h3>How XStreak Works</h3>
            <ul>
              <li>Solve a puzzle correctly to increase your streak by one.</li>
              <li>One incorrect answer immediately ends the run.</li>
              <li>There is no timer and no extra attempt.</li>
              <li>Your personal best is saved on this device.</li>
            </ul>
          </section>

          <button
            type="button"
            className="cx-xstreak-primary-button"
            onClick={startRun}
          >
            <Play size={17} fill="currentColor" />
            Start Puzzle XStreak
          </button>

          <p className="cx-xstreak-footnote">
            {flameTier} · No timer · Accuracy is everything
          </p>
        </div>
      )}

      {screen === 'active' && (
        <div className="cx-xstreak-content">
          <section className="cx-xstreak-active-summary">
            <div className="cx-xstreak-active-flame">
              <Flame size={29} />
            </div>
            <div>
              <span>CURRENT STREAK</span>
              <strong>{currentStreak}</strong>
            </div>
            <span className="cx-xstreak-puzzle-number">
              PUZZLE {currentStreak + 1}
            </span>
          </section>

          <section className="cx-xstreak-board-placeholder">
            <div className="cx-xstreak-board-inner">
              <Target size={34} />
              <strong>Chessboard Placeholder</strong>
              <span>Interactive puzzle board will be connected later.</span>
            </div>
          </section>

          <section className="cx-xstreak-prompt">
            <span>PUZZLE CHALLENGE</span>
            <h2>Find the best move</h2>
            <p>
              The actual puzzle position and move validation are not connected yet.
            </p>
          </section>

          <section className="cx-xstreak-demo-controls">
            <p>Frontend preview controls</p>
            <button
              type="button"
              className="cx-xstreak-correct-button"
              onClick={simulateCorrectAnswer}
            >
              Simulate Correct Answer
            </button>
            <button
              type="button"
              className="cx-xstreak-incorrect-button"
              onClick={simulateIncorrectAnswer}
            >
              Simulate Incorrect Answer
            </button>
          </section>

          <button
            type="button"
            className="cx-xstreak-secondary-button"
            onClick={returnToOverview}
          >
            <ArrowLeft size={16} />
            Exit to Overview
          </button>
        </div>
      )}

      {screen === 'results' && (
        <div className="cx-xstreak-content">
          <section className="cx-xstreak-results">
            <div className="cx-xstreak-results-flame">
              <Flame size={42} />
            </div>

            <span className="cx-xstreak-eyebrow">RUN COMPLETE</span>
            <h2>Streak Ended</h2>
            <p>One incorrect answer ended this run.</p>

            <div className="cx-xstreak-final-score">
              <strong>{currentStreak}</strong>
              <span>PUZZLES SOLVED</span>
            </div>

            <div className="cx-xstreak-result-stats">
              <div>
                <span>PERSONAL BEST</span>
                <strong>{stats.personalBest}</strong>
              </div>
              <div>
                <span>TOTAL SOLVED</span>
                <strong>{stats.totalSolved}</strong>
              </div>
            </div>
          </section>

          <button
            type="button"
            className="cx-xstreak-primary-button"
            onClick={startRun}
          >
            <RotateCcw size={17} />
            Play Again
          </button>

          <button
            type="button"
            className="cx-xstreak-secondary-button"
            onClick={returnToOverview}
          >
            <ArrowLeft size={16} />
            Back to Overview
          </button>
        </div>
      )}
    </main>
  )
}

export default PuzzleXStreakPage
