import React from 'react'
import { Swords } from 'lucide-react'
import type { BattleMode } from '../../pages/PuzzleBattlePage'

type BattleCountdownProps = {
  countdown: number
  mode: BattleMode
}

const BattleCountdown: React.FC<BattleCountdownProps> = ({
  countdown,
  mode,
}) => {
  const modeLabel =
    mode === 60 ? '60 Seconds' : mode === 180 ? '3 Minutes' : '5 Minutes'

  return (
    <section className="cx-battle-countdown">
      <div className="cx-battle-countdown-content">
        <div className="cx-battle-section-icon">
          <Swords size={28} />
        </div>

        <span className="cx-battle-eyebrow">GET READY</span>
        <h1>Battle Starts In</h1>

        <div className="cx-battle-countdown-number" key={countdown}>
          {countdown > 0 ? countdown : 'GO!'}
        </div>

        <p>{modeLabel} Puzzle Battle</p>
        <span className="cx-battle-countdown-hint">
          Solve as many puzzles as you can.
        </span>
      </div>
    </section>
  )
}

export default BattleCountdown
