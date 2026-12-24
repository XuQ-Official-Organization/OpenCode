
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import BattleOverview from '../components/puzzle-battle/BattleOverview'
import BattleMatchmaking from '../components/puzzle-battle/BattleMatchmaking'
import BattleOpponentFound from '../components/puzzle-battle/BattleOpponentFound'
import BattleCountdown from '../components/puzzle-battle/BattleCountdown'
import BattleArena from '../components/puzzle-battle/BattleArena'
import BattleResults from '../components/puzzle-battle/BattleResults'

import '../styles/PuzzleBattle.css'

export type BattleMode = 60 | 180 | 300

type BattleScreen =
  | 'overview'
  | 'matchmaking'
  | 'opponent-found'
  | 'countdown'
  | 'active'
  | 'results'

type BattleOutcome = 'victory' | 'defeat' | 'draw'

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

export type BattleResultData = {
  outcome: BattleOutcome
  score: number
  opponentScore: number
  mistakes: number
  opponentMistakes: number
}

const STORAGE_KEY = 'cx-puzzle-battle-stats'

const DEFAULT_STATS: BattleStats = {
  highestBattleScore: 0,
  totalBattles: 0,
  totalWins: 0,
  totalDraws: 0,
  totalLosses: 0,
  best60Score: 0,
  best3MinuteScore: 0,
  best5MinuteScore: 0,
}

function readStats(): BattleStats {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)

    if (!saved) return DEFAULT_STATS

    const parsed = JSON.parse(saved) as Partial<BattleStats>

    return {
      highestBattleScore: Math.max(0, Number(parsed.highestBattleScore) || 0),
      totalBattles: Math.max(0, Number(parsed.totalBattles) || 0),
      totalWins: Math.max(0, Number(parsed.totalWins) || 0),
      totalDraws: Math.max(0, Number(parsed.totalDraws) || 0),
      totalLosses: Math.max(0, Number(parsed.totalLosses) || 0),
      best60Score: Math.max(0, Number(parsed.best60Score) || 0),
      best3MinuteScore: Math.max(0, Number(parsed.best3MinuteScore) || 0),
      best5MinuteScore: Math.max(0, Number(parsed.best5MinuteScore) || 0),
    }
  } catch {
    return DEFAULT_STATS
  }
}

