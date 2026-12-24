import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { Chess, Color, PieceSymbol } from 'chess.js'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Flag,
  Moon,
  RotateCcw,
  Scale,
  Sun,
  Undo2,
} from 'lucide-react'

import ChessBoard from '../../../shared/components/chess/ChessBoard'
import type { BoardTheme } from '../../../shared/components/chess/ChessBoard'
import {
  capturedPieces,
  chooseComputerMove,
  createGame,
  gameFromPgn,
  gameToPgn,
  getStatus,
  isSquareString,
  legalMovesFrom,
  materialBalance,
  requiresPromotion,
  tryApplyMove,
} from '../../../shared/chess/engine'
import {
  crossCheckLegalMoves,
  loadRustWasm,
} from '../../../shared/chess/wasmAdapter'
import GlassButton from '../../../shared/components/glass/GlassButton'
import GlassIconButton from '../../../shared/components/glass/GlassIconButton'
import GlassModal from '../../../shared/components/glass/GlassModal'
import GlassPlayerCard from '../../../shared/components/glass/GlassPlayerCard'
import GlassToggle from '../../../shared/components/glass/GlassToggle'
import LiquidGlassSurface from '../../../shared/components/glass/LiquidGlassSurface'
import {
  repository,
  type StoredGame,
} from '../../../shared/data/repository'
import '../styles/ChessGame.css'

export type GameMode = 'local' | 'computer' | 'analysis'

type Props = {
  mode: GameMode
  title: string
  initialFen?: string
  playerColor?: Color
  difficulty?: 1 | 2 | 3
  botName?: string
  variantNotice?: string
  backPath?: string
  backLabel?: string
  timeControlParam?: string
}

type TimeControl = { id: string; label: string; baseMs: number; incrementMs: number }

function makeControl(label: string): TimeControl {
  if (label === 'none') {
    return { id: 'none', label: 'No clock', baseMs: 0, incrementMs: 0 }
  }
  const [minutes, seconds] = label.split('+').map(Number)
  return {
    id: label,
    label,
    baseMs: minutes * 60_000,
    incrementMs: (seconds ?? 0) * 1000,
  }
}

const TIME_CONTROLS: TimeControl[] = [
  makeControl('none'),
  ...['1+0', '1+1', '2+1', '3+0', '3+1', '3+2', '5+0', '5+1', '10+0', '10+1', '15+0', '15+1', '30+0'].map(
    makeControl,
  ),
]

const GLYPHS: Record<Color, Record<PieceSymbol, string>> = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
}
const PROMOTION_PIECES: PieceSymbol[] = ['q', 'r', 'b', 'n']

function parseTimeControlId(id: string): TimeControl {
  return TIME_CONTROLS.find((c) => c.id === id) ?? TIME_CONTROLS[4]
}

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function appendStoredGame(record: StoredGame) {
  // Persistence goes through the shared versioned repository (same
  // storage key as earlier builds, so existing games are preserved).
  repository().saveGame(record)
}

