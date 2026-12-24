import { createGame } from './engine'

/**
 * Runtime bridge to the Rust/WASM chess core.
 *
 * Loading is best-effort and capability-based: the generated bindings are
 * served from `/wasm/chess-core/` (Vite public dir). If they are missing,
 * blocked, or the browser lacks WebAssembly support, this module reports
 * `unavailable` and the game continues on the chess.js fallback. It never
 * silently pretends the Rust engine is active.
 */

export type RustLegalMove = {
  from: string
  to: string
  promotion: string
  san: string
  uci: string
}

type WasmModule = {
  default: (input?: string | URL) => Promise<unknown>
  legal_moves_json: (fen: string) => string
  apply_move_json: (fen: string, uci: string) => string
  position_status_json: (fen: string) => string
  core_version: () => string
}

export type WasmLoadResult =
  | { status: 'loaded'; version: string }
  | { status: 'unavailable'; error: string }

let cachedModule: WasmModule | null = null
let loadAttempted = false

export async function loadRustWasm(): Promise<WasmLoadResult> {
  if (cachedModule) {
    return { status: 'loaded', version: safeVersion(cachedModule) }
  }
  if (typeof WebAssembly === 'undefined') {
    return {
      status: 'unavailable',
      error: 'WebAssembly is not supported in this browser',
    }
  }
  try {
    const moduleUrl = '/wasm/chess-core/chess_core.js'
    const mod = (await import(/* @vite-ignore */ moduleUrl)) as WasmModule
    await mod.default('/wasm/chess-core/chess_core_bg.wasm')
    cachedModule = mod
    loadAttempted = true
    return { status: 'loaded', version: safeVersion(mod) }
  } catch (error) {
    loadAttempted = true
    return {
      status: 'unavailable',
      error:
        error instanceof Error ? error.message : 'WASM bindings failed to load',
    }
  }
}

function safeVersion(mod: WasmModule): string {
  try {
    return mod.core_version()
  } catch {
    return 'unknown'
  }
}

export function isRustWasmLoaded(): boolean {
  return cachedModule !== null || loadAttempted
}

export function rustLegalMoves(fen: string): RustLegalMove[] {
  if (!cachedModule) {
    throw new Error('Rust/WASM chess core is not loaded')
  }
  return JSON.parse(cachedModule.legal_moves_json(fen)) as RustLegalMove[]
}

export type LegalMoveCrossCheck = {
  rustCount: number
  chessJsCount: number
  uciSetsMatch: boolean
  match: boolean
}

/**
 * Cross-check Rust legal-move generation against the independent chess.js
 * implementation for the same position. Both counts and the full UCI move
 * sets must match for `match` to be true.
 */
export function crossCheckLegalMoves(fen: string): LegalMoveCrossCheck {
  const rustMoves = rustLegalMoves(fen)
  const chessJsMoves = createGame(fen).moves({ verbose: true })
  const rustUcis = new Set(
    rustMoves.map((m) => `${m.from}${m.to}${m.promotion}`),
  )
  const chessUcis = new Set(
    chessJsMoves.map(
      (m) => `${m.from}${m.to}${m.promotion ?? ''}`,
    ),
  )
  const uciSetsMatch =
    rustUcis.size === chessUcis.size &&
    [...rustUcis].every((uci) => chessUcis.has(uci))
  return {
    rustCount: rustMoves.length,
    chessJsCount: chessJsMoves.length,
    uciSetsMatch,
    match: uciSetsMatch && rustMoves.length === chessJsMoves.length,
  }
}
