
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Puzzle,
  Target,
  Lightbulb,
  SkipForward,
  CheckCircle2,
} from 'lucide-react'
import ChessBoard from '../../../shared/components/chess/ChessBoard'
import { PLAYABLE_PUZZLES } from '../../../shared/data/puzzles'
import {
  createGame,
  isSquareString,
  legalMovesFrom,
  tryApplyMove,
} from '../../../shared/chess/engine'
import {
  repository,
  type PuzzleProgress,
} from '../../../shared/data/repository'
import '../styles/PlayPuzzlesPage.css'

type Progress = PuzzleProgress

function loadProgress(): Progress {
  return repository().puzzleProgress()
}

function saveProgress(progress: Progress) {
  repository().savePuzzleProgress(progress)
}

function normalizeSan(san: string): string {
  return san.replace(/[!?+#]+$/g, '')
}

function PlayPuzzlesPage() {
  const navigate = useNavigate()
  const [puzzleIndex, setPuzzleIndex] = useState(0)
  const puzzle = PLAYABLE_PUZZLES[puzzleIndex]

  const gameRef = useRef(createGame(puzzle.fen))
  const [, setVersion] = useState(0)
  const bump = () => setVersion((v) => v + 1)

  const [selected, setSelected] = useState<string | null>(null)
  const [solved, setSolved] = useState(false)
  const [showHint, setShowHint] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [feedbackIsError, setFeedbackIsError] = useState(false)
  const [progress, setProgress] = useState<Progress>(loadProgress)

  const game = gameRef.current
  const orientation = createGame(puzzle.fen).turn()
  const legalTargets =
    selected && !solved ? legalMovesFrom(game, selected) : []

  function loadPuzzle(index: number) {
    const next = PLAYABLE_PUZZLES[index % PLAYABLE_PUZZLES.length]
    gameRef.current = createGame(next.fen)
    setPuzzleIndex(index % PLAYABLE_PUZZLES.length)
    setSelected(null)
    setSolved(false)
    setShowHint(false)
    setFeedback('')
    bump()
  }

  function completePuzzle() {
    setSolved(true)
    setSelected(null)
    setProgress((prev) => {
      const next: Progress = {
        solvedIds: prev.solvedIds.includes(puzzle.id)
          ? prev.solvedIds
          : [...prev.solvedIds, puzzle.id],
        wrongAttempts: prev.wrongAttempts,
        correctAttempts: prev.correctAttempts + 1,
      }
      saveProgress(next)
      return next
    })
    setFeedback('Correct — puzzle solved. Press Next Puzzle to continue.')
    setFeedbackIsError(false)
  }

  function attemptSolverMove(from: string, to: string) {
    // Validate against the real rules engine on a clone first.
    const trial = createGame(game.fen())
    const applied = tryApplyMove(trial, { from, to })
    if (!applied.ok) {
      setFeedback('That move is not legal here.')
      setFeedbackIsError(true)
      return
    }
    const expected = puzzle.solution[0]
    if (normalizeSan(applied.move.san) !== normalizeSan(expected)) {
      setProgress((prev) => {
        const next = { ...prev, wrongAttempts: prev.wrongAttempts + 1 }
        saveProgress(next)
        return next
      })
      setFeedback(
        `Not the best move (${applied.move.san}). Look for: ${puzzle.goal}`,
      )
      setFeedbackIsError(true)
      setSelected(null)
      bump()
      return
    }

    // Correct solver move: apply it for real, then the forced reply.
    tryApplyMove(game, {
      from: applied.move.from,
      to: applied.move.to,
      promotion: applied.move.promotion,
    })
    const replySan = puzzle.solution[1]
    if (replySan) {
      game.move(replySan)
    }
    completePuzzle()
    bump()
  }

  function handleSquareClick(square: string) {
    if (solved) return

    if (selected) {
      const targets = legalMovesFrom(game, selected)
      if (targets.some((m) => m.to === square)) {
        attemptSolverMove(selected, square)
        return
      }
    }

    if (!isSquareString(square)) return
    const piece = game.get(square)
    if (piece && piece.color === game.turn()) {
      setSelected(square === selected ? null : square)
    } else {
      setSelected(null)
    }
  }

  const attempts = progress.correctAttempts + progress.wrongAttempts
  const accuracy =
    attempts === 0
      ? '—'
      : `${Math.round((progress.correctAttempts / attempts) * 100)}%`

  return (
    <main className="cx-play-puzzles">
      <header className="cx-play-puzzles-header">
        <button
          type="button"
          onClick={() => navigate('/puzzles')}
          aria-label="Back to Puzzle Dashboard"
        >
          <ArrowLeft size={20} />
        </button>

        <h1>
          <Puzzle size={19} />
          Play Puzzles
        </h1>

        <div />
      </header>

      <div className="cx-play-puzzles-content">
        <section className="cx-play-puzzles-hero">
          <span>CHECKMAÎTRÉX PUZZLES</span>
          <h2>Sharpen Your Chess Skills</h2>
          <p>
            Solve chess puzzles and improve your tactical vision through
            continuous practice. Every move is validated by the chess rules
            engine.
          </p>
        </section>

        <section className="cx-play-puzzles-stats">
          <div>
            <strong>{progress.solvedIds.length}</strong>
            <span>Puzzles Solved</span>
          </div>

          <div>
            <strong>{accuracy}</strong>
            <span>Accuracy</span>
          </div>

          <div>
            <strong>{puzzleIndex + 1} / {PLAYABLE_PUZZLES.length}</strong>
            <span>Current Puzzle</span>
          </div>
        </section>

        <section className="cx-play-puzzles-game">
          <div className="cx-play-puzzles-game-heading">
            <div>
              <span>YOUR TRAINING SESSION</span>
              <h2>{puzzle.title}</h2>
            </div>

            <span className="cx-play-puzzles-random">
              <Target size={14} />
              {puzzle.theme.toUpperCase()}
            </span>
          </div>

          <div className="cx-play-puzzles-board">
            <ChessBoard
              game={game}
              orientation={orientation}
              selectedSquare={selected}
              legalTargets={legalTargets}
              lastMove={null}
              interactive={!solved}
              onSquareClick={handleSquareClick}
              onDropMove={(from, to) => {
                if (!solved) attemptSolverMove(from, to)
              }}
            />
          </div>

          <div className="cx-play-puzzles-instruction">
            <span>PUZZLE INSTRUCTION</span>
            <strong>{puzzle.goal}</strong>
            <p>
              {puzzle.difficulty} · {puzzle.theme}. Find the strongest move —
              incorrect tries are recorded in your local accuracy.
            </p>
          </div>

          {showHint && (
            <div className="cx-play-puzzles-hint">
              <Lightbulb size={17} />
              <span>{puzzle.hint}</span>
            </div>
          )}

          {feedback && (
            <div
              className={`cx-play-puzzles-feedback${feedbackIsError ? ' is-error' : ''}`}
              role="status"
            >
              {feedback}
            </div>
          )}

          <div className="cx-play-puzzles-controls">
            <button
              type="button"
              className="cx-play-puzzles-hint-button"
              onClick={() => {
                setShowHint((value) => !value)
                setFeedback('')
              }}
            >
              <Lightbulb size={17} />
              Hint
            </button>

            <button
              type="button"
              className="cx-play-puzzles-next-button"
              onClick={() => loadPuzzle(puzzleIndex + 1)}
            >
              <SkipForward size={17} />
              Next Puzzle
            </button>
          </div>
        </section>

        <section className="cx-play-puzzles-features">
          <div>
            <CheckCircle2 size={18} />
            <span>
              <strong>Continuous Practice</strong>
              <small>Keep solving without a timer.</small>
            </span>
          </div>

          <div>
            <Target size={18} />
            <span>
              <strong>Mixed Difficulty</strong>
              <small>Practice different puzzle types.</small>
            </span>
          </div>
        </section>
      </div>
    </main>
  )
}

export default PlayPuzzlesPage