function ChessGame({
  mode,
  title,
  initialFen,
  playerColor = 'w',
  difficulty = 2,
  botName,
  variantNotice,
  backPath = '/play',
  backLabel = 'Back to Play',
  timeControlParam,
}: Props) {
  const navigate = useNavigate()
  const gameRef = useRef<Chess>(createGame(initialFen))
  const [, setVersion] = useState(0)
  const bump = () => setVersion((v) => v + 1)

  const [selected, setSelected] = useState<string | null>(null)
  const [orientation, setOrientation] = useState<Color>(playerColor)
  const [pendingPromotion, setPendingPromotion] = useState<{
    from: string
    to: string
  } | null>(null)
  const [snapshots, setSnapshots] = useState<string[]>([
    gameRef.current.fen(),
  ])
  const [viewIndex, setViewIndex] = useState<number | null>(null)
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(
    null,
  )
  const [resignedBy, setResignedBy] = useState<Color | null>(null)
  const [timeoutLoser, setTimeoutLoser] = useState<Color | null>(null)
  const [drawOfferedBy, setDrawOfferedBy] = useState<Color | null>(null)
  const [acceptedDraw, setAcceptedDraw] = useState(false)
  const [message, setMessage] = useState('')
  const [boardTheme, setBoardTheme] = useState<BoardTheme>(() => {
    try {
      const saved = window.localStorage.getItem('cx-board-theme')
      return saved === 'midnight' || saved === 'forest' || saved === 'classic'
        ? saved
        : 'classic'
    } catch {
      return 'classic'
    }
  })
  const [showCoordinates, setShowCoordinates] = useState(true)
  const [isLightTheme, setIsLightTheme] = useState(
    () =>
      typeof document !== 'undefined' &&
      document.documentElement.dataset.theme === 'light',
  )

  const defaultControlId = (() => {
    if (timeControlParam === 'No Timer') return 'none'
    if (
      timeControlParam &&
      TIME_CONTROLS.some((c) => c.id === timeControlParam)
    ) {
      return timeControlParam
    }
    return mode === 'analysis' ? 'none' : '10+0'
  })()
  const [timeControlId, setTimeControlId] = useState(defaultControlId)
  const control = parseTimeControlId(timeControlId)
  const [clocks, setClocks] = useState<Record<Color, number>>({
    w: parseTimeControlId(defaultControlId).baseMs,
    b: parseTimeControlId(defaultControlId).baseMs,
  })
  const savedResultRef = useRef<string | null>(null)
  const [wasmStatus, setWasmStatus] = useState(
    'Rules engine: chess.js · Rust/WASM check pending…',
  )

  // Load the Rust/WASM core (best-effort) and cross-verify its legal-move
  // generation against chess.js for the starting position. The UI reports
  // the outcome honestly; gameplay always continues on chess.js rules.
  useEffect(() => {
    let cancelled = false
    loadRustWasm()
      .then((loaded) => {
        if (cancelled) return
        if (loaded.status !== 'loaded') {
          setWasmStatus(
            `Rules engine: chess.js fallback · Rust/WASM unavailable (${loaded.error})`,
          )
          return
        }
        try {
          const check = crossCheckLegalMoves(gameRef.current.fen())
          setWasmStatus(
            check.match
              ? `Rules engine: Rust/WASM v${loaded.version} verified · ${check.rustCount} legal moves match chess.js`
              : `Rules engine: chess.js (Rust/WASM v${loaded.version} loaded but move sets differ: Rust ${check.rustCount} vs chess.js ${check.chessJsCount})`,
          )
        } catch (error) {
          setWasmStatus(
            `Rules engine: chess.js fallback · Rust/WASM check failed (${error instanceof Error ? error.message : 'unknown error'})`,
          )
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWasmStatus('Rules engine: chess.js fallback · Rust/WASM unavailable')
        }
      })
    return () => {
      cancelled = true
    }
  }, [])

  const liveGame = gameRef.current
  const liveStatus = getStatus(liveGame)
  const historyVerbose = liveGame.history({ verbose: true })

  const result = resignedBy
    ? {
        value: resignedBy === 'w' ? '0-1' : '1-0',
        reason: 'Resignation',
      }
    : timeoutLoser
      ? {
          value: timeoutLoser === 'w' ? '0-1' : '1-0',
          reason: 'Timeout',
        }
      : acceptedDraw
        ? { value: '1/2-1/2', reason: 'Draw agreed' }
        : liveStatus.result
          ? { value: liveStatus.result, reason: liveStatus.resultReason ?? '' }
          : null
  const isOver = result !== null

  const displayGame = useMemo(
    () =>
      viewIndex === null ? liveGame : createGame(snapshots[viewIndex]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [viewIndex, snapshots, liveGame.fen()],
  )

  const legalTargets =
    selected && viewIndex === null ? legalMovesFrom(liveGame, selected) : []

  const canInteract =
    viewIndex === null &&
    !isOver &&
    pendingPromotion === null &&
    (mode !== 'computer' || liveGame.turn() === playerColor)

  const captured = capturedPieces(liveGame)
  const material = materialBalance(liveGame)

  function resetClocks(id: string) {
    const parsed = parseTimeControlId(id)
    setClocks({ w: parsed.baseMs, b: parsed.baseMs })
  }

  function doMove(from: string, to: string, promotion?: PieceSymbol): boolean {
    const applied = tryApplyMove(liveGame, { from, to, promotion })
    if (!applied.ok) {
      setMessage(applied.error)
      return false
    }
    if (control.incrementMs > 0) {
      setClocks((prev) => ({
        ...prev,
        [applied.move.color]: prev[applied.move.color] + control.incrementMs,
      }))
    }
    setSnapshots((prev) => [...prev, liveGame.fen()])
    setLastMove({ from, to })
    setSelected(null)
    setPendingPromotion(null)
    setDrawOfferedBy(null)
    setMessage('')
    bump()
    return true
  }

  function handleSquareClick(square: string) {
    if (pendingPromotion) return
    if (viewIndex !== null) {
      setMessage('Viewing an earlier position. Press “Live” to continue playing.')
      return
    }
    if (!canInteract) return

    if (selected) {
      const targets = legalMovesFrom(liveGame, selected)
      if (targets.some((m) => m.to === square)) {
        if (requiresPromotion(liveGame, selected, square)) {
          setPendingPromotion({ from: selected, to: square })
          return
        }
        doMove(selected, square)
        return
      }
    }

    if (!isSquareString(square)) return
    const piece = liveGame.get(square)
    if (piece && piece.color === liveGame.turn()) {
      setSelected(square === selected ? null : square)
    } else {
      setSelected(null)
    }
  }

  function handleDrop(from: string, to: string) {
    if (!canInteract || pendingPromotion) return
    if (requiresPromotion(liveGame, from, to)) {
      setPendingPromotion({ from, to })
      return
    }
    doMove(from, to)
  }

  // Computer reply (local heuristic search; clearly not a rated engine).
  useEffect(() => {
    if (mode !== 'computer' || isOver || viewIndex !== null) return
    if (liveGame.turn() === playerColor) return
    const fen = liveGame.fen()
    const timer = window.setTimeout(() => {
      const move = chooseComputerMove(fen, difficulty)
      if (move) doMove(move.from, move.to, move.promotion)
    }, 450)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, isOver, viewIndex, liveGame.fen(), playerColor, difficulty])

  // Clock ticking. Interval-based (not animation-frame based).
  useEffect(() => {
    if (control.id === 'none' || isOver || viewIndex !== null) return
    if (historyVerbose.length === 0) return
    const id = window.setInterval(() => {
      const turn = gameRef.current.turn()
      setClocks((prev) => ({
        ...prev,
        [turn]: Math.max(0, prev[turn] - 100),
      }))
    }, 100)
    return () => window.clearInterval(id)
  }, [control.id, isOver, viewIndex, historyVerbose.length])

  useEffect(() => {
    if (control.id === 'none' || isOver) return
    if (clocks.w <= 0 && historyVerbose.length > 0) setTimeoutLoser('w')
    else if (clocks.b <= 0 && historyVerbose.length > 0) setTimeoutLoser('b')
  }, [clocks, control.id, isOver, historyVerbose.length])

  // Persist a finished game to local history exactly once per result.
  const overKey = result ? `${liveGame.fen()}|${result.value}|${result.reason}` : null
  useEffect(() => {
    if (!overKey || savedResultRef.current === overKey || !result) return
    savedResultRef.current = overKey
    appendStoredGame({
      id: `${Date.now()}`,
      playedAt: new Date().toISOString(),
      mode,
      result: result.value,
      reason: result.reason,
      pgn: gameToPgn(liveGame),
      fen: liveGame.fen(),
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overKey])

  function restart() {
    gameRef.current = createGame(initialFen)
    setSnapshots([gameRef.current.fen()])
    setViewIndex(null)
    setSelected(null)
    setPendingPromotion(null)
    setLastMove(null)
    setResignedBy(null)
    setTimeoutLoser(null)
    setDrawOfferedBy(null)
    setAcceptedDraw(false)
    setMessage('')
    savedResultRef.current = null
    resetClocks(timeControlId)
    bump()
  }

  function undo() {
    const length = gameRef.current.history().length
    if (length === 0) return
    const plies = mode === 'computer' ? Math.min(2, length) : 1
    for (let i = 0; i < plies; i++) gameRef.current.undo()
    setSnapshots((prev) => prev.slice(0, prev.length - plies))
    setResignedBy(null)
    setTimeoutLoser(null)
    setAcceptedDraw(false)
    setDrawOfferedBy(null)
    setLastMove(null)
    setSelected(null)
    setViewIndex(null)
    savedResultRef.current = null
    setMessage('Move undone.')
    bump()
  }

  function suggestMove() {
    const move = chooseComputerMove(liveGame.fen(), 3)
    if (!move) {
      setMessage('No legal move to suggest in this position.')
      return
    }
    setSelected(move.from)
    setMessage(
      `Heuristic suggestion: ${move.san} (material search, depth 3 — not an engine evaluation).`,
    )
  }

  function offerDraw() {
    if (isOver) return
    if (mode === 'computer') {
      if (Math.abs(material) <= 0.5) {
        setAcceptedDraw(true)
        setMessage('The computer accepts your draw offer.')
      } else {
        setMessage('The computer declines the draw offer.')
      }
      return
    }
    setDrawOfferedBy(liveGame.turn())
  }

  function importPosition(text: string, kind: 'fen' | 'pgn') {
    try {
      const game =
        kind === 'fen' ? createGame(text.trim()) : gameFromPgn(text.trim())
      gameRef.current = game
      setSnapshots([game.fen()])
      setViewIndex(null)
      setSelected(null)
      setPendingPromotion(null)
      setLastMove(null)
      setResignedBy(null)
      setTimeoutLoser(null)
      setDrawOfferedBy(null)
      setAcceptedDraw(false)
      savedResultRef.current = null
      setMessage(kind === 'fen' ? 'Position loaded from FEN.' : 'Game loaded from PGN.')
      bump()
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Could not load ${kind.toUpperCase()}: ${error.message}`
          : `Could not load ${kind.toUpperCase()}.`,
      )
    }
  }

  const [importText, setImportText] = useState('')

  function downloadPgn() {
    const blob = new Blob([gameToPgn(liveGame)], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'checkmaitrex-game.pgn'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  async function copyFen() {
    try {
      await navigator.clipboard.writeText(liveGame.fen())
      setMessage('FEN copied to clipboard.')
    } catch {
      setMessage('Clipboard unavailable. Use Export PGN instead.')
    }
  }

  function toggleTheme() {
    const next = isLightTheme ? 'dark' : 'light'
    document.documentElement.dataset.theme = next
    try {
      window.localStorage.setItem('cx-theme', next)
    } catch {
      // Theme preference is best-effort.
    }
    setIsLightTheme(next === 'light')
  }

  function nameFor(color: Color): string {
    if (mode === 'computer') {
      return color === playerColor ? 'You' : (botName ?? 'Computer')
    }
    return color === 'w' ? 'White' : 'Black'
  }

  const topColor: Color = orientation === 'w' ? 'b' : 'w'
  const bottomColor: Color = orientation
  const capturedByTop = topColor === 'w' ? captured.byWhite : captured.byBlack
  const materialEdge = topColor === 'w' ? material : -material

  const statusText = result
    ? `${result.value} · ${result.reason}`
    : viewIndex !== null
      ? `Viewing move ${viewIndex} of ${historyVerbose.length} — press Live to continue`
      : `${nameFor(liveStatus.turn)} to move${liveStatus.inCheck ? ' — check!' : ''}`

  const moveButtons: Array<{ index: number; san: string }> =
    historyVerbose.map((m, i) => ({ index: i + 1, san: m.san }))

  return (
    <main className="cx-game-page">
      <header className="cx-game-header">
        <GlassButton onClick={() => navigate(backPath)} aria-label={backLabel}>
          <ArrowLeft size={17} /> {backLabel}
        </GlassButton>
        <h1>{title}</h1>
        <GlassIconButton
          onClick={toggleTheme}
          aria-label={isLightTheme ? 'Switch to dark theme' : 'Switch to light theme'}
        >
          {isLightTheme ? <Moon size={17} /> : <Sun size={17} />}
        </GlassIconButton>
      </header>

      {variantNotice && (
        <p className="cx-game-notice" role="note">
          {variantNotice}
        </p>
      )}

      <div className="cx-game-layout">
        <section className="cx-game-board-column">
          <GlassPlayerCard
            name={nameFor(topColor)}
            avatarGlyph={GLYPHS[topColor].p}
            capturedGlyphs={capturedByTop.map((p) => GLYPHS[topColor][p])}
            materialEdge={materialEdge > 0 ? `+${materialEdge.toFixed(1)}` : null}
            clockText={
              control.id !== 'none' ? formatClock(clocks[topColor]) : null
            }
            clockActive={liveGame.turn() === topColor && !isOver}
          />

          <ChessBoard
            game={displayGame}
            orientation={orientation}
            selectedSquare={viewIndex === null ? selected : null}
            legalTargets={viewIndex === null ? legalTargets : []}
            lastMove={viewIndex === null ? lastMove : null}
            interactive={canInteract}
            showCoordinates={showCoordinates}
            boardTheme={boardTheme}
            onSquareClick={handleSquareClick}
            onDropMove={handleDrop}
          />

          <GlassPlayerCard
            name={nameFor(bottomColor)}
            avatarGlyph={GLYPHS[bottomColor].p}
            capturedGlyphs={(bottomColor === 'w'
              ? captured.byBlack
              : captured.byWhite
            ).map((p) => GLYPHS[bottomColor][p])}
            materialEdge={
              materialEdge < 0 ? `+${Math.abs(materialEdge).toFixed(1)}` : null
            }
            clockText={
              control.id !== 'none' ? formatClock(clocks[bottomColor]) : null
            }
            clockActive={liveGame.turn() === bottomColor && !isOver}
          />

          <p className="cx-game-status glass-panel" role="status">
            {statusText}
            {mode === 'computer' && !isOver && liveGame.turn() !== playerColor
              ? ' · computer is thinking…'
              : ''}
          </p>
          {message && (
            <p className="cx-game-message" role="alert">
              {message}
            </p>
          )}
        </section>

        <LiquidGlassSurface preset="card" className="cx-game-side" role="complementary" aria-label="Game panel">
          <section className="cx-game-controls" aria-label="Game controls">
            <GlassButton onClick={undo} disabled={historyVerbose.length === 0}>
              <Undo2 size={16} /> Undo
            </GlassButton>
            <GlassButton onClick={restart}>
              <RotateCcw size={16} /> Restart
            </GlassButton>
            <GlassButton
              onClick={() => setOrientation((c) => (c === 'w' ? 'b' : 'w'))}
            >
              Flip board
            </GlassButton>
            <GlassButton
              variant="danger"
              onClick={() => {
                setResignedBy(mode === 'computer' ? playerColor : liveGame.turn())
              }}
              disabled={isOver}
            >
              <Flag size={16} /> Resign
            </GlassButton>
            <GlassButton onClick={offerDraw} disabled={isOver || drawOfferedBy !== null}>
              <Scale size={16} /> Offer draw
            </GlassButton>
            {mode === 'analysis' && (
              <GlassButton onClick={suggestMove} disabled={isOver}>
                Suggest move (heuristic)
              </GlassButton>
            )}
          </section>

          {drawOfferedBy !== null && !isOver && (
            <div className="cx-game-draw-offer" role="group" aria-label="Draw offer">
              <span>{nameFor(drawOfferedBy)} offers a draw.</span>
              <GlassButton variant="primary" onClick={() => setAcceptedDraw(true)}>
                Accept
              </GlassButton>
              <GlassButton onClick={() => setDrawOfferedBy(null)}>
                Decline
              </GlassButton>
            </div>
          )}

          <section className="cx-game-settings" aria-label="Game settings">
            <label>
              <span>Clock</span>
              <select
                className="glass-select"
                value={timeControlId}
                disabled={historyVerbose.length > 0}
                onChange={(e) => {
                  setTimeControlId(e.target.value)
                  resetClocks(e.target.value)
                }}
              >
                {TIME_CONTROLS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Board theme</span>
              <select
                className="glass-select"
                value={boardTheme}
                onChange={(e) => {
                  const next = e.target.value as BoardTheme
                  setBoardTheme(next)
                  try {
                    window.localStorage.setItem('cx-board-theme', next)
                  } catch {
                    // Board preference is best-effort.
                  }
                }}
              >
                <option value="classic">Classic warm</option>
                <option value="midnight">Midnight</option>
                <option value="forest">Forest</option>
              </select>
            </label>
            <GlassToggle
              checked={showCoordinates}
              onChange={setShowCoordinates}
              label="Coordinates"
            />
          </section>

          <section className="cx-game-moves" aria-label="Move history">
            <div className="cx-game-moves-heading">
              <h2>Moves</h2>
              <div>
                <button
                  type="button"
                  className="glass-button cx-game-nav-button"
                  aria-label="Previous position"
                  onClick={() =>
                    setViewIndex((v) => {
                      const current = v ?? snapshots.length - 1
                      return Math.max(0, current - 1)
                    })
                  }
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  className="glass-button cx-game-nav-button"
                  aria-label="Next position"
                  onClick={() =>
                    setViewIndex((v) => {
                      if (v === null) return null
                      const next = v + 1
                      return next >= snapshots.length - 1 ? null : next
                    })
                  }
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  className="glass-button cx-game-nav-button"
                  onClick={() => setViewIndex(null)}
                  disabled={viewIndex === null}
                >
                  Live
                </button>
              </div>
            </div>
            {moveButtons.length === 0 ? (
              <p className="cx-game-empty">No moves yet. White to play.</p>
            ) : (
              <ol className="cx-game-move-list">
                {Array.from({ length: Math.ceil(moveButtons.length / 2) }, (_, row) => (
                  <li key={row}>
                    <span className="cx-game-move-number">{row + 1}.</span>
                    {[moveButtons[row * 2], moveButtons[row * 2 + 1]]
                      .filter(Boolean)
                      .map((m) => (
                        <button
                          key={m!.index}
                          type="button"
                          className={`cx-game-move-button${viewIndex === m!.index ? ' is-active' : ''}`}
                          onClick={() => setViewIndex(m!.index)}
                        >
                          {m!.san}
                        </button>
                      ))}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="cx-game-io" aria-label="Import and export">
            <h2>PGN / FEN</h2>
            <textarea
              className="glass-textarea"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="Paste a FEN position or a PGN game here, then choose Load FEN / Load PGN."
              aria-label="PGN or FEN input"
            />
            <div className="cx-game-io-buttons">
              <button type="button" className="glass-button" onClick={() => importPosition(importText, 'fen')}>
                Load FEN
              </button>
              <button type="button" className="glass-button" onClick={() => importPosition(importText, 'pgn')}>
                Load PGN
              </button>
              <button type="button" className="glass-button" onClick={downloadPgn}>
                <Download size={15} /> Export PGN
              </button>
              <button type="button" className="glass-button" onClick={copyFen}>
                <Copy size={15} /> Copy FEN
              </button>
            </div>
            <p className="cx-game-hint">{wasmStatus}</p>
            <p className="cx-game-hint">
              Material estimate (not an engine evaluation):{' '}
              {material > 0 ? `White +${material.toFixed(1)}` : material < 0 ? `Black +${Math.abs(material).toFixed(1)}` : 'Level'}
            </p>
          </section>
        </LiquidGlassSurface>
      </div>

      {pendingPromotion && (
        <GlassModal
          open
          onClose={() => setPendingPromotion(null)}
          label="Choose promotion piece"
        >
          <h2>Promote pawn to</h2>
          <div className="cx-game-promotion-row">
            {PROMOTION_PIECES.map((piece) => (
              <GlassButton
                key={piece}
                variant="ghost"
                className="cx-game-promotion-button"
                aria-label={`Promote to ${piece}`}
                onClick={() =>
                  doMove(pendingPromotion.from, pendingPromotion.to, piece)
                }
              >
                {GLYPHS[liveGame.turn()][piece]}
              </GlassButton>
            ))}
          </div>
          <GlassButton onClick={() => setPendingPromotion(null)}>
            Cancel
          </GlassButton>
        </GlassModal>
      )}
    </main>
  )
}

export default ChessGame
