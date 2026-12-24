import React from 'react'
import {
  AlertTriangle,
  Check,
  Clock3,
  Flag,
  Swords,
  X,
} from 'lucide-react'
import type { BattleMode } from '../../pages/PuzzleBattlePage'

type BattleArenaProps = {
  mode: BattleMode
  timeLeft: number
  score: number
  opponentScore: number
  mistakes: number
  opponentMistakes: number
  onCorrect: () => void
  onIncorrect: () => void
  onOpponentCorrect: () => void
  onOpponentIncorrect: () => void
  onExit: () => void
}

const formatTime = (seconds: number) => {
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60

  return `${String(minutes).padStart(2, '0')}:${String(
    remainingSeconds
  ).padStart(2, '0')}`
}

const getModeLabel = (mode: BattleMode) => {
  if (mode === 60) return '60-Second Battle'
  if (mode === 180) return '3-Minute Battle'
  return '5-Minute Battle'
}

const BattleArena: React.FC<BattleArenaProps> = ({
  mode,
  timeLeft,
  score,
  opponentScore,
  mistakes,
  opponentMistakes,
  onCorrect,
  onIncorrect,
  onOpponentCorrect,
  onOpponentIncorrect,
  onExit,
}) => {
  const isLowTime = timeLeft <= 10

  return (
    <section className="cx-battle-arena">
      <header className="cx-battle-arena-header">
        <div>
          <span className="cx-battle-eyebrow">LIVE MATCH</span>
          <h1>Puzzle Battle</h1>
          <p>{getModeLabel(mode)}</p>
        </div>

        <button
          type="button"
          className="cx-battle-exit-button"
          onClick={onExit}
        >
          <Flag size={16} />
          Exit Battle
        </button>
      </header>

      <div
        className={`cx-battle-timer ${
          isLowTime ? 'cx-battle-timer-warning' : ''
        }`}
      >
        <Clock3 size={20} />
        <span>{formatTime(timeLeft)}</span>
        <small>TIME LEFT</small>
      </div>

      <div className="cx-battle-scoreboard">
        <div className="cx-battle-score-card cx-battle-own-score">
          <span className="cx-battle-score-label">YOU</span>
          <strong>{score}</strong>
          <span className="cx-battle-score-caption">Solved</span>

          <div className="cx-battle-mistakes">
            <span>Mistakes</span>
            <div>
              {[1, 2, 3].map((item) => (
                <span
                  key={item}
                  className={
                    item <= mistakes
                      ? 'cx-battle-mistake-used'
                      : 'cx-battle-mistake-empty'
                  }
                />
              ))}
            </div>
          </div>
        </div>

        <div className="cx-battle-score-divider">
          <Swords size={20} />
          <span>VS</span>
        </div>

        <div className="cx-battle-score-card cx-battle-opponent-score">
          <span className="cx-battle-score-label">OPPONENT</span>
          <strong>{opponentScore}</strong>
          <span className="cx-battle-score-caption">Solved</span>

          <div className="cx-battle-mistakes">
            <span>Mistakes</span>
            <div>
              {[1, 2, 3].map((item) => (
                <span
                  key={item}
                  className={
                    item <= opponentMistakes
                      ? 'cx-battle-mistake-used'
                      : 'cx-battle-mistake-empty'
                  }
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="cx-battle-puzzle-info">
        <div>
          <span className="cx-battle-eyebrow">CURRENT PUZZLE</span>
          <strong>Puzzle in Progress</strong>
        </div>

        <span className="cx-battle-difficulty">Demo Puzzle</span>
      </div>

      <div className="cx-battle-board-placeholder">
        <div className="cx-battle-board-message">
          <Swords size={34} />
          <strong>Chessboard Placeholder</strong>
          <span>
            The interactive chessboard and puzzle validation will be
            connected during backend development.
          </span>
        </div>
      </div>

      <p className="cx-battle-instruction">
        Find the correct move. Every correct solution earns one point.
        Three mistakes will end your battle.
      </p>

      <div className="cx-battle-demo-controls">
        <div className="cx-battle-demo-heading">
          <AlertTriangle size={16} />
          <span>Frontend Demo Controls</span>
        </div>

        <div className="cx-battle-demo-player">
          <strong>Your Actions</strong>
          <div>
            <button
              type="button"
              className="cx-battle-demo-correct"
              onClick={onCorrect}
            >
              <Check size={15} />
              Correct
            </button>

            <button
              type="button"
              className="cx-battle-demo-incorrect"
              onClick={onIncorrect}
            >
              <X size={15} />
              Incorrect
            </button>
          </div>
        </div>

        <div className="cx-battle-demo-player">
          <strong>Opponent Simulation</strong>
          <div>
            <button
              type="button"
              className="cx-battle-demo-correct"
              onClick={onOpponentCorrect}
            >
              <Check size={15} />
              Correct
            </button>

            <button
              type="button"
              className="cx-battle-demo-incorrect"
              onClick={onOpponentIncorrect}
            >
              <X size={15} />
              Incorrect
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

export default BattleArena
