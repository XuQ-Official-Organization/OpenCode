//! WebAssembly bindings for `chess-core`.
//!
//! The API is deliberately string/JSON based: FEN in, JSON out. That keeps
//! the TypeScript boundary small and lets the frontend cross-check Rust
//! legal-move generation against chess.js on every load. Any Rust error is
//! returned to JavaScript as a thrown `JsValue` string, never swallowed.

use chess_core::moves::{legal_moves, GameStatus};
use chess_core::san::to_san;
use chess_core::{square_name, Game, Move, Position};
use wasm_bindgen::prelude::*;

/// JSON list of legal moves for a FEN position:
/// `[{from,to,promotion,san,uci}, ...]` where promotion is "" when absent.
#[wasm_bindgen]
pub fn legal_moves_json(fen: &str) -> Result<String, JsValue> {
    let pos = Position::from_fen(fen).map_err(|e| JsValue::from_str(&e))?;
    let moves = legal_moves(&pos);
    let mut out = String::from("[");
    for (i, mv) in moves.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str(&format!(
            "{{\"from\":\"{}\",\"to\":\"{}\",\"promotion\":\"{}\",\"san\":\"{}\",\"uci\":\"{}\"}}",
            square_name(mv.from),
            square_name(mv.to),
            mv.promotion.map(|k| k.letter().to_ascii_lowercase()).map(|c| c.to_string()).unwrap_or_default(),
            to_san(&pos, *mv).replace('\\', "\\\\").replace('"', "\\\""),
            mv.uci(),
        ));
    }
    out.push(']');
    Ok(out)
}

/// Validate and apply a UCI move (e.g. `e2e4`, `e7e8q`) to a FEN position.
/// Returns JSON `{fen,san,status,result,reason}` for the resulting position.
#[wasm_bindgen]
pub fn apply_move_json(fen: &str, uci: &str) -> Result<String, JsValue> {
    let mut game = Game::from_fen(fen).map_err(|e| JsValue::from_str(&e))?;
    let mv = Move::from_uci(uci).map_err(|e| JsValue::from_str(&e))?;
    let pos_before = game.position.clone();
    let san = to_san(&pos_before, mv);
    game.apply(mv).map_err(|e| JsValue::from_str(&e))?;
    let status = game.status();
    Ok(format!(
        "{{\"fen\":\"{}\",\"san\":\"{}\",\"status\":\"{}\",\"result\":\"{}\"}}",
        game.to_fen(),
        san.replace('\\', "\\\\").replace('"', "\\\""),
        status_name(&status),
        status.pgn_result(),
    ))
}

/// Position-only status for a FEN (threefold repetition needs game history
/// and is therefore reported by the TypeScript game layer, not here).
#[wasm_bindgen]
pub fn position_status_json(fen: &str) -> Result<String, JsValue> {
    let pos = Position::from_fen(fen).map_err(|e| JsValue::from_str(&e))?;
    let game = Game::from_position(pos);
    let status = game.status();
    Ok(format!(
        "{{\"status\":\"{}\",\"result\":\"{}\",\"turn\":\"{}\"}}",
        status_name(&status),
        status.pgn_result(),
        match game.position.turn {
            chess_core::Color::White => "w",
            chess_core::Color::Black => "b",
        },
    ))
}

fn status_name(status: &GameStatus) -> &'static str {
    match status {
        GameStatus::Ongoing => "ongoing",
        GameStatus::Checkmate { .. } => "checkmate",
        GameStatus::Stalemate => "stalemate",
        GameStatus::DrawFiftyMove => "draw-fifty-move",
        GameStatus::DrawThreefoldRepetition => "draw-threefold",
        GameStatus::DrawInsufficientMaterial => "draw-insufficient-material",
    }
}

#[wasm_bindgen]
pub fn core_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}
