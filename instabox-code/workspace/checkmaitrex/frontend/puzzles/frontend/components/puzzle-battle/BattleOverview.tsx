
import {
  ArrowLeft,
  Clock3,
  Swords,
  Trophy,
  Target,
  Users,
  Zap,
} from 'lucide-react'

import type { BattleMode } from '../../pages/PuzzleBattlePage'

type BattleStats = {
  highestBattleScore: number
  totalBattles: number
  totalWins: number
  totalDraws: number
  totalLosses: number
  best60Score: number
  best3MinuteScore: number
  best5MinuteScore: number
}

type BattleOverviewProps = {
  mode: BattleMode
  stats: BattleStats
  onModeChange: (mode: BattleMode) => void
  onStart: () => void
  onBack: () => void
}

const modes: {
  value: BattleMode
  title: string
  duration: string
  description: string
}[] = [
  {
    value: 60,
    title: '60-Second Battle',
    duration: '01:00',
    description: 'Quick competition',
  },
  {
    value: 180,
    title: '3-Minute Battle',
    duration: '03:00',
    description: 'Standard match',
  },
  {
    value: 300,
    title: '5-Minute Battle',
    duration: '05:00',
    description: 'Extended competition',
  },
]

function BattleOverview({
  mode,
  stats,
  onModeChange,
  onStart,
  onBack,
}: BattleOverviewProps) {
  return (
    <>
      <header className="cx-battle-header">
        <button
          type="button"
          className="cx-battle-back"
          onClick={onBack}
          aria-label="Back to Puzzles"
        >
          <ArrowLeft size={20} />
        </button>

        <h1>Puzzle Battle</h1>

        <span className="cx-battle-header-spacer" />
      </header>

      <div className="cx-battle-content">
        <section className="cx-battle-hero">
          <div className="cx-battle-emblem">
            <Swords size={43} strokeWidth={1.7} />
          </div>

          <span className="cx-battle-eyebrow">
            TWO-PLAYER PUZZLE COMPETITION
          </span>

          <h2>Challenge Your Opponent</h2>

          <p>
            Compete against another player in a timed chess
            puzzle battle. Solve more puzzles, avoid mistakes,
            and claim victory.
          </p>

          <div className="cx-battle-best-display">
            <strong>{stats.highestBattleScore}</strong>
            <span>HIGHEST BATTLE SCORE</span>
          </div>
        </section>

        <section
          className="cx-battle-stat-grid"
          aria-label="Puzzle Battle records"
        >
          <article className="cx-battle-stat-card">
            <Trophy size={19} />
            <span>HIGHEST BATTLE SCORE</span>
            <strong>{stats.highestBattleScore}</strong>
          </article>

          <article className="cx-battle-stat-card">
            <Users size={19} />
            <span>TOTAL BATTLES</span>
            <strong>{stats.totalBattles}</strong>
          </article>

          <article className="cx-battle-stat-card">
            <Zap size={19} />
            <span>TOTAL WINS</span>
            <strong>{stats.totalWins}</strong>
          </article>

          <article className="cx-battle-stat-card">
            <Target size={19} />
            <span>TOTAL DRAWS</span>
            <strong>{stats.totalDraws}</strong>
          </article>

          <article className="cx-battle-stat-card">
            <Swords size={19} />
            <span>TOTAL LOSSES</span>
            <strong>{stats.totalLosses}</strong>
          </article>
        </section>

        <section className="cx-battle-mode-records">
          <div className="cx-battle-section-heading">
            <span>YOUR PERFORMANCE</span>
            <h3>Mode Records</h3>
          </div>

          <div className="cx-battle-mode-record-row">
            <div>
              <Clock3 size={18} />
              <span>60-Second Best</span>
            </div>
            <strong>{stats.best60Score}</strong>
          </div>

          <div className="cx-battle-mode-record-row">
            <Clock3 size={18} />
            <span>3-Minute Best</span>
            <strong>{stats.best3MinuteScore}</strong>
          </div>

          <div className="cx-battle-mode-record-row">
            <Clock3 size={18} />
            <span>5-Minute Best</span>
            <strong>{stats.best5MinuteScore}</strong>
          </div>
        </section>

        <section className="cx-battle-mode-section">
          <div className="cx-battle-section-heading">
            <span>CHOOSE YOUR MATCH</span>
            <h3>Battle Duration</h3>
          </div>

          <div className="cx-battle-mode-grid">
            {modes.map((item) => (
              <button
                type="button"
                key={item.value}
                className={`cx-battle-mode-card ${
                  mode === item.value ? 'active' : ''
                }`}
                onClick={() => onModeChange(item.value)}
                aria-pressed={mode === item.value}
              >
                <Clock3 size={23} />

                <strong>{item.title}</strong>

                <span>{item.duration}</span>

                <small>{item.description}</small>
              </button>
            ))}
          </div>
        </section>

        <section className="cx-battle-rules">
          <div className="cx-battle-section-heading">
            <span>KNOW THE RULES</span>
            <h3>How Puzzle Battle Works</h3>
          </div>

          <ul>
            <li>
              Compete against one opponent in the selected
              match duration.
            </li>
            <li>
              Both players receive the same puzzle sequence
              independently.
            </li>
            <li>
              Every correct answer earns 1 point and loads
              the next puzzle.
            </li>
            <li>
              Every incorrect answer adds 1 mistake.
            </li>
            <li>
              Three mistakes result in an automatic defeat.
            </li>
            <li>
              When time runs out, the higher score wins.
            </li>
            <li>
              Equal scores at the end of the timer result
              in a draw.
            </li>
          </ul>
        </section>

        <button
          type="button"
          className="cx-battle-primary-button"
          onClick={onStart}
        >
          <Swords size={18} />
          Find an Opponent
        </button>

        <p className="cx-battle-footnote">
          {mode === 60
            ? '60-Second Battle'
            : mode === 180
              ? '3-Minute Battle'
              : '5-Minute Battle'}
          {' · '}
          2 Players · 3 Mistakes Limit
        </p>
      </div>
    </>
  )
}

export default BattleOverview
