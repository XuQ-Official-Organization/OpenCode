import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Download, Play, Trash2 } from 'lucide-react'
import {
  repository,
  type StoredGame,
} from '../../../shared/data/repository'
import '../styles/OpeningsPage.css'

function loadGames(): StoredGame[] {
  return repository().games()
}

function movesPreview(pgn: string): string {
  return pgn.replace(/\s+/g, ' ').slice(0, 220)
}

function GameHistoryPage() {
  const navigate = useNavigate()
  const [games, setGames] = useState<StoredGame[]>(loadGames)

  const persist = (next: StoredGame[]) => {
    setGames(next)
    repository().replaceGames(next)
  }

  const removeGame = (id: string) => {
    if (!window.confirm('Delete this saved game from local history?')) return
    persist(games.filter((g) => g.id !== id))
  }

  const clearAll = () => {
    if (!window.confirm('Delete all locally saved games?')) return
    persist([])
  }

  const download = (game: StoredGame) => {
    const blob = new Blob([game.pgn], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `checkmaitrex-${game.id}.pgn`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <main className="cx-history-page">
      <header className="cx-openings-header">
        <button
          type="button"
          className="glass-button"
          onClick={() => navigate('/')}
          aria-label="Back to Home"
        >
          <ArrowLeft size={17} /> Home
        </button>
        <h1>Game History</h1>
        <span style={{ width: 92 }} />
      </header>

      <p style={{ color: 'var(--cx-muted)' }}>
        Games finished on this device are saved locally in your browser.
        Nothing here is uploaded or shared.
      </p>

      {games.length === 0 ? (
        <section className="glass-panel cx-history-card">
          <h2>No saved games yet</h2>
          <p>
            Finish a local or computer game and it will appear here with PGN
            export and replay.
          </p>
          <button
            type="button"
            className="glass-button glass-button-primary"
            onClick={() => navigate('/play/local')}
          >
            <Play size={16} /> Play a game
          </button>
        </section>
      ) : (
        <>
          <div style={{ marginBottom: 12 }}>
            <button type="button" className="glass-button" onClick={clearAll}>
              <Trash2 size={15} /> Clear all local games
            </button>
          </div>
          {games.map((game) => (
            <article key={game.id} className="glass-panel cx-history-card">
              <div className="cx-history-card-row">
                <span className="cx-history-result">{game.result}</span>
                <strong>{game.reason}</strong>
                <span style={{ color: 'var(--cx-muted)', fontSize: 12 }}>
                  {game.mode} ·{' '}
                  {new Date(game.playedAt).toLocaleString()}
                </span>
              </div>
              <p className="cx-history-moves">{movesPreview(game.pgn)}</p>
              <div className="cx-history-actions">
                <button
                  type="button"
                  className="glass-button glass-button-primary"
                  onClick={() =>
                    navigate(
                      `/analysis?pgn=${encodeURIComponent(game.pgn)}`,
                    )
                  }
                >
                  <Play size={15} /> Replay in Analysis
                </button>
                <button
                  type="button"
                  className="glass-button"
                  onClick={() => download(game)}
                >
                  <Download size={15} /> Export PGN
                </button>
                <button
                  type="button"
                  className="glass-button"
                  onClick={() => removeGame(game.id)}
                >
                  <Trash2 size={15} /> Delete
                </button>
              </div>
            </article>
          ))}
        </>
      )}
    </main>
  )
}

export default GameHistoryPage
