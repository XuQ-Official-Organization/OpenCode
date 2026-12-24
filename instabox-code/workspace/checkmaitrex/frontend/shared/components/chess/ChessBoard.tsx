import type { Chess, Color, Move, PieceSymbol } from 'chess.js'
import './ChessBoard.css'

export type BoardTheme = 'classic' | 'midnight' | 'forest'

type Props = {
  game: Chess
  orientation: Color
  selectedSquare: string | null
  legalTargets: Move[]
  lastMove: { from: string; to: string } | null
  interactive: boolean
  showCoordinates?: boolean
  boardTheme?: BoardTheme
  onSquareClick: (square: string) => void
  onDropMove: (from: string, to: string) => void
}

const GLYPHS: Record<Color, Record<PieceSymbol, string>> = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
}

const PIECE_NAMES: Record<PieceSymbol, string> = {
  k: 'king',
  q: 'queen',
  r: 'rook',
  b: 'bishop',
  n: 'knight',
  p: 'pawn',
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1']

function displayOrder(orientation: Color) {
  const files = orientation === 'w' ? FILES : [...FILES].reverse()
  const ranks = orientation === 'w' ? RANKS : [...RANKS].reverse()
  return { files, ranks }
}

function findKingSquare(game: Chess, color: Color): string | null {
  for (const row of game.board()) {
    for (const cell of row) {
      if (cell && cell.type === 'k' && cell.color === color) {
        return cell.square
      }
    }
  }
  return null
}

function ChessBoard({
  game,
  orientation,
  selectedSquare,
  legalTargets,
  lastMove,
  interactive,
  showCoordinates = true,
  boardTheme = 'classic',
  onSquareClick,
  onDropMove,
}: Props) {
  const { files, ranks } = displayOrder(orientation)
  const board = game.board()

  const pieceAt = (square: string) => {
    for (const row of board) {
      for (const cell of row) {
        if (cell && cell.square === square) return cell
      }
    }
    return null
  }

  const checkSquare = game.inCheck() ? findKingSquare(game, game.turn()) : null
  const targetBySquare = new Map<string, Move>(
    legalTargets.map((m) => [m.to, m]),
  )

  return (
    <div className="cx-board-frame glass-refract" data-board-theme={boardTheme}>
      <div className="cx-board-grid" aria-label="Chessboard">
        {ranks.map((rank, rowIndex) =>
          files.map((file, colIndex) => {
            const square = `${file}${rank}`
            const piece = pieceAt(square)
            const isLight = (FILES.indexOf(file) + Number(rank)) % 2 === 1
            const target = targetBySquare.get(square)
            const isCaptureTarget =
              target !== undefined &&
              (target.captured !== undefined || piece !== null)

            const classes = [
              'cx-board-square',
              isLight ? 'is-light' : 'is-dark',
              selectedSquare === square ? 'is-selected' : '',
              lastMove &&
              (lastMove.from === square || lastMove.to === square)
                ? 'is-last-move'
                : '',
              checkSquare === square ? 'is-check' : '',
            ]
              .filter(Boolean)
              .join(' ')

            const srLabel = piece
              ? `${square}, ${piece.color === 'w' ? 'white' : 'black'} ${PIECE_NAMES[piece.type]}`
              : square

            return (
              <button
                key={square}
                type="button"
                className={classes}
                data-square={square}
                onClick={() => onSquareClick(square)}
                onDragOver={(event) => {
                  if (interactive) event.preventDefault()
                }}
                onDrop={(event) => {
                  if (!interactive) return
                  event.preventDefault()
                  const from = event.dataTransfer.getData('text/plain')
                  if (from && from !== square) onDropMove(from, square)
                }}
              >
                {showCoordinates && colIndex === 0 && (
                  <span className="cx-board-coordinate is-rank">{rank}</span>
                )}
                {showCoordinates && rowIndex === ranks.length - 1 && (
                  <span className="cx-board-coordinate is-file">{file}</span>
                )}
                <span className="cx-board-sr-only">{srLabel}</span>
                {target !== undefined && !isCaptureTarget && (
                  <span className="cx-board-move-dot" aria-hidden="true" />
                )}
                {isCaptureTarget && (
                  <span className="cx-board-capture-ring" aria-hidden="true" />
                )}
                {piece && (
                  <span
                    className={`cx-board-piece is-${piece.color}`}
                    draggable={interactive}
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/plain', square)
                      event.dataTransfer.effectAllowed = 'move'
                      onSquareClick(square)
                    }}
                  >
                    {GLYPHS[piece.color][piece.type]}
                  </span>
                )}
              </button>
            )
          }),
        )}
      </div>
    </div>
  )
}

export default ChessBoard
