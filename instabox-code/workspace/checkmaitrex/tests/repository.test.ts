import { describe, expect, test } from 'bun:test'
import {
  LocalRepository,
  sanitizeGames,
  sanitizePuzzleProgress,
  sanitizeWatchLater,
  type StorageLike,
} from '../frontend/shared/data/repository'

function memoryStorage(): StorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
    },
    removeItem: (key) => {
      map.delete(key)
    },
  }
}

const game = (id: string) => ({
  id,
  playedAt: '2026-12-23T00:00:00.000Z',
  mode: 'local',
  result: '1-0',
  reason: 'Checkmate',
  pgn: '1. e4 e5',
  fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
})

describe('LocalRepository storage safety', () => {
  test('corrupt stored values fall back instead of throwing', () => {
    const storage = memoryStorage()
    storage.map.set('cx-game-history-v1', '{not json')
    storage.map.set('cx-puzzle-progress-v1', JSON.stringify({ solvedIds: 'x' }))
    storage.map.set('cx-watch-later-v1', JSON.stringify(['a', 2, 2, -1]))
    const repo = new LocalRepository(storage)
    expect(repo.games()).toEqual([])
    expect(repo.puzzleProgress()).toEqual({
      solvedIds: [],
      wrongAttempts: 0,
      correctAttempts: 0,
    })
    expect(repo.watchLater()).toEqual([2])
  })

  test('games save, dedupe by id, and delete', () => {
    const repo = new LocalRepository(memoryStorage())
    repo.saveGame(game('a'))
    repo.saveGame(game('b'))
    repo.saveGame(game('a'))
    expect(repo.games().map((g) => g.id)).toEqual(['a', 'b'])
    expect(repo.deleteGame('a').map((g) => g.id)).toEqual(['b'])
  })

  test('sanitizers reject malformed records', () => {
    expect(sanitizeGames([{ id: 1 }, null, game('ok')]).length).toBe(1)
    expect(sanitizePuzzleProgress({ wrongAttempts: -3 }).wrongAttempts).toBe(0)
    expect(sanitizeWatchLater('nope')).toEqual([])
  })

  test('export/import round-trips and validates input', () => {
    const source = new LocalRepository(memoryStorage())
    source.saveGame(game('g1'))
    source.savePuzzleProgress({
      solvedIds: ['p1'],
      wrongAttempts: 2,
      correctAttempts: 3,
    })
    source.saveWatchLater([1, 4])

    const exported = source.exportAll()
    const target = new LocalRepository(memoryStorage())
    const result = target.importAll(exported)
    expect(result).toEqual({ games: 1, watchLater: 2 })
    expect(target.games()).toHaveLength(1)
    expect(target.puzzleProgress().solvedIds).toEqual(['p1'])
    expect(target.watchLater()).toEqual([1, 4])
    expect(() => target.importAll({ nope: true })).not.toThrow()
    expect(() => target.importAll('not-an-object')).toThrow()
  })

  test('clearUserData removes user content keys', () => {
    const storage = memoryStorage()
    const repo = new LocalRepository(storage)
    repo.saveGame(game('g1'))
    repo.saveWatchLater([1])
    repo.clearUserData()
    expect(repo.games()).toEqual([])
    expect(repo.watchLater()).toEqual([])
    expect(storage.map.has('cx-data-schema-v1')).toBe(true)
  })

  test('null storage is a safe no-op backend', () => {
    const repo = new LocalRepository(null)
    expect(repo.games()).toEqual([])
    expect(repo.saveGame(game('x'))).toEqual([])
    expect(repo.exportAll().games).toEqual([])
  })
})
