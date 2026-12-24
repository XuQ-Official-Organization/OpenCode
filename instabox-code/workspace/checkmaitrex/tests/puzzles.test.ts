import { describe, expect, test } from 'bun:test'
import { PLAYABLE_PUZZLES } from '../frontend/shared/data/puzzles'
import { createGame, getStatus } from '../frontend/shared/chess/engine'

describe('playable sample puzzles', () => {
  test('every puzzle solution is legal and reaches its claimed ending', () => {
    for (const puzzle of PLAYABLE_PUZZLES) {
      const game = createGame(puzzle.fen)
      for (const san of puzzle.solution) {
        const move = game.move(san)
        expect(move).toBeTruthy()
        expect(move?.san).toBe(san)
      }
      if (puzzle.goal.includes('mate in one')) {
        expect(getStatus(game).isCheckmate).toBe(true)
      }
    }
  })

  test('puzzle ids are unique', () => {
    const ids = PLAYABLE_PUZZLES.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
