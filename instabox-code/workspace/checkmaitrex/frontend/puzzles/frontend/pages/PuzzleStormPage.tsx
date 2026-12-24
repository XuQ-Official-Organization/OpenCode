
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Heart,
  Play,
  RotateCcw,
  Trophy,
  Target,
  Zap,
} from 'lucide-react'

import '../styles/PuzzleStorm.css'

type StormScreen = 'overview' | 'active' | 'results'

type StormStats = {
  highestScore: number
  highestStormLevel: number
  totalSolved: number
  totalRuns: number
}

const STORAGE_KEY = 'cx-puzzle-storm-stats'
const STARTING_LIVES = 3

const DEFAULT_STATS: StormStats = {
  highestScore: 0,
  highestStormLevel: 1,
  totalSolved: 0,
  totalRuns: 0,
}

function readStats(): StormStats {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return DEFAULT_STATS

    const parsed = JSON.parse(saved) as Partial<StormStats>

    return {
      highestScore: Math.max(0, Number(parsed.highestScore) || 0),
      highestStormLevel: Math.max(
        1,
        Number(parsed.highestStormLevel) || 1
      ),
      totalSolved: Math.max(0, Number(parsed.totalSolved) || 0),
      totalRuns: Math.max(0, Number(parsed.totalRuns) || 0),
    }
  } catch {
    return DEFAULT_STATS
  }
}

function getStormLevel(score: number) {
  return Math.floor(score / 5) + 1
}

