import { describe, expect, test } from 'bun:test'
import {
  capturedPieces,
  chooseComputerMove,
  createGame,
  gameFromPgn,
  gameToPgn,
  getStatus,
  legalMovesFrom,
  materialBalance,
  requiresPromotion,
  tryApplyMove,
  validateFen,
} from '../frontend/shared/chess/engine'

describe('legal move generation', () => {
  test('starting position has 20 legal moves', () => {
    const game = createGame()
    expect(game.moves().length).toBe(20)
  })

  test('illegal move is rejected by the rules engine', () => {
    const game = createGame()
    const result = tryApplyMove(game, { from: 'e2', to: 'e5' })
    expect(result.ok).toBe(false)
    expect(game.turn()).toBe('w')
  })

  test('legal moves are filtered per square', () => {
    const game = createGame()
    const fromE2 = legalMovesFrom(game, 'e2').map((m) => m.to).sort()
    expect(fromE2).toEqual(['e3', 'e4'])
  })
})

describe('special moves', () => {
  test('castling is legal when the path is clear', () => {
    const game = createGame('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1')
    const result = tryApplyMove(game, { from: 'e1', to: 'g1' })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.move.san).toBe('O-O')
    expect(game.get('g1')?.type).toBe('k')
  })

  test('en passant capture removes the passed pawn', () => {
    const game = createGame()
    expect(tryApplyMove(game, { from: 'e2', to: 'e4' }).ok).toBe(true)
    expect(tryApplyMove(game, { from: 'a7', to: 'a6' }).ok).toBe(true)
    expect(tryApplyMove(game, { from: 'e4', to: 'e5' }).ok).toBe(true)
    expect(tryApplyMove(game, { from: 'd7', to: 'd5' }).ok).toBe(true)
    expect(tryApplyMove(game, { from: 'e5', to: 'd6' }).ok).toBe(true)
    expect(game.get('d6')?.type).toBe('p')
    expect(game.get('d5')).toBeUndefined()
  })

  test('promotion requires a piece choice and can underpromote', () => {
    const game = createGame('8/P7/8/8/8/8/k6K/8 w - - 0 1')
    expect(requiresPromotion(game, 'a7', 'a8')).toBe(true)
    const result = tryApplyMove(game, {
      from: 'a7',
      to: 'a8',
      promotion: 'n',
    })
    expect(result.ok).toBe(true)
    expect(game.get('a8')?.type).toBe('n')
  })
})

describe('game ending detection', () => {
  test('fools mate is checkmate for black', () => {
    const game = createGame()
    tryApplyMove(game, { from: 'f2', to: 'f3' })
    tryApplyMove(game, { from: 'e7', to: 'e5' })
    tryApplyMove(game, { from: 'g2', to: 'g4' })
    const last = tryApplyMove(game, { from: 'd8', to: 'h4' })
    expect(last.ok).toBe(true)
    const status = getStatus(game)
    expect(status.isCheckmate).toBe(true)
    expect(status.result).toBe('0-1')
    expect(status.resultReason).toBe('Checkmate')
  })

  test('stalemate position is detected', () => {
    const game = createGame('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')
    const status = getStatus(game)
    expect(status.isStalemate).toBe(true)
    expect(status.inCheck).toBe(false)
    expect(status.result).toBe('1/2-1/2')
  })

  test('bare kings are insufficient material', () => {
    const game = createGame('8/8/4k3/8/8/3K4/8/8 w - - 0 1')
    expect(getStatus(game).isInsufficientMaterial).toBe(true)
  })

  test('threefold repetition is detected', () => {
    const game = createGame()
    const cycle: Array<[string, string]> = [
      ['g1', 'f3'],
      ['g8', 'f6'],
      ['f3', 'g1'],
      ['f6', 'g8'],
    ]
    for (let round = 0; round < 2; round++) {
      for (const [from, to] of cycle) {
        expect(tryApplyMove(game, { from, to }).ok).toBe(true)
      }
    }
    expect(getStatus(game).isThreefoldRepetition).toBe(true)
  })
})

describe('FEN / PGN import and export', () => {
  test('invalid FEN is reported without throwing', () => {
    expect(validateFen('not-a-fen').valid).toBe(false)
    // chess.js also rejects positions without kings (verified behavior).
    expect(validateFen('8/8/8/8/8/8/8/8 w - - 0 1').valid).toBe(false)
    expect(
      validateFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
        .valid,
    ).toBe(true)
  })

  test('PGN round-trips through export and import', () => {
    const game = createGame()
    tryApplyMove(game, { from: 'e2', to: 'e4' })
    tryApplyMove(game, { from: 'e7', to: 'e5' })
    tryApplyMove(game, { from: 'g1', to: 'f3' })
    const pgn = gameToPgn(game)
    const restored = gameFromPgn(pgn)
    expect(restored.fen()).toBe(game.fen())
    expect(restored.history()).toEqual(['e4', 'e5', 'Nf3'])
  })

  test('captured pieces are tracked from move history', () => {
    const game = createGame()
    tryApplyMove(game, { from: 'e2', to: 'e4' })
    tryApplyMove(game, { from: 'd7', to: 'd5' })
    tryApplyMove(game, { from: 'e4', to: 'd5' })
    expect(capturedPieces(game)).toEqual({ byWhite: ['p'], byBlack: [] })
  })
})

describe('local heuristic computer opponent', () => {
  test('captures a hanging queen at depth 2', () => {
    const move = chooseComputerMove(
      '4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1',
      2,
    )
    expect(move).not.toBeNull()
    expect(move?.from).toBe('d1')
    expect(move?.to).toBe('d5')
  })

  test('material balance is transparent piece counting', () => {
    const game = createGame('4k3/8/8/3q4/8/8/8/3QK3 w - - 0 1')
    expect(materialBalance(game)).toBe(0)
  })
})
