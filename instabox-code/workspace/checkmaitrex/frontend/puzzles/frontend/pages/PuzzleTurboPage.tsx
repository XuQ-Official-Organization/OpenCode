
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import TurboOverview from '../components/puzzle-turbo/TurboOverview'
import TurboArena from '../components/puzzle-turbo/TurboArena'
import TurboResults from '../components/puzzle-turbo/TurboResults'

import '../styles/PuzzleTurbo.css'

export type TurboMode = 60 | 30 | 10

export type TurboStats = {
  highestScore: number
  highestCombo: number
  totalGames: number
  totalSolved: number
  best60Score: number
  best30Score: number
  best10Score: number
}

export type TurboResult = {
  score: number
  highestCombo: number
  puzzlesSolved: number
  mistakes: number
  timeUsed: number
  personalBest: boolean
}

type TurboScreen = 'overview' | 'active' | 'results'

const STORAGE_KEY = 'cx-puzzle-turbo-stats'

const DEFAULT_STATS: TurboStats = {
  highestScore: 0,
  highestCombo: 0,
  totalGames: 0,
  totalSolved: 0,
  best60Score: 0,
  best30Score: 0,
  best10Score: 0,
}

function readStats(): TurboStats {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)

    if (!saved) return DEFAULT_STATS

    const parsed = JSON.parse(saved) as Partial<TurboStats>

    return {
      highestScore: Math.max(0, Number(parsed.highestScore) || 0),
      highestCombo: Math.max(0, Number(parsed.highestCombo) || 0),
      totalGames: Math.max(0, Number(parsed.totalGames) || 0),
      totalSolved: Math.max(0, Number(parsed.totalSolved) || 0),
      best60Score: Math.max(0, Number(parsed.best60Score) || 0),
      best30Score: Math.max(0, Number(parsed.best30Score) || 0),
      best10Score: Math.max(0, Number(parsed.best10Score) || 0),
    }
  } catch {
    return DEFAULT_STATS
  }
}

export function getTurboMultiplier(combo: number) {
  if (combo >= 6) return 5
  if (combo >= 4) return 4
  if (combo >= 3) return 3
  if (combo >= 2) return 2
  return 1
}

export function formatTurboTime(seconds: number) {
  return `00:${String(seconds).padStart(2, '0')}`
}

function PuzzleTurboPage() {
  const navigate = useNavigate()

  const [screen, setScreen] = useState<TurboScreen>('overview')
  const [mode, setMode] = useState<TurboMode>(60)
  const [timeLeft, setTimeLeft] = useState(60)
  const [score, setScore] = useState(0)
  const [combo, setCombo] = useState(0)
  const [highestCombo, setHighestCombo] = useState(0)
  const [puzzlesSolved, setPuzzlesSolved] = useState(0)
  const [mistakes, setMistakes] = useState(0)
  const [stats, setStats] = useState<TurboStats>(readStats)
  const [result, setResult] = useState<TurboResult | null>(null)

  const finishedRef = useRef(false)

  const runDataRef = useRef({
    score: 0,
    combo: 0,
    highestCombo: 0,
    puzzlesSolved: 0,
    mistakes: 0,
  })

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stats))
    } catch {
      // Statistics remain available for the current session.
    }
  }, [stats])

  const resetRun = () => {
    finishedRef.current = false

    runDataRef.current = {
      score: 0,
      combo: 0,
      highestCombo: 0,
      puzzlesSolved: 0,
      mistakes: 0,
    }

    setScore(0)
    setCombo(0)
    setHighestCombo(0)
    setPuzzlesSolved(0)
    setMistakes(0)
    setTimeLeft(mode)
    setResult(null)
  }

  const finishRun = () => {
    if (finishedRef.current) return

    finishedRef.current = true

    const current = runDataRef.current
    const personalBest = current.score > stats.highestScore

    const finalResult: TurboResult = {
      score: current.score,
      highestCombo: current.highestCombo,
      puzzlesSolved: current.puzzlesSolved,
      mistakes: current.mistakes,
      timeUsed: mode,
      personalBest,
    }

    setResult(finalResult)

    setStats((previous) => {
      const next: TurboStats = {
        ...previous,
        highestScore: Math.max(previous.highestScore, current.score),
        highestCombo: Math.max(
          previous.highestCombo,
          current.highestCombo
        ),
        totalGames: previous.totalGames + 1,
        totalSolved: previous.totalSolved + current.puzzlesSolved,
      }

      if (mode === 60) {
        next.best60Score = Math.max(previous.best60Score, current.score)
      } else if (mode === 30) {
        next.best30Score = Math.max(previous.best30Score, current.score)
      } else {
        next.best10Score = Math.max(previous.best10Score, current.score)
      }

      return next
    })

    setScreen('results')
  }

  useEffect(() => {
    if (screen !== 'active') return

    if (timeLeft <= 0) {
      finishRun()
      return
    }

    const timer = window.setTimeout(() => {
      setTimeLeft((current) => Math.max(0, current - 1))
    }, 1000)

    return () => window.clearTimeout(timer)
  }, [screen, timeLeft])

  const startRun = () => {
    resetRun()
    setScreen('active')
  }

  const simulateCorrectAnswer = () => {
    if (screen !== 'active' || finishedRef.current) return

    const current = runDataRef.current
    const multiplier = getTurboMultiplier(current.combo)
    const nextCombo = current.combo + 1
    const nextScore = current.score + multiplier
    const nextHighestCombo = Math.max(
      current.highestCombo,
      nextCombo
    )

    runDataRef.current = {
      ...current,
      score: nextScore,
      combo: nextCombo,
      highestCombo: nextHighestCombo,
      puzzlesSolved: current.puzzlesSolved + 1,
    }

    setScore(nextScore)
    setCombo(nextCombo)
    setHighestCombo(nextHighestCombo)
    setPuzzlesSolved(current.puzzlesSolved + 1)
  }

  const simulateIncorrectAnswer = () => {
    if (screen !== 'active' || finishedRef.current) return

    const current = runDataRef.current
    const nextScore = Math.max(0, current.score - 2)

    runDataRef.current = {
      ...current,
      score: nextScore,
      combo: 0,
      mistakes: current.mistakes + 1,
    }

    setScore(nextScore)
    setCombo(0)
    setMistakes(current.mistakes + 1)
  }

  const exitRun = () => {
    finishedRef.current = true
    resetRun()
    setScreen('overview')
  }

  const returnToOverview = () => {
    resetRun()
    setScreen('overview')
  }

  return (
    <main className="cx-turbo-page">
      {screen === 'overview' && (
        <TurboOverview
          mode={mode}
          stats={stats}
          onModeChange={setMode}
          onStart={startRun}
          onBack={() => navigate('/puzzles')}
        />
      )}

      {screen === 'active' && (
        <TurboArena
          mode={mode}
          timeLeft={timeLeft}
          score={score}
          combo={combo}
          multiplier={getTurboMultiplier(combo)}
          highestCombo={highestCombo}
          puzzlesSolved={puzzlesSolved}
          mistakes={mistakes}
          onCorrect={simulateCorrectAnswer}
          onIncorrect={simulateIncorrectAnswer}
          onExit={exitRun}
        />
      )}

      {screen === 'results' && result && (
        <TurboResults
          mode={mode}
          result={result}
          stats={stats}
          onPlayAgain={startRun}
          onOverview={returnToOverview}
        />
      )}
    </main>
  )
}

export default PuzzleTurboPage
