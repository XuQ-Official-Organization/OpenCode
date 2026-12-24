import { describe, expect, test } from 'bun:test'
import { OPENINGS } from '../frontend/shared/data/openings'
import { createGame, tryApplyMove } from '../frontend/shared/chess/engine'

describe('opening catalogue', () => {
  test('every opening sequence is legal from the starting position', () => {
    for (const opening of OPENINGS) {
      const game = createGame()
      for (const san of opening.moves) {
        const result = game.move(san)
        expect(result).toBeTruthy()
        expect(tryApplyMove).toBeDefined()
      }
      expect(game.history()).toEqual(opening.moves)
    }
  })

  test('openings have unique ids and ECO codes', () => {
    const ids = OPENINGS.map((o) => o.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const opening of OPENINGS) {
      expect(opening.eco).toMatch(/^[A-E]\d\d$/)
      expect(opening.description.length).toBeGreaterThan(40)
    }
  })
})
