import React from 'react'
import { ArrowLeft, Check, Clock3, Swords, User } from 'lucide-react'
import type { BattleMode } from '../../pages/PuzzleBattlePage'

type BattleOpponentFoundProps = {
  mode: BattleMode
  onReady: () => void
  onCancel: () => void
}

const getModeLabel = (mode: BattleMode) => {
  if (mode === 60) return '60 Seconds'
  if (mode === 180) return '3 Minutes'
  return '5 Minutes'
}

const BattleOpponentFound: React.FC<BattleOpponentFoundProps> = ({
  mode,
  onReady,
  onCancel,
}) => {
  return (
    <section className="cx-battle-opponent">
      <button
        type="button"
        className="cx-battle-back"
        onClick={onCancel}
      >
        <ArrowLeft size={18} />
        <span>Cancel Match</span>
      </button>

      <div className="cx-battle-opponent-heading">
        <div className="cx-battle-section-icon">
          <Swords size={25} />
        </div>

        <span className="cx-battle-eyebrow">MATCH FOUND</span>
        <h1>Opponent Found</h1>
        <p>Your opponent is ready to compete. Prepare for the battle.</p>
      </div>

      <div className="cx-battle-match-details">
        <div className="cx-battle-match-detail">
          <Clock3 size={17} />
          <span>Battle Duration</span>
          <strong>{getModeLabel(mode)}</strong>
        </div>

        <div className="cx-battle-match-detail">
          <Swords size={17} />
          <span>Match Format</span>
          <strong>Head-to-Head</strong>
        </div>
      </div>

      <div className="cx-battle-player-versus">
        <div className="cx-battle-player-card">
          <div className="cx-battle-player-avatar">
            <User size={32} />
          </div>

          <span className="cx-battle-player-role">YOU</span>
          <h2>Your Profile</h2>
          <span className="cx-battle-player-rating">Your Rating</span>
          <span className="cx-battle-ready-status">
            <Check size={14} />
            Ready
          </span>
        </div>

        <div className="cx-battle-versus">
          <span>VS</span>
        </div>

        <div className="cx-battle-player-card">
          <div className="cx-battle-player-avatar cx-battle-opponent-avatar">
            <User size={32} />
          </div>

          <span className="cx-battle-player-role">OPPONENT</span>
          <h2>BattleOpponent</h2>
          <span className="cx-battle-player-rating">1,500 Rating</span>
          <span className="cx-battle-ready-status">
            <Check size={14} />
            Ready
          </span>
        </div>
      </div>

      <div className="cx-battle-opponent-notice">
        <strong>Demo Match</strong>
        <p>
          This opponent is a frontend placeholder. Real player matching
          and live synchronization will be added during backend development.
        </p>
      </div>

      <button
        type="button"
        className="cx-battle-primary-button cx-battle-ready-button"
        onClick={onReady}
      >
        <Check size={18} />
        Ready and Continue
      </button>

      <p className="cx-battle-waiting-note">
        The countdown will begin after you continue.
      </p>
    </section>
  )
}

export default BattleOpponentFound
