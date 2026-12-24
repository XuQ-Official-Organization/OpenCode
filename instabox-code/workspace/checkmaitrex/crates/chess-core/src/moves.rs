use std::collections::HashMap;

use crate::{
    file_of, idx, rank_of, square_name, Color, Piece, PieceKind, Position,
    CASTLE_BLACK_KINGSIDE, CASTLE_BLACK_QUEENSIDE, CASTLE_WHITE_KINGSIDE,
    CASTLE_WHITE_QUEENSIDE,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Move {
    pub from: usize,
    pub to: usize,
    pub promotion: Option<PieceKind>,
}

impl Move {
    pub fn new(from: usize, to: usize) -> Move {
        Move {
            from,
            to,
            promotion: None,
        }
    }

    /// UCI-style text form, e.g. `e2e4` or `e7e8q`.
    pub fn uci(&self) -> String {
        let mut text = format!("{}{}", square_name(self.from), square_name(self.to));
        if let Some(kind) = self.promotion {
            text.push(kind.letter().to_ascii_lowercase());
        }
        text
    }

    pub fn from_uci(text: &str) -> Result<Move, String> {
        let text = text.trim();
        if text.len() != 4 && text.len() != 5 {
            return Err(format!("invalid move '{}'", text));
        }
        let from = crate::square_index(&text[0..2])
            .ok_or_else(|| format!("invalid move '{}'", text))?;
        let to = crate::square_index(&text[2..4])
            .ok_or_else(|| format!("invalid move '{}'", text))?;
        let promotion = if text.len() == 5 {
            Some(
                PieceKind::from_letter(text.chars().nth(4).unwrap())
                    .filter(|k| *k != PieceKind::Pawn && *k != PieceKind::King)
                    .ok_or_else(|| format!("invalid promotion in '{}'", text))?,
            )
        } else {
            None
        };
        Ok(Move {
            from,
            to,
            promotion,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GameStatus {
    Ongoing,
    Checkmate { winner: Color },
    Stalemate,
    DrawFiftyMove,
    DrawThreefoldRepetition,
    DrawInsufficientMaterial,
}

impl GameStatus {
    pub fn is_game_over(&self) -> bool {
        !matches!(self, GameStatus::Ongoing)
    }

    /// PGN result string for this status.
    pub fn pgn_result(&self) -> &'static str {
        match self {
            GameStatus::Ongoing => "*",
            GameStatus::Checkmate {
                winner: Color::White,
            } => "1-0",
            GameStatus::Checkmate {
                winner: Color::Black,
            } => "0-1",
            _ => "1/2-1/2",
        }
    }
}

const KNIGHT_OFFSETS: [(isize, isize); 8] = [
    (1, 2),
    (2, 1),
    (2, -1),
    (1, -2),
    (-1, -2),
    (-2, -1),
    (-2, 1),
    (-1, 2),
];
const KING_OFFSETS: [(isize, isize); 8] = [
    (1, 0),
    (1, 1),
    (0, 1),
    (-1, 1),
    (-1, 0),
    (-1, -1),
    (0, -1),
    (1, -1),
];
const BISHOP_DIRS: [(isize, isize); 4] = [(1, 1), (1, -1), (-1, 1), (-1, -1)];
const ROOK_DIRS: [(isize, isize); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];

fn on_board(file: isize, rank: isize) -> Option<usize> {
    if (0..8).contains(&file) && (0..8).contains(&rank) {
        Some(idx(file as usize, rank as usize))
    } else {
        None
    }
}

pub fn is_square_attacked(pos: &Position, square: usize, by: Color) -> bool {
    let file = file_of(square) as isize;
    let rank = rank_of(square) as isize;

    // Pawns: a white pawn attacks from one rank below the target.
    let pawn_rank = if by.moves_up() { rank - 1 } else { rank + 1 };
    for df in [-1isize, 1] {
        if let Some(sq) = on_board(file + df, pawn_rank) {
            if let Some(p) = pos.board[sq] {
                if p.color == by && p.kind == PieceKind::Pawn {
                    return true;
                }
            }
        }
    }

    for (df, dr) in KNIGHT_OFFSETS {
        if let Some(sq) = on_board(file + df, rank + dr) {
            if let Some(p) = pos.board[sq] {
                if p.color == by && p.kind == PieceKind::Knight {
                    return true;
                }
            }
        }
    }

    for (df, dr) in KING_OFFSETS {
        if let Some(sq) = on_board(file + df, rank + dr) {
            if let Some(p) = pos.board[sq] {
                if p.color == by && p.kind == PieceKind::King {
                    return true;
                }
            }
        }
    }

    let ray_attacked = |dirs: &[(isize, isize)], kinds: &[PieceKind]| -> bool {
        for &(df, dr) in dirs {
            let mut f = file + df;
            let mut r = rank + dr;
            while let Some(sq) = on_board(f, r) {
                if let Some(p) = pos.board[sq] {
                    if p.color == by && kinds.contains(&p.kind) {
                        return true;
                    }
                    break;
                }
                f += df;
                r += dr;
            }
        }
        false
    };

    ray_attacked(
        &BISHOP_DIRS,
        &[PieceKind::Bishop, PieceKind::Queen],
    ) || ray_attacked(&ROOK_DIRS, &[PieceKind::Rook, PieceKind::Queen])
}

pub fn in_check(pos: &Position, color: Color) -> bool {
    match pos.king_square(color) {
        Some(king_sq) => is_square_attacked(pos, king_sq, color.opponent()),
        None => false,
    }
}

fn castling_moves(pos: &Position, moves: &mut Vec<Move>) {
    let (home_rank, kingside_flag, queenside_flag) = match pos.turn {
        Color::White => (0usize, CASTLE_WHITE_KINGSIDE, CASTLE_WHITE_QUEENSIDE),
        Color::Black => (7usize, CASTLE_BLACK_KINGSIDE, CASTLE_BLACK_QUEENSIDE),
    };
    let king_sq = idx(4, home_rank);
    if pos.board[king_sq] != Some(Piece {
        color: pos.turn,
        kind: PieceKind::King,
    }) {
        return;
    }
    let enemy = pos.turn.opponent();
    if in_check(pos, pos.turn) {
        return;
    }

    let mut try_castle = |rook_file: usize, king_to_file: usize, pass_files: &[usize], flag: u8| {
        if pos.castling & flag == 0 {
            return;
        }
        if pos.board[idx(rook_file, home_rank)] != Some(Piece {
            color: pos.turn,
            kind: PieceKind::Rook,
        }) {
            return;
        }
        let empty_between = |from: usize, to: usize| -> bool {
            let (lo, hi) = if from < to { (from, to) } else { (to, from) };
            ((lo + 1)..hi).all(|f| pos.board[idx(f, home_rank)].is_none())
                || (lo == hi)
        };
        if !empty_between(4, rook_file) {
            return;
        }
        for &f in pass_files {
            let sq = idx(f, home_rank);
            if pos.board[sq].is_some() && f != 4 {
                return;
            }
            if is_square_attacked(pos, sq, enemy) {
                return;
            }
        }
        let _ = king_to_file;
        moves.push(Move::new(king_sq, idx(if rook_file == 7 { 6 } else { 2 }, home_rank)));
    };

    try_castle(7, 6, &[5, 6], kingside_flag);
    try_castle(0, 2, &[3, 2, 1], queenside_flag);
}

fn pseudo_moves(pos: &Position) -> Vec<Move> {
    let mut moves = Vec::with_capacity(64);
    let turn = pos.turn;

    for square in 0..64 {
        let piece = match pos.board[square] {
            Some(p) if p.color == turn => p,
            _ => continue,
        };
        let file = file_of(square) as isize;
        let rank = rank_of(square) as isize;

        match piece.kind {
            PieceKind::Pawn => {
                let dir: isize = if turn.moves_up() { 1 } else { -1 };
                let start_rank: isize = if turn.moves_up() { 1 } else { 6 };
                let promo_rank: isize = if turn.moves_up() { 7 } else { 0 };
                let push_move = |moves: &mut Vec<Move>, to: usize, to_rank: isize| {
                    if to_rank == promo_rank {
                        for kind in [
                            PieceKind::Queen,
                            PieceKind::Rook,
                            PieceKind::Bishop,
                            PieceKind::Knight,
                        ] {
                            moves.push(Move {
                                from: square,
                                to,
                                promotion: Some(kind),
                            });
                        }
                    } else {
                        moves.push(Move::new(square, to));
                    }
                };

                if let Some(one) = on_board(file, rank + dir) {
                    if pos.board[one].is_none() {
                        push_move(&mut moves, one, rank + dir);
                        let two_rank = rank + 2 * dir;
                        if rank == start_rank {
                            if let Some(two) = on_board(file, two_rank) {
                                if pos.board[two].is_none() {
                                    moves.push(Move::new(square, two));
                                }
                            }
                        }
                    }
                }
                for df in [-1isize, 1] {
                    if let Some(to) = on_board(file + df, rank + dir) {
                        let is_capture = matches!(pos.board[to], Some(p) if p.color != turn);
                        let is_en_passant = pos.en_passant_square == Some(to);
                        if is_capture || is_en_passant {
                            push_move(&mut moves, to, rank + dir);
                        }
                    }
                }
            }
            PieceKind::Knight | PieceKind::King => {
                let offsets = if piece.kind == PieceKind::Knight {
                    &KNIGHT_OFFSETS
                } else {
                    &KING_OFFSETS
                };
                for &(df, dr) in offsets.iter() {
                    if let Some(to) = on_board(file + df, rank + dr) {
                        let blocked =
                            matches!(pos.board[to], Some(p) if p.color == turn);
                        if !blocked {
                            moves.push(Move::new(square, to));
                        }
                    }
                }
                if piece.kind == PieceKind::King {
                    castling_moves(pos, &mut moves);
                }
            }
            PieceKind::Bishop | PieceKind::Rook | PieceKind::Queen => {
                let mut dirs: Vec<(isize, isize)> = Vec::new();
                if piece.kind != PieceKind::Rook {
                    dirs.extend(BISHOP_DIRS);
                }
                if piece.kind != PieceKind::Bishop {
                    dirs.extend(ROOK_DIRS);
                }
                for (df, dr) in dirs {
                    let mut f = file + df;
                    let mut r = rank + dr;
                    while let Some(to) = on_board(f, r) {
                        match pos.board[to] {
                            None => moves.push(Move::new(square, to)),
                            Some(p) => {
                                if p.color != turn {
                                    moves.push(Move::new(square, to));
                                }
                                break;
                            }
                        }
                        f += df;
                        r += dr;
                    }
                }
            }
        }
    }
    moves
}

/// Apply a move assumed to be pseudo-legal. Used for legality filtering
/// and after [`Game::apply`] has validated the move.
pub fn apply_unchecked(pos: &mut Position, mv: Move) {
    let piece = pos.board[mv.from].expect("move origin must hold a piece");
    let captured = pos.board[mv.to];

    // En-passant capture removes the pawn beside the mover.
    let is_en_passant = piece.kind == PieceKind::Pawn
        && pos.en_passant_square == Some(mv.to)
        && captured.is_none()
        && file_of(mv.from) != file_of(mv.to);
    if is_en_passant {
        let victim_sq = idx(file_of(mv.to), rank_of(mv.from));
        pos.board[victim_sq] = None;
    }

    let is_capture = captured.is_some() || is_en_passant;

    // Castling rights: king move, rook move, rook captured on home square.
    match piece.kind {
        PieceKind::King => match piece.color {
            Color::White => {
                pos.castling &= !(CASTLE_WHITE_KINGSIDE | CASTLE_WHITE_QUEENSIDE)
            }
            Color::Black => {
                pos.castling &= !(CASTLE_BLACK_KINGSIDE | CASTLE_BLACK_QUEENSIDE)
            }
        },
        PieceKind::Rook => match mv.from {
            0 => pos.castling &= !CASTLE_WHITE_QUEENSIDE,
            7 => pos.castling &= !CASTLE_WHITE_KINGSIDE,
            56 => pos.castling &= !CASTLE_BLACK_QUEENSIDE,
            63 => pos.castling &= !CASTLE_BLACK_KINGSIDE,
            _ => {}
        },
        _ => {}
    }
    if let Some(victim) = captured {
        if victim.kind == PieceKind::Rook {
            match mv.to {
                0 => pos.castling &= !CASTLE_WHITE_QUEENSIDE,
                7 => pos.castling &= !CASTLE_WHITE_KINGSIDE,
                56 => pos.castling &= !CASTLE_BLACK_QUEENSIDE,
                63 => pos.castling &= !CASTLE_BLACK_KINGSIDE,
                _ => {}
            }
        }
    }

    pos.board[mv.from] = None;
    pos.board[mv.to] = Some(match mv.promotion {
        Some(kind) => Piece {
            color: piece.color,
            kind,
        },
        None => piece,
    });

    // Castling rook hop.
    if piece.kind == PieceKind::King && (file_of(mv.from) as isize - file_of(mv.to) as isize).abs() == 2 {
        let rank = rank_of(mv.from);
        let (rook_from, rook_to) = if file_of(mv.to) == 6 {
            (idx(7, rank), idx(5, rank))
        } else {
            (idx(0, rank), idx(3, rank))
        };
        pos.board[rook_to] = pos.board[rook_from];
        pos.board[rook_from] = None;
    }

    // En-passant target square exists only after a double push.
    pos.en_passant_square = None;
    if piece.kind == PieceKind::Pawn
        && (rank_of(mv.to) as isize - rank_of(mv.from) as isize).abs() == 2
    {
        pos.en_passant_square = Some((mv.from + mv.to) / 2);
    }

    if piece.kind == PieceKind::Pawn || is_capture {
        pos.halfmove_clock = 0;
    } else {
        pos.halfmove_clock += 1;
    }
    if piece.color == Color::Black {
        pos.fullmove_number += 1;
    }
    pos.turn = piece.color.opponent();
}

pub fn legal_moves(pos: &Position) -> Vec<Move> {
    pseudo_moves(pos)
        .into_iter()
        .filter(|&mv| {
            let mut child = pos.clone();
            apply_unchecked(&mut child, mv);
            !in_check(&child, pos.turn)
        })
        .collect()
}

pub fn legal_moves_from(pos: &Position, from: usize) -> Vec<Move> {
    legal_moves(pos)
        .into_iter()
        .filter(|m| m.from == from)
        .collect()
}

pub fn has_insufficient_material(pos: &Position) -> bool {
    let mut minors: Vec<(Color, PieceKind, usize)> = Vec::new();
    for square in 0..64 {
        if let Some(p) = pos.board[square] {
            match p.kind {
                PieceKind::Pawn | PieceKind::Rook | PieceKind::Queen => return false,
                PieceKind::King => {}
                kind => minors.push((p.color, kind, square)),
            }
        }
    }
    match minors.len() {
        0 | 1 => true,
        2 => {
            // K+B vs K+B with bishops on the same color is a dead draw.
            let (c1, k1, s1) = minors[0];
            let (c2, k2, s2) = minors[1];
            c1 != c2
                && k1 == PieceKind::Bishop
                && k2 == PieceKind::Bishop
                && (file_of(s1) + rank_of(s1)) % 2 == (file_of(s2) + rank_of(s2)) % 2
        }
        _ => false,
    }
}

/// A played game with repetition tracking and undo.
#[derive(Debug, Clone)]
pub struct Game {
    pub position: Position,
    history: Vec<Position>,
    hash_counts: HashMap<u64, u32>,
    moves: Vec<Move>,
}

impl Game {
    pub fn new() -> Game {
        Game::from_position(Position::start())
    }

    pub fn from_position(position: Position) -> Game {
        let mut hash_counts = HashMap::new();
        *hash_counts.entry(position.position_hash()).or_insert(0) += 1;
        Game {
            position,
            history: Vec::new(),
            hash_counts,
            moves: Vec::new(),
        }
    }

    pub fn from_fen(fen: &str) -> Result<Game, String> {
        Ok(Game::from_position(Position::from_fen(fen)?))
    }

    pub fn to_fen(&self) -> String {
        self.position.to_fen()
    }

    pub fn legal_moves(&self) -> Vec<Move> {
        legal_moves(&self.position)
    }

    pub fn legal_moves_from(&self, from: usize) -> Vec<Move> {
        legal_moves_from(&self.position, from)
    }

    pub fn moves_played(&self) -> &[Move] {
        &self.moves
    }

    pub fn status(&self) -> GameStatus {
        let pos = &self.position;
        if has_insufficient_material(pos) {
            return GameStatus::DrawInsufficientMaterial;
        }
        if pos.halfmove_clock >= 100 {
            return GameStatus::DrawFiftyMove;
        }
        if self
            .hash_counts
            .get(&pos.position_hash())
            .copied()
            .unwrap_or(0)
            >= 3
        {
            return GameStatus::DrawThreefoldRepetition;
        }
        if legal_moves(pos).is_empty() {
            if in_check(pos, pos.turn) {
                return GameStatus::Checkmate {
                    winner: pos.turn.opponent(),
                };
            }
            return GameStatus::Stalemate;
        }
        GameStatus::Ongoing
    }

    /// Validate and play a move. Illegal moves are rejected unchanged.
    pub fn apply(&mut self, mv: Move) -> Result<(), String> {
        if !self.legal_moves().contains(&mv) {
            return Err(format!("illegal move {}", mv.uci()));
        }
        self.history.push(self.position.clone());
        apply_unchecked(&mut self.position, mv);
        self.moves.push(mv);
        *self
            .hash_counts
            .entry(self.position.position_hash())
            .or_insert(0) += 1;
        Ok(())
    }

    pub fn undo(&mut self) -> bool {
        let previous = match self.history.pop() {
            Some(p) => p,
            None => return false,
        };
        let current_hash = self.position.position_hash();
        if let Some(count) = self.hash_counts.get_mut(&current_hash) {
            *count -= 1;
            if *count == 0 {
                self.hash_counts.remove(&current_hash);
            }
        }
        self.moves.pop();
        self.position = previous;
        true
    }
}

impl Default for Game {
    fn default() -> Game {
        Game::new()
    }
}

/// Count leaf nodes at `depth` (perft) — used as a strong legality test.
pub fn perft(pos: &Position, depth: u32) -> u64 {
    if depth == 0 {
        return 1;
    }
    let moves = legal_moves(pos);
    if depth == 1 {
        return moves.len() as u64;
    }
    let mut nodes = 0u64;
    for mv in moves {
        let mut child = pos.clone();
        apply_unchecked(&mut child, mv);
        nodes += perft(&child, depth - 1);
    }
    nodes
}