function PuzzleBattlePage() {
  const navigate = useNavigate()

  const [screen, setScreen] = useState<BattleScreen>('overview')
  const [mode, setMode] = useState<BattleMode>(180)

  const [countdown, setCountdown] = useState(3)
  const [timeLeft, setTimeLeft] = useState(180)

  const [score, setScore] = useState(0)
  const [opponentScore, setOpponentScore] = useState(0)

  const [mistakes, setMistakes] = useState(0)
  const [opponentMistakes, setOpponentMistakes] = useState(0)

  const [stats, setStats] = useState<BattleStats>(readStats)
  const [result, setResult] = useState<BattleResultData | null>(null)

  const matchRef = useRef({
    screen,
    mode,
    score,
    opponentScore,
    mistakes,
    opponentMistakes,
  })

  matchRef.current = {
    screen,
    mode,
    score,
    opponentScore,
    mistakes,
    opponentMistakes,
  }

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stats))
    } catch {
      // Records remain available during the current session.
    }
  }, [stats])

  const resetMatch = () => {
    setCountdown(3)
    setTimeLeft(mode)
    setScore(0)
    setOpponentScore(0)
    setMistakes(0)
    setOpponentMistakes(0)
    setResult(null)
  }

  const startSearch = () => {
    resetMatch()
    setScreen('matchmaking')
  }

  const cancelSearch = () => {
    setScreen('overview')
  }

  const showOpponent = () => {
    setScreen('opponent-found')
  }

  const startCountdown = () => {
    setCountdown(3)
    setScreen('countdown')
  }

  const finishBattle = (
    forcedOutcome?: BattleOutcome,
    finalMistakes = matchRef.current.mistakes,
    finalOpponentMistakes = matchRef.current.opponentMistakes
  ) => {
    const current = matchRef.current

    if (current.screen !== 'active') return

    const outcome: BattleOutcome =
      forcedOutcome ??
      (current.score > current.opponentScore
        ? 'victory'
        : current.score < current.opponentScore
          ? 'defeat'
          : 'draw')

    setResult({
      outcome,
      score: current.score,
      opponentScore: current.opponentScore,
      mistakes: finalMistakes,
      opponentMistakes: finalOpponentMistakes,
    })

    setStats((previous) => {
      const next: BattleStats = {
        ...previous,
        highestBattleScore: Math.max(
          previous.highestBattleScore,
          current.score
        ),
        totalWins: previous.totalWins + (outcome === 'victory' ? 1 : 0),
        totalDraws: previous.totalDraws + (outcome === 'draw' ? 1 : 0),
        totalLosses: previous.totalLosses + (outcome === 'defeat' ? 1 : 0),
      }

      if (current.mode === 60) {
        next.best60Score = Math.max(previous.best60Score, current.score)
      } else if (current.mode === 180) {
        next.best3MinuteScore = Math.max(
          previous.best3MinuteScore,
          current.score
        )
      } else {
        next.best5MinuteScore = Math.max(
          previous.best5MinuteScore,
          current.score
        )
      }

      return next
    })

    setScreen('results')
  }

  useEffect(() => {
    if (screen !== 'countdown') return

    if (countdown <= 0) {
      setTimeLeft(mode)
      setStats((previous) => ({
        ...previous,
        totalBattles: previous.totalBattles + 1,
      }))
      setScreen('active')
      return
    }

    const timer = window.setTimeout(() => {
      setCountdown((previous) => previous - 1)
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [screen, countdown, mode])

  useEffect(() => {
    if (screen !== 'active') return

    if (timeLeft <= 0) {
      finishBattle()
      return
    }

    const timer = window.setTimeout(() => {
      setTimeLeft((previous) => Math.max(0, previous - 1))
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [screen, timeLeft])

  const simulateCorrectAnswer = () => {
    if (screen !== 'active') return
    setScore((previous) => previous + 1)
  }

  const simulateIncorrectAnswer = () => {
    if (screen !== 'active') return

    const nextMistakes = mistakes + 1
    setMistakes(nextMistakes)

    if (nextMistakes >= 3) {
      finishBattle('defeat', nextMistakes, opponentMistakes)
    }
  }

  const simulateOpponentCorrect = () => {
    if (screen !== 'active') return
    setOpponentScore((previous) => previous + 1)
  }

  const simulateOpponentIncorrect = () => {
    if (screen !== 'active') return

    const nextMistakes = opponentMistakes + 1
    setOpponentMistakes(nextMistakes)

    if (nextMistakes >= 3) {
      finishBattle('victory', mistakes, nextMistakes)
    }
  }

  const exitBattle = () => {
    finishBattle('defeat')
  }

  const returnToOverview = () => {
    setScreen('overview')
    resetMatch()
  }

  return (
    <main className="cx-battle-page">
      {screen === 'overview' && (
        <BattleOverview
          mode={mode}
          stats={stats}
          onModeChange={setMode}
          onStart={startSearch}
          onBack={() => navigate('/puzzles')}
        />
      )}

      {screen === 'matchmaking' && (
        <BattleMatchmaking
          mode={mode}
          onCancel={cancelSearch}
          onOpponentFound={showOpponent}
        />
      )}

      {screen === 'opponent-found' && (
        <BattleOpponentFound
          mode={mode}
          onReady={startCountdown}
          onCancel={cancelSearch}
        />
      )}

      {screen === 'countdown' && (
        <BattleCountdown
          countdown={countdown}
          mode={mode}
        />
      )}

      {screen === 'active' && (
        <BattleArena
          mode={mode}
          timeLeft={timeLeft}
          score={score}
          opponentScore={opponentScore}
          mistakes={mistakes}
          opponentMistakes={opponentMistakes}
          onCorrect={simulateCorrectAnswer}
          onIncorrect={simulateIncorrectAnswer}
          onOpponentCorrect={simulateOpponentCorrect}
          onOpponentIncorrect={simulateOpponentIncorrect}
          onExit={exitBattle}
        />
      )}

      {screen === 'results' && result && (
        <BattleResults
          mode={mode}
          result={result}
          onPlayAgain={startSearch}
          onOverview={returnToOverview}
        />
      )}
    </main>
  )
}

export default PuzzleBattlePage
