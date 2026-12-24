import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'
import ChessBoard from '../../../shared/components/chess/ChessBoard'
import { OPENINGS } from '../../../shared/data/openings'
import { createGame } from '../../../shared/chess/engine'
import LiquidGlassSurface from '../../../shared/components/glass/LiquidGlassSurface'
import '../styles/OpeningsPage.css'

function positionAfter(moves: string[], step: number) {
  const game = createGame()
  for (const san of moves.slice(0, step)) {
    game.move(san)
  }
  return game
}

function OpeningsPage() {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(OPENINGS[0].id)
  const [step, setStep] = useState(0)

  const filtered = OPENINGS.filter((o) => {
    const q = query.toLowerCase()
    return (
      o.name.toLowerCase().includes(q) ||
      o.eco.toLowerCase().includes(q) ||
      o.moves.join(' ').toLowerCase().includes(q)
    )
  })

  const selected =
    OPENINGS.find((o) => o.id === selectedId) ?? OPENINGS[0]
  const game = useMemo(
    () => positionAfter(selected.moves, step),
    [selected, step],
  )

  const selectOpening = (id: string) => {
    setSelectedId(id)
    setStep(0)
  }

  return (
    <main className="cx-openings-page">
      <header className="cx-openings-header">
        <button
          type="button"
          className="glass-button"
          onClick={() => navigate('/learn')}
          aria-label="Back to Learn"
        >
          <ArrowLeft size={17} /> Learn
        </button>
        <h1>Opening Explorer</h1>
        <span style={{ width: 92 }} />
      </header>

      <div className="cx-openings-layout">
        <section className="glass-panel cx-openings-list" aria-label="Openings">
          <input
            className="glass-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, ECO, or moves…"
            aria-label="Search openings"
          />
          {filtered.length === 0 && (
            <p style={{ color: 'var(--cx-muted)', fontSize: 13 }}>
              No openings match your search.
            </p>
          )}
          {filtered.map((opening) => (
            <button
              key={opening.id}
              type="button"
              className={`cx-opening-item${opening.id === selected.id ? ' is-active' : ''}`}
              onClick={() => selectOpening(opening.id)}
            >
              <span className="cx-opening-item-name">{opening.name}</span>
              <span className="cx-opening-eco">{opening.eco}</span>
            </button>
          ))}
        </section>

        <LiquidGlassSurface preset="card" className="cx-openings-detail" role="region" aria-label="Opening details">
          <span className="cx-opening-eco">{selected.eco}</span>
          <h2>{selected.name}</h2>
          <p>{selected.description}</p>

          <div className="cx-openings-board">
            <ChessBoard
              game={game}
              orientation="w"
              selectedSquare={null}
              legalTargets={[]}
              lastMove={(() => {
                const moves = game.history({ verbose: true })
                const last = moves[moves.length - 1]
                return last ? { from: last.from, to: last.to } : null
              })()}
              interactive={false}
              onSquareClick={() => {}}
              onDropMove={() => {}}
            />
          </div>

          <div className="cx-openings-sequence" aria-label="Opening moves">
            {selected.moves.map((san, i) => (
              <button
                key={i}
                type="button"
                className={`cx-opening-move-chip${step === i + 1 ? ' is-active' : ''}`}
                onClick={() => setStep(i + 1)}
              >
                {i % 2 === 0 ? `${i / 2 + 1}. ` : ''}
                {san}
              </button>
            ))}
          </div>

          <ul>
            {selected.ideas.map((idea) => (
              <li key={idea}>{idea}</li>
            ))}
          </ul>

          <div className="cx-openings-controls">
            <button
              type="button"
              className="glass-button"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
            >
              <ChevronLeft size={16} /> Previous
            </button>
            <button
              type="button"
              className="glass-button"
              disabled={step >= selected.moves.length}
              onClick={() =>
                setStep((s) => Math.min(selected.moves.length, s + 1))
              }
            >
              Next <ChevronRight size={16} />
            </button>
            <button
              type="button"
              className="glass-button glass-button-primary"
              onClick={() =>
                navigate(
                  `/analysis?fen=${encodeURIComponent(game.fen())}`,
                )
              }
            >
              Open in Analysis
            </button>
          </div>
          <p style={{ color: 'var(--cx-muted)', fontSize: 12 }}>
            Step {step} of {selected.moves.length}. No popularity statistics
            are shown — only the move sequence and description.
          </p>
        </LiquidGlassSurface>
      </div>
    </main>
  )
}

export default OpeningsPage
