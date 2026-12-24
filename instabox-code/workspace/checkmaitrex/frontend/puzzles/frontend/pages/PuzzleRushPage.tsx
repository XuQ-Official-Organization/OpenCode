
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Clock3,
  Gauge,
  Play,
  RotateCcw,
  Target,
  Trophy,
  Zap,
} from 'lucide-react'

import '../styles/PuzzleRush.css'

type RushScreen = 'overview' | 'active' | 'results'
type RushMode = 3 | 5

type RushStats = {
  highestScore: number
  highestPuzzlesSolved: number
  totalRuns: number
  best3MinuteScore: number
  best5MinuteScore: number
}

const STORAGE_KEY = 'cx-puzzle-rush-stats'

const DEFAULT_STATS: RushStats = {
  highestScore: 0,
  highestPuzzlesSolved: 0,
  totalRuns: 0,
  best3MinuteScore: 0,
  best5MinuteScore: 0,
}

function readStats(): RushStats {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)

    if (!saved) return DEFAULT_STATS

    const parsed = JSON.parse(saved) as Partial<RushStats>

    return {
      highestScore: Math.max(0, Number(parsed.highestScore) || 0),
      highestPuzzlesSolved: Math.max(
        0,
        Number(parsed.highestPuzzlesSolved) || 0
      ),
      totalRuns: Math.max(0, Number(parsed.totalRuns) || 0),
      best3MinuteScore: Math.max(
        0,
        Number(parsed.best3MinuteScore) || 0
      ),
      best5MinuteScore: Math.max(
        0,
        Number(parsed.best5MinuteScore) || 0
      ),
    }
  } catch {
    return DEFAULT_STATS
  }
}

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60

  return `${String(minutes).padStart(2, '0')}:${String(
    remainingSeconds
  ).padStart(2, '0')}`
}

