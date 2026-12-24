
import React from 'react'
import {
  ArrowLeft,
  AlertCircle,
  Clock3,
  Flame,
  Target,
  Zap,
} from 'lucide-react'

type TurboMode = 60 | 30 | 10

type Props = {
  mode: TurboMode
  timeLeft: number
  score: number
  combo: number
  multiplier: number
  highestCombo: number
  puzzlesSolved: number
  mistakes: number
  onCorrect: () => void
  onIncorrect: () => void
  onExit: () => void
}

const formatTime = (seconds: number) => {
  const safeSeconds = Math.max(0, seconds)
  return `00:${String(safeSeconds).padStart(2, '0')}`
}

const TurboArena: React.FC<Props> = ({
  mode,
  timeLeft,
  score,
  combo,
  multiplier,
  highestCombo,
  puzzlesSolved,
  mistakes,
  onCorrect,
  onIncorrect,
  onExit,
}) => {
  const timerIsLow = timeLeft <= 10

  return (
    <main className="cx-turbo-page cx-turbo-arena-page">
      <div className="cx-turbo-container">
        <header className="cx-turbo-arena-header">
          <button
            type="button"
            className="cx-turbo-back-button"
            onClick={onExit}
          >
            <ArrowLeft size={18} />
            <span>Exit Arena</span>
          </button>

          <div className="cx-turbo-arena-mode">
            <Target size={16} />
            <span>Puzzle Turbo</span>
            <span className="cx-turbo-mode-divider">/</span>
            <strong>{mode}s Mode</strong>
          </div>
        </header>

        <section className="cx-turbo-arena-stats">
          <div className="cx-turbo-arena-stat">
            <span className="cx-turbo-arena-stat-label">
              <Clock3 size={14} />
              Time Left
            </span>
            <strong
              className={`cx-turbo-timer ${
                timerIsLow ? 'cx-turbo-timer-low' : ''
              }`}
            >
              {formatTime(timeLeft)}
            </strong>
          </div>

          <div className="cx-turbo-arena-stat">
            <span className="cx-turbo-arena-stat-label">
              <Target size={14} />
              Score
            </span>
            <strong>{score}</strong>
          </div>

          <div className="cx-turbo-arena-stat">
            <span className="cx-turbo-arena-stat-label">
              <Flame size={14} />
              Combo
            </span>
            <strong>{combo}</strong>
          </div>

          <div className="cx-turbo-arena-stat">
            <span className="cx-turbo-arena-stat-label">
              <Zap size={14} />
              Multiplier
            </span>
            <strong className="cx-turbo-multiplier">
              {multiplier}×
            </strong>
          </div>
        </section>

        <section className="cx-turbo-arena-content">
          <div className="cx-turbo-puzzle-panel">
            <div className="cx-turbo-puzzle-heading">
              <div>
                <span className="cx-turbo-eyebrow">CURRENT CHALLENGE</span>
                <h2>Puzzle #{puzzlesSolved + 1}</h2>
              </div>
              <span className="cx-turbo-difficulty">Demo Puzzle</span>
            </div>

            <div className="cx-turbo-board-placeholder">
              <div className="cx-turbo-board-grid" aria-label="Chessboard placeholder">
                {Array.from({ length: 64 }, (_, index) => {
                  const row = Math.floor(index / 8)
                  const column = index % 8
                  const isLight = (row + column) % 2 === 0

                  return (
                    <div
                      key={index}
                      className={
                        isLight
                          ? 'cx-turbo-board-square light'
                          : 'cx-turbo-board-square dark'
                      }
                    />
                  )
                })}
              </div>

              <div className="cx-turbo-board-overlay">
                <Target size={24} />
                <span>Chessboard Preview</span>
                <small>Interactive board coming later</small>
              </div>
            </div>

            <div className="cx-turbo-puzzle-instruction">
              <AlertCircle size={16} />
              <span>
                Find the best move. Use the demo controls below to simulate
                your answer.
              </span>
            </div>

            <div className="cx-turbo-answer-controls">
              <button
                type="button"
                className="cx-turbo-answer-button correct"
                onClick={onCorrect}
                disabled={timeLeft <= 0}
              >
                Correct Answer
              </button>

              <button
                type="button"
                className="cx-turbo-answer-button incorrect"
                onClick={onIncorrect}
                disabled={timeLeft <= 0}
              >
                Incorrect Answer
              </button>
            </div>
          </div>

          <aside className="cx-turbo-arena-sidebar">
            <section className="cx-turbo-sidebar-card">
              <h3>Run Progress</h3>

              <div className="cx-turbo-progress-row">
                <span>Puzzles Solved</span>
                <strong>{puzzlesSolved}</strong>
              </div>

              <div className="cx-turbo-progress-row">
                <span>Mistakes</span>
                <strong>{mistakes}</strong>
              </div>

              <div className="cx-turbo-progress-row">
                <span>Highest Combo</span>
                <strong>{highestCombo}</strong>
              </div>
            </section>

            <section className="cx-turbo-sidebar-card">
              <h3>Combo Multiplier</h3>

              <div className="cx-turbo-combo-list">
                <div className={combo === 1 ? 'active' : ''}>
                  <span>1 correct</span>
                  <strong>1×</strong>
                </div>
                <div className={combo === 2 ? 'active' : ''}>
                  <span>2 consecutive</span>
                  <strong>2×</strong>
                </div>
                <div className={combo === 3 ? 'active' : ''}>
                  <span>3 consecutive</span>
                  <strong>3×</strong>
                </div>
                <div className={combo >= 4 && combo <= 5 ? 'active' : ''}>
                  <span>4–5 consecutive</span>
                  <strong>4×</strong>
                </div>
                <div className={combo >= 6 ? 'active' : ''}>
                  <span>6+ consecutive</span>
                  <strong>5×</strong>
                </div>
              </div>
            </section>

            <p className="cx-turbo-arena-note">
              Each incorrect answer deducts 2 points and resets your combo.
              Your score cannot go below zero.
            </p>
          </aside>
        </section>
      </div>
    </main>
  )
}

export default TurboArena
