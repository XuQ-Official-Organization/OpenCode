import { Chess } from 'chess.js'
import type { Color, Move, PieceSymbol, Square } from 'chess.js'

/**
 * Typed chess rules adapter over chess.js.
 *
 * This module is the single place that talks to chess.js. The UI never
 * validates moves itself: every attempted move is checked with the real
 * rules engine here (legal move generation, castling, en passant,
 * promotion, check/checkmate/stalemate/draw detection).
 */

export type { Color, Move, PieceSymbol, Square }

export const START_FEN =
  'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

export type MoveInput = {
  from: string
  to: string
  promotion?: PieceSymbol
}

export type GameStatus = {
  turn: Color
  inCheck: boolean
  isCheckmate: boolean
  isStalemate: boolean
  isDraw: boolean
  isThreefoldRepetition: boolean
  isInsufficientMaterial: boolean
  isGameOver: boolean
  /** PGN-style result, or null while the game is still running. */
  result: '1-0' | '0-1' | '1/2-1/2' | null
  resultReason: string | null
}

export type ApplyMoveResult =
  | { ok: true; move: Move; status: GameStatus }
  | { ok: false; error: string }

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 0,
}

export function createGame(fen?: string): Chess {
  const game = new Chess()
  if (fen) {
    game.load(fen)
  }
  return game
}

/** Validate a FEN string without throwing. */
export function validateFen(fen: string): { valid: boolean; error?: string } {
  try {
    new Chess(fen)
    return { valid: true }
  } catch (error) {
    return {
      valid: false,
      error: error instanceof Error ? error.message : 'Invalid FEN position.',
    }
  }
}

export function getStatus(game: Chess): GameStatus {
  const isCheckmate = game.isCheckmate()
  const isStalemate = game.isStalemate()
  const isDraw =
    game.isDraw() ||
    game.isThreefoldRepetition() ||
    game.isInsufficientMaterial()
  const isGameOver = game.isGameOver()

  let result: GameStatus['result'] = null
  let resultReason: string | null = null

  if (isCheckmate) {
    // Side to move is checkmated.
    result = game.turn() === 'w' ? '0-1' : '1-0'
    resultReason = 'Checkmate'
  } else if (isStalemate) {
    result = '1/2-1/2'
    resultReason = 'Stalemate'
  } else if (game.isThreefoldRepetition()) {
    result = '1/2-1/2'
    resultReason = 'Threefold repetition'
  } else if (game.isInsufficientMaterial()) {
    result = '1/2-1/2'
    resultReason = 'Insufficient material'
  } else if (game.isDraw()) {
    result = '1/2-1/2'
    resultReason = 'Draw (fifty-move rule)'
  }

  return {
    turn: game.turn(),
    inCheck: game.inCheck(),
    isCheckmate,
    isStalemate,
    isDraw,
    isThreefoldRepetition: game.isThreefoldRepetition(),
    isInsufficientMaterial: game.isInsufficientMaterial(),
    isGameOver,
    result,
    resultReason,
  }
}

export function legalMovesFrom(game: Chess, square: string): Move[] {
  if (!isSquareString(square)) return []
  return game.moves({ square: square as Square, verbose: true }) as Move[]
}

export function isSquareString(value: string): value is Square {
  return /^[a-h][1-8]$/.test(value)
}

/** True when the only legal move(s) to `to` require a promotion choice. */
export function requiresPromotion(
  game: Chess,
  from: string,
  to: string,
): boolean {
  return legalMovesFrom(game, from).some(
    (move) => move.to === to && move.promotion !== undefined,
  )
}

/** Apply a move, validating it against the full rules engine first. */
export function tryApplyMove(
  game: Chess,
  input: MoveInput,
): ApplyMoveResult {
  try {
    const move = game.move({
      from: input.from as Square,
      to: input.to as Square,
      promotion: input.promotion,
    })
    return { ok: true, move, status: getStatus(game) }
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : 'Illegal move. The chess rules engine rejected it.',
    }
  }
}

/**
 * Pieces captured by each side, derived from the verbose move history.
 * Note: games loaded from a bare FEN have no history, so this returns empty
 * lists for the position before any moves are played in this session.
 */