function PuzzleRushPage() {
  const navigate = useNavigate()

  const [screen, setScreen] = useState<RushScreen>('overview')
  const [selectedMode, setSelectedMode] = useState<RushMode>(3)
  const [timeLeft, setTimeLeft] = useState(180)
  const [score, setScore] = useState(0)
  const [stats, setStats] = useState<RushStats>(readStats)
  const [endedByMistake, setEndedByMistake] = useState(false)

  const duration = selectedMode * 60
  const timeUsed = duration - timeLeft
  const difficultyLevel = Math.floor(score / 5) + 1
  const puzzleNumber = score + 1

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stats))
    } catch {
      // Statistics remain available for the current session.
    }
  }, [stats])

  const finishRun = (byMistake: boolean) => {
    setEndedByMistake(byMistake)

    setStats((previous) => ({
      ...previous,
      highestScore: Math.max(previous.highestScore, score),
      highestPuzzlesSolved: Math.max(
        previous.highestPuzzlesSolved,
        score
      ),
      best3MinuteScore:
        selectedMode === 3
          ? Math.max(previous.best3MinuteScore, score)
          : previous.best3MinuteScore,
      best5MinuteScore:
        selectedMode === 5
          ? Math.max(previous.best5MinuteScore, score)
          : previous.best5MinuteScore,
    }))

    setScreen('results')
  }

  useEffect(() => {
    if (screen !== 'active') return

    if (timeLeft <= 0) {
      finishRun(false)
      return
    }

    const timer = window.setTimeout(() => {
      setTimeLeft((current) => Math.max(0, current - 1))
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [screen, timeLeft, score, selectedMode])

  const startRun = () => {
    setScore(0)
    setTimeLeft(selectedMode * 60)
    setEndedByMistake(false)

    setStats((previous) => ({
      ...previous,
      totalRuns: previous.totalRuns + 1,
    }))

    setScreen('active')
  }

  const simulateCorrectAnswer = () => {
    if (screen !== 'active') return

    setScore((previous) => previous + 1)
  }

  const simulateIncorrectAnswer = () => {
    if (screen !== 'active') return

    finishRun(true)
  }

  const returnToOverview = () => {
    setScreen('overview')
    setScore(0)
    setTimeLeft(selectedMode * 60)
    setEndedByMistake(false)
  }

  return (
    <main className="cx-rush-page">
      <header className="cx-rush-header">
        <button
          type="button"
          className="cx-rush-back"
          onClick={() => navigate('/puzzles')}
          aria-label="Back to Puzzles"
        >
          <ArrowLeft size={20} />
        </button>

        <h1>Puzzle Rush</h1>

        <span className="cx-rush-header-spacer" />
      </header>

      {screen === 'overview' && (
        <div className="cx-rush-content">
          <section className="cx-rush-hero">
            <div className="cx-rush-emblem">
              <Gauge size={43} strokeWidth={1.7} />
            </div>

            <span className="cx-rush-eyebrow">
              TIMED PUZZLE CHALLENGE
            </span>

            <h2>Beat the Clock</h2>

            <p>
              Solve as many chess puzzles as possible before
              time runs out. Stay accurate and keep moving.
            </p>

            <div className="cx-rush-best-display">
              <strong>{stats.highestScore}</strong>
              <span>HIGHEST SCORE</span>
            </div>
          </section>

          <section
            className="cx-rush-stat-grid"
            aria-label="Puzzle Rush records"
          >
            <article className="cx-rush-stat-card">
              <Trophy size={19} />
              <span>HIGHEST SCORE</span>
              <strong>{stats.highestScore}</strong>
            </article>

            <article className="cx-rush-stat-card">
              <Target size={19} />
              <span>HIGHEST PUZZLES SOLVED</span>
              <strong>{stats.highestPuzzlesSolved}</strong>
            </article>

            <article className="cx-rush-stat-card">
              <RotateCcw size={19} />
              <span>TOTAL RUNS</span>
              <strong>{stats.totalRuns}</strong>
            </article>

            <article className="cx-rush-stat-card">
              <Clock3 size={19} />
              <span>BEST 3-MINUTE SCORE</span>
              <strong>{stats.best3MinuteScore}</strong>
            </article>

            <article className="cx-rush-stat-card full">
              <Zap size={19} />
              <span>BEST 5-MINUTE SCORE</span>
              <strong>{stats.best5MinuteScore}</strong>
            </article>
          </section>

          <section className="cx-rush-mode-section">
            <div className="cx-rush-section-heading">
              <span>SELECT YOUR CHALLENGE</span>
              <h3>Rush Mode</h3>
            </div>

            <div className="cx-rush-mode-grid">
              <button
                type="button"
                className={`cx-rush-mode-card ${
                  selectedMode === 3 ? 'active' : ''
                }`}
                onClick={() => setSelectedMode(3)}
                aria-pressed={selectedMode === 3}
              >
                <Clock3 size={23} />
                <strong>3-Minute Rush</strong>
                <span>03:00</span>
                <small>Quick challenge</small>
              </button>

              <button
                type="button"
                className={`cx-rush-mode-card ${
                  selectedMode === 5 ? 'active' : ''
                }`}
                onClick={() => setSelectedMode(5)}
                aria-pressed={selectedMode === 5}
              >
                <Gauge size={23} />
                <strong>5-Minute Rush</strong>
                <span>05:00</span>
                <small>Extended challenge</small>
              </button>
            </div>
          </section>

          <section className="cx-rush-rules">
            <h3>How Puzzle Rush Works</h3>

            <ul>
              <li>Choose a 3-minute or 5-minute challenge.</li>
              <li>Every correct answer earns 1 point.</li>
              <li>Correct answers immediately load the next puzzle.</li>
              <li>One incorrect answer immediately ends the run.</li>
              <li>The difficulty progressively increases.</li>
              <li>The run ends when the countdown reaches zero.</li>
              <li>There are no lives, retries, or pause controls.</li>
            </ul>
          </section>

          <button
            type="button"
            className="cx-rush-primary-button"
            onClick={startRun}
          >
            <Play size={17} fill="currentColor" />
            Start Puzzle Rush
          </button>

          <p className="cx-rush-footnote">
            {selectedMode}-Minute Challenge · One Mistake Ends the Run
          </p>
        </div>
      )}

      {screen === 'active' && (
        <div className="cx-rush-content">
          <section className="cx-rush-active-summary">
            <div
              className={`cx-rush-timer ${
                timeLeft <= 30 ? 'urgent' : ''
              }`}
            >
              <span>TIME LEFT</span>
              <strong>{formatTime(timeLeft)}</strong>
            </div>

            <div className="cx-rush-score">
              <span>CURRENT SCORE</span>
              <strong>{score}</strong>
            </div>
          </section>

          <section className="cx-rush-progress">
            <div>
              <span>DIFFICULTY LEVEL</span>
              <strong>{difficultyLevel}</strong>
            </div>

            <div>
              <span>PUZZLE NUMBER</span>
              <strong>{puzzleNumber}</strong>
            </div>

            <div>
              <span>MODE</span>
              <strong>{selectedMode} MIN</strong>
            </div>
          </section>

          <section className="cx-rush-board-placeholder">
            <div className="cx-rush-board-inner">
              <Target size={34} />

              <strong>Chessboard Placeholder</strong>

              <span>
                Interactive puzzle board will be connected later.
              </span>
            </div>
          </section>

          <section className="cx-rush-prompt">
            <span>PUZZLE {puzzleNumber}</span>

            <h2>Find the best move</h2>

            <p>
              Solve the position before the countdown reaches zero.
            </p>
          </section>

          <section className="cx-rush-demo-controls">
            <p>Frontend preview controls</p>

            <button
              type="button"
              className="cx-rush-correct-button"
              onClick={simulateCorrectAnswer}
            >
              Simulate Correct Answer
            </button>

            <button
              type="button"
              className="cx-rush-incorrect-button"
              onClick={simulateIncorrectAnswer}
            >
              Simulate Incorrect Answer
            </button>
          </section>

          <button
            type="button"
            className="cx-rush-secondary-button"
            onClick={returnToOverview}
          >
            <ArrowLeft size={16} />
            Exit Rush
          </button>
        </div>
      )}

      {screen === 'results' && (
        <div className="cx-rush-content">
          <section className="cx-rush-results">
            <div className="cx-rush-results-emblem">
              {endedByMistake ? (
                <Target size={42} />
              ) : (
                <Trophy size={42} />
              )}
            </div>

            <span className="cx-rush-eyebrow">
              RUSH COMPLETE
            </span>

            <h2>
              {endedByMistake ? 'Incorrect Answer' : 'Time is Up'}
            </h2>

            <p>
              {endedByMistake
                ? 'Your run ended after an incorrect answer.'
                : 'Your countdown has reached zero.'}
            </p>

            <div className="cx-rush-final-score">
              <strong>{score}</strong>
              <span>FINAL SCORE</span>
            </div>

            <div className="cx-rush-result-stats">
              <div>
                <span>PUZZLES SOLVED</span>
                <strong>{score}</strong>
              </div>

              <div>
                <span>TIME USED</span>
                <strong>{formatTime(timeUsed)}</strong>
              </div>

              <div>
                <span>SELECTED MODE</span>
                <strong>{selectedMode} MIN</strong>
              </div>

              <div>
                <span>HIGHEST SCORE</span>
                <strong>{stats.highestScore}</strong>
              </div>

              <div>
                <span>BEST {selectedMode}-MINUTE SCORE</span>
                <strong>
                  {selectedMode === 3
                    ? stats.best3MinuteScore
                    : stats.best5MinuteScore}
                </strong>
              </div>
            </div>
          </section>

          <button
            type="button"
            className="cx-rush-primary-button"
            onClick={startRun}
          >
            <RotateCcw size={17} />
            Play Again
          </button>

          <button
            type="button"
            className="cx-rush-secondary-button"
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

export default PuzzleRushPage
