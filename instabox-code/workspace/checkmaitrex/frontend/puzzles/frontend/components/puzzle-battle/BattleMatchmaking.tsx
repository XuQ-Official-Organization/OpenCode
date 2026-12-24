import { useEffect, useState } from 'react'

import {
  Search,
  Swords,
  Users,
  X,
} from 'lucide-react'

import type { BattleMode } from '../../pages/PuzzleBattlePage'

type BattleMatchmakingProps = {
  mode: BattleMode
  onCancel: () => void
  onOpponentFound: () => void
}

function getModeLabel(mode: BattleMode) {
  if (mode === 60) return '60-Second Battle'
  if (mode === 180) return '3-Minute Battle'
  return '5-Minute Battle'
}

function BattleMatchmaking({
  mode,
  onCancel,
  onOpponentFound,
}: BattleMatchmakingProps) {
  const [searchSeconds, setSearchSeconds] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSearchSeconds((previous) => previous + 1)
    }, 1000)

    return () => window.clearInterval(timer)
  }, [])

  const formattedTime = `${String(
    Math.floor(searchSeconds / 60)
  ).padStart(2, '0')}:${String(searchSeconds % 60).padStart(2, '0')}`

  return (
    <div className="cx-battle-content">
      <section className="cx-battle-matchmaking">
        <div className="cx-battle-search-animation">
          <div className="cx-battle-search-ring">
            <Search size={37} />
          </div>
        </div>

        <span className="cx-battle-eyebrow">
          MATCHMAKING
        </span>

        <h2>Finding an Opponent</h2>

        <p>
          Searching for a player to compete against in
          your selected battle duration.
        </p>

        <div className="cx-battle-search-status">
          <span className="cx-battle-search-dot" />
          <strong>Searching for players...</strong>
        </div>

        <div className="cx-battle-search-details">
          <div>
            <span>SELECTED MODE</span>
            <strong>{getModeLabel(mode)}</strong>
          </div>

          <div>
            <span>SEARCH TIME</span>
            <strong>{formattedTime}</strong>
          </div>

          <div>
            <span>PLAYERS</span>
            <strong>2 Players</strong>
          </div>
        </div>

        <div className="cx-battle-search-note">
          <Users size={19} />

          <p>
            Your opponent will be matched based on
            availability and compatible battle settings.
          </p>
        </div>

        <div className="cx-battle-demo-notice">
          <Swords size={17} />

          <p>
            Frontend preview: matchmaking is simulated.
            No real opponent is connected.
          </p>
        </div>

        <button
          type="button"
          className="cx-battle-primary-button"
          onClick={onOpponentFound}
        >
          Simulate Opponent Found
        </button>

        <button
          type="button"
          className="cx-battle-secondary-button"
          onClick={onCancel}
        >
          <X size={17} />
          Cancel Search
        </button>
      </section>
    </div>
  )
}

export default BattleMatchmaking