function PuzzleStormPage() {
  const navigate = useNavigate()

  const [screen, setScreen] = useState<StormScreen>('overview')
  const [score, setScore] = useState(0)
  const [lives, setLives] = useState(STARTING_LIVES)
  const [stats, setStats] = useState<StormStats>(readStats)

  const stormLevel = getStormLevel(score)
  const livesLost = STARTING_LIVES - lives

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stats))
    } catch {
      // Statistics remain available for the current session.
    }
  }, [stats])

  const startRun = () => {
    setScore(0)
    setLives(STARTING_LIVES)
    setStats((previous) => ({
      ...previous,
      totalRuns: previous.totalRuns + 1,
    }))
    setScreen('active')
  }

  const simulateCorrectAnswer = () => {
    const nextScore = score + 1
    const nextLevel = getStormLevel(nextScore)

    setScore(nextScore)
    setStats((previous) => ({
      ...previous,
      highestScore: Math.max(previous.highestScore, nextScore),
      highestStormLevel: Math.max(
        previous.highestStormLevel,
        nextLevel
      ),
      totalSolved: previous.totalSolved + 1,
    }))
  }

  const simulateIncorrectAnswer = () => {
    const remainingLives = lives - 1

    setLives(remainingLives)

    if (remainingLives <= 0) {
      setScreen('results')
    }
  }

  const returnToOverview = () => {
    setScore(0)
    setLives(STARTING_LIVES)
    setScreen('overview')
  }

  return (
    <main className="cx-storm-page">
      <header className="cx-storm-header">
        <button
          type="button"
          className="cx-storm-back"
          onClick={() => navigate('/puzzles')}
          aria-label="Back to Puzzles"
        >
          <ArrowLeft size={20} />
        </button>

        <h1>Puzzle Storm</h1>

        <span className="cx-storm-header-spacer" />
      </header>

      {screen === 'overview' && (
        <div className="cx-storm-content">
          <section className="cx-storm-hero">
            <div className="cx-storm-emblem">
              <Zap size={43} strokeWidth={1.7} />
            </div>

            <span className="cx-storm-eyebrow">
              CONTINUOUS PUZZLE CHALLENGE
            </span>

            <h2>Survive the Storm</h2>

            <p>
              Face endless puzzle challenges. Keep solving,
              advance through storm levels, and protect your lives.
            </p>

            <div className="cx-storm-best-display">
              <strong>{stats.highestScore}</strong>
              <span>HIGHEST SCORE</span>
            </div>
          </section>

          <section
            className="cx-storm-stat-grid"
            aria-label="Puzzle Storm records"
          >
            <article className="cx-storm-stat-card">
              <Trophy size={19} />
              <span>HIGHEST SCORE</span>
              <strong>{stats.highestScore}</strong>
            </article>

            <article className="cx-storm-stat-card">
              <Zap size={19} />
              <span>HIGHEST STORM LEVEL</span>
              <strong>{stats.highestStormLevel}</strong>
            </article>

            <article className="cx-storm-stat-card">
              <Target size={19} />
              <span>TOTAL SOLVED</span>
              <strong>{stats.totalSolved}</strong>
            </article>

            <article className="cx-storm-stat-card">
              <RotateCcw size={19} />
              <span>TOTAL RUNS</span>
              <strong>{stats.totalRuns}</strong>
            </article>
          </section>

          <section className="cx-storm-rules">
            <h3>How Puzzle Storm Works</h3>

            <ul>
              <li>Every run starts with 3 lives.</li>
              <li>Correct answers earn 1 point.</li>
              <li>Incorrect answers cost 1 life.</li>
              <li>Every 5 correct answers advances your Storm Level.</li>
              <li>Difficulty increases as your Storm Level rises.</li>
              <li>The run ends when all 3 lives are lost.</li>
              <li>There is no timer and no life restoration.</li>
            </ul>
          </section>

          <button
            type="button"
            className="cx-storm-primary-button"
            onClick={startRun}
          >
            <Play size={17} fill="currentColor" />
            Start Puzzle Storm
          </button>

          <p className="cx-storm-footnote">
            3 Lives · Continuous Waves · No Timer
          </p>
        </div>
      )}

      {screen === 'active' && (
        <div className="cx-storm-content">
          <section className="cx-storm-active-summary">
            <div className="cx-storm-level">
              <span>STORM LEVEL</span>
              <strong>{stormLevel}</strong>
            </div>

            <div className="cx-storm-score">
              <span>CURRENT SCORE</span>
              <strong>{score}</strong>
            </div>
          </section>

          <section className="cx-storm-lives">
            <span>REMAINING LIVES</span>

            <div className="cx-storm-life-icons">
              {Array.from({ length: STARTING_LIVES }).map((_, index) => (
                <Heart
                  key={index}
                  size={25}
                  fill={index < lives ? 'currentColor' : 'none'}
                  className={index < lives ? 'life-active' : 'life-lost'}
                />
              ))}
            </div>
          </section>

          <section className="cx-storm-board-placeholder">
            <div className="cx-storm-board-inner">
              <Target size={34} />
              <strong>Chessboard Placeholder</strong>
              <span>
                Interactive puzzle board will be connected later.
              </span>
            </div>
          </section>

          <section className="cx-storm-prompt">
            <span>STORM CHALLENGE</span>
            <h2>Find the best move</h2>
            <p>
              The actual puzzle position and move validation
              are not connected yet.
            </p>
          </section>

          <section className="cx-storm-demo-controls">
            <p>Frontend preview controls</p>

            <button
              type="button"
              className="cx-storm-correct-button"
              onClick={simulateCorrectAnswer}
            >
              Simulate Correct Answer
            </button>

            <button
              type="button"
              className="cx-storm-incorrect-button"
              onClick={simulateIncorrectAnswer}
            >
              Simulate Incorrect Answer
            </button>
          </section>

          <button
            type="button"
            className="cx-storm-secondary-button"
            onClick={returnToOverview}
          >
            <ArrowLeft size={16} />
            Exit to Overview
          </button>
        </div>
      )}

      {screen === 'results' && (
        <div className="cx-storm-content">
          <section className="cx-storm-results">
            <div className="cx-storm-results-emblem">
              <Zap size={42} />
            </div>

            <span className="cx-storm-eyebrow">RUN COMPLETE</span>

            <h2>Storm Over</h2>

            <p>
              All 3 lives have been used. Your run has ended.
            </p>

            <div className="cx-storm-final-score">
              <strong>{score}</strong>
              <span>FINAL SCORE</span>
            </div>

            <div className="cx-storm-result-stats">
              <div>
                <span>STORM LEVEL</span>
                <strong>{stormLevel}</strong>
              </div>

              <div>
                <span>PUZZLES SOLVED</span>
                <strong>{score}</strong>
              </div>

              <div>
                <span>LIVES LOST</span>
                <strong>{livesLost}</strong>
              </div>

              <div>
                <span>HIGHEST SCORE</span>
                <strong>{stats.highestScore}</strong>
              </div>
            </div>
          </section>

          <button
            type="button"
            className="cx-storm-primary-button"
            onClick={startRun}
          >
            <RotateCcw size={17} />
            Play Again
          </button>

          <button
            type="button"
            className="cx-storm-secondary-button"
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

export default PuzzleStormPage
