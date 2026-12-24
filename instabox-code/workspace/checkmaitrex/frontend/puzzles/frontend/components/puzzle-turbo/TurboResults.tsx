
import React from 'react'
import type {
  TurboMode,
  TurboStats,
  TurboResult,
} from '../../pages/PuzzleTurboPage'

import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock3,
  Flame,
  RotateCcw,
  Target,
  Trophy,
  XCircle,
  Zap,
} from 'lucide-react'

type Props = {
  mode: TurboMode
  result: TurboResult
  stats: TurboStats
  onPlayAgain: () => void
  onOverview: () => void
}

const TurboResults: React.FC<Props> = ({
  mode,
  result,
  stats,
  onPlayAgain,
  onOverview,
}) => {
  const modeBest =
    mode === 60
      ? stats.best60Score
      : mode === 30
        ? stats.best30Score
        : stats.best10Score

  return (
    <main className="cx-turbo-page cx-turbo-results-page">
      <div className="cx-turbo-container">
        <header className="cx-turbo-arena-header">
          <button
            type="button"
            className="cx-turbo-back-button"
            onClick={onOverview}
          >
            <ArrowLeft size={18} />
            <span>Turbo Overview</span>
          </button>

          <div className="cx-turbo-arena-mode">
            <Target size={16} />
            <span>Puzzle Turbo</span>
            <span className="cx-turbo-mode-divider">/</span>
            <strong>Results</strong>
          </div>
        </header>

        <section className="cx-turbo-results-card">
          <div className="cx-turbo-results-icon">
            <Trophy size={30} />
          </div>

          <span className="cx-turbo-eyebrow">RUN COMPLETED</span>
          <h1>Time's Up!</h1>
          <p className="cx-turbo-results-subtitle">
            Your {mode}-second Puzzle Turbo session has ended.
          </p>

          {result.personalBest && (
            <div className="cx-turbo-personal-best-banner">
              <Award size={17} />
              <span>New Personal Best</span>
            </div>
          )}

          <div className="cx-turbo-final-score">
            <span>FINAL SCORE</span>
            <strong>{result.score}</strong>
            <small>Points</small>
          </div>

          <div className="cx-turbo-results-stats">
            <div className="cx-turbo-result-stat">
              <CheckCircle2 size={19} />
              <strong>{result.puzzlesSolved}</strong>
              <span>Solved</span>
            </div>

            <div className="cx-turbo-result-stat">
              <XCircle size={19} />
              <strong>{result.mistakes}</strong>
              <span>Mistakes</span>
            </div>

            <div className="cx-turbo-result-stat">
              <Flame size={19} />
              <strong>{result.highestCombo}</strong>
              <span>Highest Combo</span>
            </div>
          </div>
        </section>

        <section className="cx-turbo-results-records">
          <h2>Performance Summary</h2>

          <div className="cx-turbo-record-row">
            <span>
              <Trophy size={16} />
              Personal Best
            </span>
            <strong>{stats.highestScore}</strong>
          </div>

          <div className="cx-turbo-record-row">
            <span>
              <Target size={16} />
              Best in {mode}s Mode
            </span>
            <strong>{modeBest}</strong>
          </div>

          <div className="cx-turbo-record-row">
            <span>
              <Zap size={16} />
              Highest Combo Record
            </span>
            <strong>{stats.highestCombo}</strong>
          </div>

          <div className="cx-turbo-record-row">
            <span>
              <CheckCircle2 size={16} />
              Total Puzzles Solved
            </span>
            <strong>{stats.totalSolved}</strong>
          </div>

          <div className="cx-turbo-record-row">
            <span>
              <Clock3 size={16} />
              Selected Duration
            </span>
            <strong>{mode}s</strong>
          </div>
        </section>

        <div className="cx-turbo-results-actions">
          <button
            type="button"
            className="cx-turbo-primary-button"
            onClick={onPlayAgain}
          >
            <RotateCcw size={17} />
            Play Again
          </button>

          <button
            type="button"
            className="cx-turbo-secondary-button"
            onClick={onOverview}
          >
            Back to Overview
          </button>
        </div>

        <p className="cx-turbo-results-footnote">
          Your latest run has been included in your local Puzzle Turbo stats.
        </p>
      </div>
    </main>
  )
}

export default TurboResults