export function capturedPieces(game: Chess): {
  byWhite: PieceSymbol[]
  byBlack: PieceSymbol[]
} {
  const byWhite: PieceSymbol[] = []
  const byBlack: PieceSymbol[] = []

  for (const move of game.history({ verbose: true }) as Move[]) {
    if (!move.captured) continue
    if (move.color === 'w') byWhite.push(move.captured)
    else byBlack.push(move.captured)
  }

  const byValue = (a: PieceSymbol, b: PieceSymbol) =>
    PIECE_VALUES[b] - PIECE_VALUES[a]
  byWhite.sort(byValue)
  byBlack.sort(byValue)

  return { byWhite, byBlack }
}

/**
 * Material-only evaluation in pawns, from White's perspective.
 * This is a transparent heuristic (counting piece values), NOT an engine
 * evaluation. The UI must label it as such.
 */
export function materialBalance(game: Chess): number {
  let score = 0
  for (const row of game.board()) {
    for (const cell of row) {
      if (!cell) continue
      const value = PIECE_VALUES[cell.type]
      score += cell.color === 'w' ? value : -value
    }
  }
  return score / 100
}

function evaluateForSideToMove(game: Chess): number {
  if (game.isCheckmate()) return -100000
  if (game.isStalemate() || game.isDraw()) return 0
  const material = materialBalance(game)
  return game.turn() === 'w' ? material : -material
}

function orderedMoves(game: Chess): Move[] {
  const moves = game.moves({ verbose: true }) as Move[]
  return moves.sort((a, b) => {
    const aValue = a.captured ? PIECE_VALUES[a.captured] : 0
    const bValue = b.captured ? PIECE_VALUES[b.captured] : 0
    return bValue - aValue
  })
}

function negamax(
  game: Chess,
  depth: number,
  alpha: number,
  beta: number,
): number {
  if (depth === 0 || game.isGameOver()) {
    return evaluateForSideToMove(game)
  }

  let best = -Infinity
  for (const candidate of orderedMoves(game)) {
    const child = new Chess(game.fen())
    child.move({
      from: candidate.from,
      to: candidate.to,
      promotion: candidate.promotion,
    })
    const score = -negamax(child, depth - 1, -beta, -alpha)
    if (score > best) best = score
    if (best > alpha) alpha = best
    if (alpha >= beta) break
  }
  return best
}

export type ComputerMove = {
  from: string
  to: string
  promotion?: PieceSymbol
  san: string
  /** Heuristic score in pawns for the side that just moved (material only). */
  scorePawns: number
}

/**
 * Small local heuristic opponent (material search, depth 1-3).
 *
 * This is intentionally NOT Stockfish and makes no strength claims:
 * difficulty 1 plays shallowly with mistakes, 3 searches three plies.
 * Returns null when there is no legal move.
 */
export function chooseComputerMove(
  fen: string,
  difficulty: 1 | 2 | 3,
): ComputerMove | null {
  const game = new Chess(fen)
  const moves = orderedMoves(game)
  if (moves.length === 0) return null

  if (difficulty === 1 && moves.length > 3 && Math.random() < 0.35) {
    const random = moves[Math.floor(Math.random() * moves.length)]
    const child = new Chess(fen)
    child.move({
      from: random.from,
      to: random.to,
      promotion: random.promotion,
    })
    return {
      from: random.from,
      to: random.to,
      promotion: random.promotion,
      san: random.san,
      scorePawns: Math.round(materialBalance(child) * 10) / 10,
    }
  }

  const depth = difficulty === 1 ? 1 : difficulty === 2 ? 2 : 3
  let bestMove: Move | null = null
  let bestScore = -Infinity
  let alpha = -Infinity

  for (const candidate of moves) {
    const child = new Chess(fen)
    child.move({
      from: candidate.from,
      to: candidate.to,
      promotion: candidate.promotion,
    })
    const score = -negamax(child, depth - 1, -Infinity, -alpha)
    if (score > bestScore) {
      bestScore = score
      bestMove = candidate
    }
    if (score > alpha) alpha = score
  }

  if (!bestMove) return null
  return {
    from: bestMove.from,
    to: bestMove.to,
    promotion: bestMove.promotion,
    san: bestMove.san,
    scorePawns: Math.round((bestScore / 100) * 10) / 10,
  }
}

/** Load a PGN into a fresh game. Throws a readable error on invalid input. */
export function gameFromPgn(pgn: string): Chess {
  const game = new Chess()
  game.loadPgn(pgn)
  return game
}

export function gameToPgn(game: Chess): string {
  return game.pgn()
}
