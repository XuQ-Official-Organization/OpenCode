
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

import type { TurboMode, TurboStats } from '../../pages/PuzzleTurboPage'

type Props = {
  mode: TurboMode
  stats: TurboStats
  onModeChange: (mode: TurboMode) => void
  onStart: () => void
  onBack: () => void
}

function TurboOverview({
  mode,
  stats,
  onModeChange,
  onStart,
  onBack,
}: Props) {
  const modes: {
    value: TurboMode
    label: string
    description: string
  }[] = [
    {
      value: 60,
      label: '60 Seconds',
      description: 'Full-speed challenge',
    },
    {
      value: 30,
      label: '30 Seconds',
      description: 'Quick challenge',
    },
    {
      value: 10,
      label: '10 Seconds',
      description: 'Instant challenge',
    },
  ]

  return (
    <div className="cx-turbo-screen">
      <header className="cx-turbo-header">
        <button
          type="button"
          className="cx-turbo-back"
          onClick={onBack}
          aria-label="Back to Puzzles"
        >
          <ArrowLeft size={20} />
        </button>

        <h1>Puzzle Turbo</h1>

        <span className="cx-turbo-header-spacer" />
      </header>

      <div className="cx-turbo-content">
        <section className="cx-turbo-hero">
          <div className="cx-turbo-emblem">
            <Zap size={43} strokeWidth={1.7} />
          </div>

          <span className="cx-turbo-eyebrow">
            SPEED AND COMBO CHALLENGE
          </span>

          <h2>Solve at Full Speed</h2>

          <p>
            Solve chess puzzles as quickly as possible.
            Build consecutive correct answers, increase
            your combo multiplier, and achieve your
            highest score before time runs out.
          </p>

          <div className="cx-turbo-best-display">
            <strong>{stats.highestScore}</strong>
            <span>PERSONAL BEST SCORE</span>
          </div>
        </section>

        <section
          className="cx-turbo-stat-grid"
          aria-label="Puzzle Turbo records"
        >
          <article className="cx-turbo-stat-card">
            <Trophy size={19} />
            <span>PERSONAL BEST</span>
            <strong>{stats.highestScore}</strong>
          </article>

          <article className="cx-turbo-stat-card">
            <Zap size={19} />
            <span>HIGHEST COMBO</span>
            <strong>{stats.highestCombo}</strong>
          </article>

          <article className="cx-turbo-stat-card">
            <RotateCcw size={19} />
            <span>TOTAL GAMES</span>
            <strong>{stats.totalGames}</strong>
          </article>

          <article className="cx-turbo-stat-card">
            <Target size={19} />
            <span>TOTAL SOLVED</span>
            <strong>{stats.totalSolved}</strong>
          </article>
        </section>

        <section className="cx-turbo-mode-section">
          <div className="cx-turbo-section-heading">
            <span>SELECT YOUR CHALLENGE</span>
            <h3>Turbo Mode</h3>
          </div>

          <div className="cx-turbo-mode-grid">
            {modes.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`cx-turbo-mode-card ${
                  mode === item.value ? 'active' : ''
                }`}
                onClick={() => onModeChange(item.value)}
                aria-pressed={mode === item.value}
              >
                <Clock3 size={23} />

                <strong>{item.label}</strong>

                <span>
                  00:{String(item.value).padStart(2, '0')}
                </span>

                <small>{item.description}</small>
              </button>
            ))}
          </div>
        </section>

        <section className="cx-turbo-mode-records">
          <div className="cx-turbo-section-heading">
            <span>YOUR PERFORMANCE</span>
            <h3>Mode Records</h3>
          </div>

          <div className="cx-turbo-record-row">
            <div>
              <Clock3 size={18} />
              <span>60-Second Best</span>
            </div>
            <strong>{stats.best60Score}</strong>
          </div>

          <div className="cx-turbo-record-row">
            <Gauge size={18} />
            <span>30-Second Best</span>
            <strong>{stats.best30Score}</strong>
          </div>

          <div className="cx-turbo-record-row">
            <Zap size={18} />
            <span>10-Second Best</span>
            <strong>{stats.best10Score}</strong>
          </div>
        </section>

        <section className="cx-turbo-rules">
          <h3>How Puzzle Turbo Works</h3>

          <ul>
            <li>Choose between 60, 30, or 10 seconds.</li>
            <li>The timer remains fixed throughout the challenge.</li>
            <li>Every correct answer earns points based on your combo multiplier.</li>
            <li>Consecutive correct answers increase your multiplier.</li>
            <li>An incorrect answer deducts 2 points and resets your combo.</li>
            <li>Your score cannot go below zero.</li>
            <li>The challenge ends when the timer reaches zero.</li>
          </ul>
        </section>

        <section className="cx-turbo-combo-guide">
          <div className="cx-turbo-section-heading">
            <span>COMBO SYSTEM</span>
            <h3>Build Your Multiplier</h3>
          </div>

          <div className="cx-turbo-combo-grid">
            <div>
              <strong>1×</strong>
              <span>1 Correct</span>
            </div>

            <div>
              <strong>2×</strong>
              <span>2 Correct</span>
            </div>

            <div>
              <strong>3×</strong>
              <span>3 Correct</span>
            </div>

            <div>
              <strong>4×</strong>
              <span>4–5 Correct</span>
            </div>

            <div>
              <strong>5×</strong>
              <span>6+ Correct</span>
            </div>
          </div>

          <p>
            Each multiplier applies to the next correct
            answer. An incorrect answer resets your combo.
          </p>
        </section>

        <button
          type="button"
          className="cx-turbo-primary-button"
          onClick={onStart}
        >
          <Play size={17} fill="currentColor" />
          Start Puzzle Turbo
        </button>

        <p className="cx-turbo-footnote">
          Fixed Timer · Combo Multipliers · Speed Challenge
        </p>
      </div>
    </div>
  )
}

export default TurboOverview
