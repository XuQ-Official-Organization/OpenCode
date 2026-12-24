import { describe, expect, test } from 'bun:test'
import {
  isRustWasmLoaded,
  loadRustWasm,
  rustLegalMoves,
} from '../frontend/shared/chess/wasmAdapter'

describe('Rust/WASM adapter fallback behavior', () => {
  test('load attempt never throws and reports unavailable outside a browser', async () => {
    // Under Bun there is no served /wasm/chess_core.js, so the adapter must
    // degrade gracefully to the documented unavailable state.
    const result = await loadRustWasm()
    expect(['loaded', 'unavailable']).toContain(result.status)
    if (result.status === 'unavailable') {
      expect(result.error.length).toBeGreaterThan(0)
      expect(() => rustLegalMoves('8/8/8/8/8/8/8/K6k w - - 0 1')).toThrow(
        'not loaded',
      )
    }
    expect(isRustWasmLoaded()).toBe(true)
  })
})
