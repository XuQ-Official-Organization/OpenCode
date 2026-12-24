import React from 'react'
import {
  ArrowLeft,
  Award,
  RotateCcw,
  Swords,
  Trophy,
} from 'lucide-react'
import type {
  BattleMode,
  BattleResultData,
} from '../../pages/PuzzleBattlePage'

type BattleResultsProps = {
  mode: BattleMode
  result: BattleResultData
  onPlayAgain: () => void
  onOverview: () => void
}

const getModeLabel = (mode: BattleMode) => {
  if (mode === 60) return '60-Second Battle'
  if (mode === 180) return '3-Minute Battle'
  return '5-Minute Battle'
}

const getOutcomeDetails = (outcome: BattleResultData['outcome']) => {
  switch (outcome) {
    case 'victory':
      return {
        title: 'Victory!',
        description: 'You won the Puzzle Battle.',
        icon: Trophy,
        className: 'cx-battle-result-victory',
      }

    case 'defeat':
      return {
        title: 'Defeat',
        description: 'Your opponent won this battle.',
        icon: Swords,
        className: 'cx-battle-result-defeat',
      }

    default:
      return {
        title: 'Draw',
        description: 'Both players finished with the same score.',
        icon: Award,
        className: 'cx-battle-result-draw',
      }
  }
}

const BattleResults: React.FC<BattleResultsProps> = ({
  mode,
  result,
  onPlayAgain,
  onOverview,
}) => {
  const outcome = getOutcomeDetails(result.outcome)
  const OutcomeIcon = outcome.icon

  return (
    <section className="cx-battle-results">
      <div className={`cx-battle-result-heading ${outcome.className}`}>
        <div className="cx-battle-result-icon">
          <OutcomeIcon size={38} />
        </div>

        <span className="cx-battle-eyebrow">BATTLE COMPLETED</span>
        <h1>{outcome.title}</h1>
        <p>{outcome.description}</p>
      </div>

      <div className="cx-battle-result-mode">
        <Swords size={17} />
        <span>{getModeLabel(mode)}</span>
      </div>

      <div className="cx-battle-final-score">
        <div>
          <span>YOUR SCORE</span>
          <strong>{result.score}</strong>
          <small>Correct puzzles</small>
        </div>

        <div className="cx-battle-final-score-divider">VS</div>

        <div>
          <span>OPPONENT SCORE</span>
          <strong>{result.opponentScore}</strong>
          <small>Correct puzzles</small>
        </div>
      </div>

      <div className="cx-battle-result-statistics">
        <div className="cx-battle-result-stat">
          <span>Your Mistakes</span>
          <strong>{result.mistakes} / 3</strong>
        </div>

        <div className="cx-battle-result-stat">
          <span>Opponent Mistakes</span>
          <strong>{result.opponentMistakes} / 3</strong>
        </div>
      </div>

      <div className="cx-battle-result-actions">
        <button
          type="button"
          className="cx-battle-primary-button"
          onClick={onPlayAgain}
        >
          <RotateCcw size={17} />
          Play Again
        </button>

        <button
          type="button"
          className="cx-battle-secondary-button"
          onClick={onOverview}
        >
          <ArrowLeft size={17} />
          Back to Overview
        </button>
      </div>
    </section>
  )
}

export default BattleResults
