use chess_core::moves::{perft, GameStatus, Move};
use chess_core::san::{game_from_pgn, move_sans, to_san};
use chess_core::{square_index, Color, Game, PieceKind, Position, START_FEN};

fn play(game: &mut Game, from: &str, to: &str) {
    play_promotion(game, from, to, None);
}

fn play_promotion(game: &mut Game, from: &str, to: &str, promotion: Option<PieceKind>) {
    let from_idx = square_index(from).unwrap();
    let to_idx = square_index(to).unwrap();
    let mv = Move {
        from: from_idx,
        to: to_idx,
        promotion,
    };
    game.apply(mv)
        .unwrap_or_else(|e| panic!("expected {} to be legal: {}", mv.uci(), e));
}

#[test]
fn start_position_has_twenty_legal_moves_and_perft_400() {
    let pos = Position::start();
    assert_eq!(chess_core::moves::legal_moves(&pos).len(), 20);
    assert_eq!(perft(&pos, 2), 400);
}

#[test]
fn perft_three_from_start_is_8902() {
    assert_eq!(perft(&Position::start(), 3), 8902);
}

#[test]
fn illegal_move_is_rejected_without_changing_position() {
    let mut game = Game::new();
    let before = game.to_fen();
    let result = game.apply(Move::new(
        square_index("e2").unwrap(),
        square_index("e5").unwrap(),
    ));
    assert!(result.is_err());
    assert_eq!(game.to_fen(), before);
    assert_eq!(game.moves_played().len(), 0);
}

#[test]
fn castling_moves_king_and_rook_and_clears_rights() {
    let mut game =
        Game::from_fen("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1").unwrap();
    play(&mut game, "e1", "g1");
    let pos = &game.position;
    assert_eq!(pos.board[square_index("g1").unwrap()].unwrap().kind, PieceKind::King);
    assert_eq!(pos.board[square_index("f1").unwrap()].unwrap().kind, PieceKind::Rook);
    assert_eq!(game.to_fen(), "r3k2r/8/8/8/8/8/8/R4RK1 b kq - 1 1");
}

#[test]
fn en_passant_capture_removes_the_passed_pawn() {
    let mut game = Game::new();
    play(&mut game, "e2", "e4");
    play(&mut game, "a7", "a6");
    play(&mut game, "e4", "e5");
    play(&mut game, "d7", "d5");
    play(&mut game, "e5", "d6");
    let pos = &game.position;
    assert_eq!(pos.board[square_index("d6").unwrap()].unwrap().kind, PieceKind::Pawn);
    assert_eq!(pos.board[square_index("d6").unwrap()].unwrap().color, Color::White);
    assert!(pos.board[square_index("d5").unwrap()].is_none());
}

#[test]
fn promotion_offers_all_four_pieces_including_underpromotion() {
    let game = Game::from_fen("8/P7/8/8/8/8/k6K/8 w - - 0 1").unwrap();
    let from_a7 = game.legal_moves_from(square_index("a7").unwrap());
    assert_eq!(from_a7.len(), 4);
    let kinds: Vec<PieceKind> = from_a7.iter().filter_map(|m| m.promotion).collect();
    assert!(kinds.contains(&PieceKind::Queen));
    assert!(kinds.contains(&PieceKind::Knight));

    let mut game = game;
    play_promotion(&mut game, "a7", "a8", Some(PieceKind::Knight));
    assert_eq!(
        game.position.board[square_index("a8").unwrap()].unwrap().kind,
        PieceKind::Knight
    );
}

#[test]
fn fools_mate_is_checkmate_for_black() {
    let game = game_from_pgn("1. f3 e5 2. g4 Qh4# 0-1").unwrap();
    assert_eq!(
        game.status(),
        GameStatus::Checkmate {
            winner: Color::Black
        }
    );
    assert_eq!(game.status().pgn_result(), "0-1");
}

#[test]
fn stalemate_is_detected() {
    let game = Game::from_fen("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").unwrap();
    assert_eq!(game.status(), GameStatus::Stalemate);
}

#[test]
fn insufficient_material_and_fifty_move_draws_are_detected() {
    let bare_kings = Game::from_fen("8/8/4k3/8/8/3K4/8/8 w - - 0 1").unwrap();
    assert_eq!(bare_kings.status(), GameStatus::DrawInsufficientMaterial);

    let fifty = Game::from_fen("4k3/8/8/8/8/8/8/R3K3 w - - 100 51").unwrap();
    assert_eq!(fifty.status(), GameStatus::DrawFiftyMove);
}

#[test]
fn threefold_repetition_is_detected_and_undo_reverses_it() {
    let mut game = Game::new();
    for _ in 0..2 {
        play(&mut game, "g1", "f3");
        play(&mut game, "g8", "f6");
        play(&mut game, "f3", "g1");
        play(&mut game, "f6", "g8");
    }
    assert_eq!(game.status(), GameStatus::DrawThreefoldRepetition);
    assert!(game.undo());
    assert_eq!(game.status(), GameStatus::Ongoing);
}

#[test]
fn fen_round_trips() {
    assert_eq!(Position::from_fen(START_FEN).unwrap().to_fen(), START_FEN);
    let fen = "r3k2r/pp1bppbp/2n2np1/8/3NP3/2N1BP2/PPP3PP/R2QKB1R w KQkq - 4 8";
    assert_eq!(Position::from_fen(fen).unwrap().to_fen(), fen);
}

#[test]
fn fen_rejects_missing_kings_and_bad_rows() {
    assert!(Position::from_fen("8/8/8/8/8/8/8/8 w - - 0 1").is_err());
    assert!(Position::from_fen("8/8/8/8/8/8/8 w - - 0 1").is_err());
}

#[test]
fn san_disambiguation_uses_file_letter() {
    let pos = Position::from_fen("4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1").unwrap();
    let from_b1 = Move::new(square_index("b1").unwrap(), square_index("d2").unwrap());
    let from_f3 = Move::new(square_index("f3").unwrap(), square_index("d2").unwrap());
    assert_eq!(to_san(&pos, from_b1), "Nbd2");
    assert_eq!(to_san(&pos, from_f3), "Nfd2");
}

#[test]
fn pgn_parsing_plays_the_italian_game() {
    let game = game_from_pgn("1. e4 e5 2. Nf3 Nc6 3. Bc4 *").unwrap();
    assert_eq!(move_sans(&game), vec!["e4", "e5", "Nf3", "Nc6", "Bc4"]);
    assert_eq!(
        game.to_fen(),
        "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"
    );
}

#[test]
fn pgn_parsing_rejects_an_illegal_move() {
    assert!(game_from_pgn("1. e4 e5 2. Qh5 Ke7 3. Bc4 Nf6 4. Qxf7# *").is_err() == false);
    assert!(game_from_pgn("1. e5").is_err());
}

#[test]
fn uci_text_round_trips() {
    let mv = Move::from_uci("e7e8n").unwrap();
    assert_eq!(mv.uci(), "e7e8n");
    assert_eq!(mv.promotion, Some(PieceKind::Knight));
    assert!(Move::from_uci("z9z9").is_err());
}
