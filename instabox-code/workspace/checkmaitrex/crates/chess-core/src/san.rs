use crate::{
    file_of, rank_of, square_name, Color, Game, Move, PieceKind, Position,
};

/// Generate standard algebraic notation for a legal move in `pos`.
pub fn to_san(pos: &Position, mv: Move) -> String {
    let piece = pos.board[mv.from].expect("move origin must hold a piece");
    let dest = square_name(mv.to);
    let is_capture = pos.board[mv.to].is_some()
        || (piece.kind == PieceKind::Pawn
            && pos.en_passant_square == Some(mv.to)
            && file_of(mv.from) != file_of(mv.to));

    let mut san = String::new();

    if piece.kind == PieceKind::King
        && (file_of(mv.from) as isize - file_of(mv.to) as isize).abs() == 2
    {
        san.push_str(if file_of(mv.to) == 6 { "O-O" } else { "O-O-O" });
    } else if piece.kind == PieceKind::Pawn {
        if is_capture {
            san.push((b'a' + file_of(mv.from) as u8) as char);
            san.push('x');
        }
        san.push_str(&dest);
        if let Some(kind) = mv.promotion {
            san.push('=');
            san.push(kind.letter());
        }
    } else {
        san.push(piece.kind.letter());
        // Disambiguation against other legal moves of the same piece kind.
        let legal = crate::moves::legal_moves(pos);
        let rivals: Vec<Move> = legal
            .iter()
            .copied()
            .filter(|other| {
                other.to == mv.to
                    && other.from != mv.from
                    && pos.board[other.from].map(|p| p.kind) == Some(piece.kind)
            })
            .collect();
        if !rivals.is_empty() {
            let same_file = rivals.iter().any(|o| file_of(o.from) == file_of(mv.from));
            let same_rank = rivals.iter().any(|o| rank_of(o.from) == rank_of(mv.from));
            if !same_file {
                san.push((b'a' + file_of(mv.from) as u8) as char);
            } else if !same_rank {
                san.push((b'1' + rank_of(mv.from) as u8) as char);
            } else {
                san.push_str(&square_name(mv.from));
            }
        }
        if is_capture {
            san.push('x');
        }
        san.push_str(&dest);
    }

    // Check / checkmate suffix.
    let mut child = pos.clone();
    crate::moves::apply_unchecked(&mut child, mv);
    if crate::moves::in_check(&child, child.turn) {
        if crate::moves::legal_moves(&child).is_empty() {
            san.push('#');
        } else {
            san.push('+');
        }
    }
    san
}

fn strip_annotation(token: &str) -> &str {
    token.trim_end_matches(|c| c == '!' || c == '?' || c == '+' || c == '#')
}

/// Remove `{...}` comments, `/* ... */` comments and `(...)` variations.
fn plain_movetext(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    let mut depth = 0usize;
    while i < chars.len() {
        let c = chars[i];
        if depth == 0 && c == '{' {
            while i < chars.len() && chars[i] != '}' {
                i += 1;
            }
            i += 1;
            out.push(' ');
            continue;
        }
        if depth == 0 && c == '/' && i + 1 < chars.len() && chars[i + 1] == '*' {
            i += 2;
            while i + 1 < chars.len() && !(chars[i] == '*' && chars[i + 1] == '/') {
                i += 1;
            }
            i += 2;
            out.push(' ');
            continue;
        }
        if c == '(' {
            depth += 1;
            i += 1;
            continue;
        }
        if c == ')' {
            depth = depth.saturating_sub(1);
            i += 1;
            continue;
        }
        if depth == 0 {
            out.push(c);
        }
        i += 1;
    }
    out
}

const RESULT_TOKENS: [&str; 5] = ["1-0", "0-1", "1/2-1/2", "1/2", "*"];

/// Parse a PGN movetext (headers ignored) into a played [`Game`].
/// SAN tokens are matched against generated SAN for every legal move, so
/// an invalid game fails loudly instead of being silently skipped.
pub fn game_from_pgn(text: &str) -> Result<Game, String> {
    // Drop header lines such as [Event "..."].
    let body_lines: Vec<&str> = text
        .lines()
        .filter(|line| !line.trim_start().starts_with('['))
        .collect();
    let cleaned = plain_movetext(&body_lines.join("\n"));

    let mut game = Game::new();
    for raw_token in cleaned.split_whitespace() {
        if RESULT_TOKENS.contains(&raw_token) {
            break;
        }
        // Strip a NAG like $1.
        if raw_token.starts_with('$') {
            continue;
        }
        // Strip move numbers: "1.", "1...", "12.e4" -> "e4".
        let mut token = raw_token;
        if token.chars().next().is_some_and(|c| c.is_ascii_digit()) {
            if let Some(dot) = token.rfind('.') {
                let rest = &token[dot + 1..];
                if rest.is_empty() {
                    continue;
                }
                token = rest;
            } else {
                continue;
            }
        }
        let wanted = strip_annotation(token);
        if wanted.is_empty() {
            continue;
        }

        let legal = game.legal_moves();
        let matching: Vec<Move> = legal
            .iter()
            .copied()
            .filter(|mv| strip_annotation(&to_san(&game.position, *mv)) == wanted)
            .collect();
        let mv = match matching.len() {
            1 => matching[0],
            0 => {
                return Err(format!(
                    "PGN move '{}' is not legal in position {}",
                    token,
                    game.position.to_fen()
                ))
            }
            _ => return Err(format!("PGN move '{}' is ambiguous", token)),
        };
        game.apply(mv)?;
    }
    Ok(game)
}

/// SAN list for the moves played in `game`, in order.
pub fn move_sans(game: &Game) -> Vec<String> {
    // Rebuild by replaying from the start position would lose FEN-loaded
    // games; instead, walk the stored history is not kept, so callers that
    // need SAN should use [`to_san`] per move. This helper replays from the
    // standard start position and is intended for PGN-loaded games.
    let mut replay = Game::new();
    let mut sans = Vec::new();
    for mv in game.moves_played() {
        sans.push(to_san(&replay.position, *mv));
        if replay.apply(*mv).is_err() {
            break;
        }
    }
    sans
}

/// Whose turn helper re-exported for shading in UI bindings.
pub fn side_to_move(pos: &Position) -> Color {
    pos.turn
}
