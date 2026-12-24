//! CheckmaîtréX chess rules core.
//!
//! A small, dependency-free legal-move chess engine used by the TypeScript
//! frontend (through the WASM bindings crate) and verified against known
//! positions in the test-suite. It implements full standard move legality:
//! castling, en passant, promotion, check/checkmate/stalemate detection and
//! the fifty-move, threefold-repetition and insufficient-material draws.

pub mod moves;
pub mod san;

pub use moves::{Game, GameStatus, Move};

use std::fmt;

pub const START_FEN: &str =
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

pub const CASTLE_WHITE_KINGSIDE: u8 = 1;
pub const CASTLE_WHITE_QUEENSIDE: u8 = 2;
pub const CASTLE_BLACK_KINGSIDE: u8 = 4;
pub const CASTLE_BLACK_QUEENSIDE: u8 = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Color {
    White,
    Black,
}

impl Color {
    pub fn opponent(self) -> Color {
        match self {
            Color::White => Color::Black,
            Color::Black => Color::White,
        }
    }

    pub fn moves_up(self) -> bool {
        matches!(self, Color::White)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum PieceKind {
    Pawn,
    Knight,
    Bishop,
    Rook,
    Queen,
    King,
}

impl PieceKind {
    pub fn letter(self) -> char {
        match self {
            PieceKind::Pawn => 'P',
            PieceKind::Knight => 'N',
            PieceKind::Bishop => 'B',
            PieceKind::Rook => 'R',
            PieceKind::Queen => 'Q',
            PieceKind::King => 'K',
        }
    }

    pub fn from_letter(ch: char) -> Option<PieceKind> {
        match ch.to_ascii_uppercase() {
            'P' => Some(PieceKind::Pawn),
            'N' => Some(PieceKind::Knight),
            'B' => Some(PieceKind::Bishop),
            'R' => Some(PieceKind::Rook),
            'Q' => Some(PieceKind::Queen),
            'K' => Some(PieceKind::King),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct Piece {
    pub color: Color,
    pub kind: PieceKind,
}

impl Piece {
    fn fen_char(self) -> char {
        match self.color {
            Color::White => self.kind.letter(),
            Color::Black => self.kind.letter().to_ascii_lowercase(),
        }
    }
}

/// Board index helpers. Index 0 is a1, 63 is h8: `rank * 8 + file`.
pub fn idx(file: usize, rank: usize) -> usize {
    rank * 8 + file
}

pub fn file_of(square: usize) -> usize {
    square % 8
}

pub fn rank_of(square: usize) -> usize {
    square / 8
}

pub fn square_name(square: usize) -> String {
    let file = (b'a' + file_of(square) as u8) as char;
    let rank = (b'1' + rank_of(square) as u8) as char;
    format!("{}{}", file, rank)
}

pub fn square_index(name: &str) -> Option<usize> {
    let bytes = name.as_bytes();
    if bytes.len() != 2 {
        return None;
    }
    let file = bytes[0].wrapping_sub(b'a');
    let rank = bytes[1].wrapping_sub(b'1');
    if file > 7 || rank > 7 {
        return None;
    }
    Some(idx(file as usize, rank as usize))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Position {
    pub board: [Option<Piece>; 64],
    pub turn: Color,
    pub castling: u8,
    pub en_passant_square: Option<usize>,
    pub halfmove_clock: u32,
    pub fullmove_number: u32,
}

impl Position {
    pub fn start() -> Position {
        Position::from_fen(START_FEN).expect("start position must be valid")
    }

    pub fn from_fen(fen: &str) -> Result<Position, String> {
        let fields: Vec<&str> = fen.trim().split_whitespace().collect();
        if fields.len() != 6 {
            return Err(format!(
                "FEN must have 6 fields, found {}",
                fields.len()
            ));
        }

        let mut board: [Option<Piece>; 64] = [None; 64];
        let ranks: Vec<&str> = fields[0].split('/').collect();
        if ranks.len() != 8 {
            return Err("FEN placement must contain 8 ranks".to_string());
        }
        let mut kings = [0u32; 2];
        for (row, rank_text) in ranks.iter().enumerate() {
            let rank = 7 - row;
            let mut file = 0usize;
            for ch in rank_text.chars() {
                if ('1'..='8').contains(&ch) {
                    file += ch.to_digit(10).unwrap() as usize;
                } else if let Some(kind) = PieceKind::from_letter(ch) {
                    if file > 7 {
                        return Err("FEN rank overflows the board".to_string());
                    }
                    let color = if ch.is_ascii_uppercase() {
                        Color::White
                    } else {
                        Color::Black
                    };
                    if kind == PieceKind::King {
                        kings[match color {
                            Color::White => 0,
                            Color::Black => 1,
                        }] += 1;
                    }
                    board[idx(file, rank)] = Some(Piece { color, kind });
                    file += 1;
                } else {
                    return Err(format!("invalid FEN character '{}'", ch));
                }
            }
            if file != 8 {
                return Err("each FEN rank must sum to 8 squares".to_string());
            }
        }
        if kings != [1, 1] {
            return Err("FEN must contain exactly one king per side".to_string());
        }

        let turn = match fields[1] {
            "w" => Color::White,
            "b" => Color::Black,
            other => return Err(format!("invalid FEN side to move '{}'", other)),
        };

        let mut castling = 0u8;
        if fields[2] != "-" {
            for ch in fields[2].chars() {
                castling |= match ch {
                    'K' => CASTLE_WHITE_KINGSIDE,
                    'Q' => CASTLE_WHITE_QUEENSIDE,
                    'k' => CASTLE_BLACK_KINGSIDE,
                    'q' => CASTLE_BLACK_QUEENSIDE,
                    other => {
                        return Err(format!(
                            "invalid FEN castling character '{}'",
                            other
                        ))
                    }
                };
            }
        }

        let en_passant_square = if fields[3] == "-" {
            None
        } else {
            Some(
                square_index(fields[3])
                    .ok_or_else(|| "invalid FEN en-passant square".to_string())?,
            )
        };

        let halfmove_clock: u32 = fields[4]
            .parse()
            .map_err(|_| "invalid FEN halfmove clock".to_string())?;
        let fullmove_number: u32 = fields[5]
            .parse()
            .map_err(|_| "invalid FEN fullmove number".to_string())?;
        if fullmove_number == 0 {
            return Err("FEN fullmove number must be at least 1".to_string());
        }

        Ok(Position {
            board,
            turn,
            castling,
            en_passant_square,
            halfmove_clock,
            fullmove_number,
        })
    }

    pub fn to_fen(&self) -> String {
        let mut placement = String::new();
        for rank in (0..8).rev() {
            let mut empty = 0u32;
            for file in 0..8 {
                match self.board[idx(file, rank)] {
                    Some(piece) => {
                        if empty > 0 {
                            placement.push_str(&empty.to_string());
                            empty = 0;
                        }
                        placement.push(piece.fen_char());
                    }
                    None => empty += 1,
                }
            }
            if empty > 0 {
                placement.push_str(&empty.to_string());
            }
            if rank > 0 {
                placement.push('/');
            }
        }

        let turn = match self.turn {
            Color::White => "w",
            Color::Black => "b",
        };

        let mut castling = String::new();
        if self.castling & CASTLE_WHITE_KINGSIDE != 0 {
            castling.push('K');
        }
        if self.castling & CASTLE_WHITE_QUEENSIDE != 0 {
            castling.push('Q');
        }
        if self.castling & CASTLE_BLACK_KINGSIDE != 0 {
            castling.push('k');
        }
        if self.castling & CASTLE_BLACK_QUEENSIDE != 0 {
            castling.push('q');
        }
        if castling.is_empty() {
            castling.push('-');
        }

        let ep = match self.en_passant_square {
            Some(sq) => square_name(sq),
            None => "-".to_string(),
        };

        format!(
            "{} {} {} {} {} {}",
            placement, turn, castling, ep, self.halfmove_clock, self.fullmove_number
        )
    }

    /// Deterministic FNV-1a hash of the repetition-relevant position.
    pub fn position_hash(&self) -> u64 {
        let mut hash: u64 = 0xcbf29ce484222325;
        let mut mix = |byte: u64| {
            hash ^= byte;
            hash = hash.wrapping_mul(0x100000001b3);
        };
        for piece in self.board.iter() {
            let code = match piece {
                None => 0u64,
                Some(p) => {
                    let kind_code = match p.kind {
                        PieceKind::Pawn => 1,
                        PieceKind::Knight => 2,
                        PieceKind::Bishop => 3,
                        PieceKind::Rook => 4,
                        PieceKind::Queen => 5,
                        PieceKind::King => 6,
                    };
                    let color_code = match p.color {
                        Color::White => 0,
                        Color::Black => 6,
                    };
                    kind_code + color_code
                }
            };
            mix(code);
        }
        mix(match self.turn {
            Color::White => 1,
            Color::Black => 2,
        });
        mix(self.castling as u64);
        mix(self.en_passant_square.map(|s| s as u64 + 1).unwrap_or(0));
        hash
    }

    pub fn king_square(&self, color: Color) -> Option<usize> {
        self.board.iter().position(|piece| {
            matches!(piece, Some(p) if p.color == color && p.kind == PieceKind::King)
        })
    }
}

impl fmt::Display for Position {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.to_fen())
    }
}
