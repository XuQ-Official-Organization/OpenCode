import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import LiquidGlassSurface from '../../../shared/components/glass/LiquidGlassSurface'
import '../styles/OpeningsPage.css'

type SamplePlayer = {
  name: string
  rapid: number
  blitz: number
  bullet: number
  games: number
  wins: number
  draws: number
  losses: number
}

/**
 * SAMPLE DATA ONLY. There is no backend/global ranking in this frontend-only
 * phase, so these invented rows exist solely to preview the interface with
 * an unmistakable label. They must not be presented as real players.
 */
const SAMPLE_PLAYERS: SamplePlayer[] = [
  { name: 'Sample Player Alpha', rapid: 1842, blitz: 1790, bullet: 1715, games: 214, wins: 118, draws: 41, losses: 55 },
  { name: 'Sample Player Bravo', rapid: 1760, blitz: 1811, bullet: 1688, games: 187, wins: 99, draws: 36, losses: 52 },
  { name: 'Sample Player Charlie', rapid: 1695, blitz: 1654, bullet: 1740, games: 260, wins: 121, draws: 52, losses: 87 },
  { name: 'Sample Player Delta', rapid: 1620, blitz: 1702, bullet: 1601, games: 143, wins: 70, draws: 29, losses: 44 },
  { name: 'Sample Player Echo', rapid: 1588, blitz: 1540, bullet: 1675, games: 198, wins: 84, draws: 47, losses: 67 },
]

type Category = 'rapid' | 'blitz' | 'bullet'

function LeaderboardPage() {
  const navigate = useNavigate()
  const [category, setCategory] = useState<Category>('rapid')

  const ranked = [...SAMPLE_PLAYERS].sort((a, b) => b[category] - a[category])

  return (
    <main className="cx-leaderboard-page">
      <header className="cx-openings-header">
        <button
          type="button"
          className="glass-button"
          onClick={() => navigate('/')}
          aria-label="Back to Home"
        >
          <ArrowLeft size={17} /> Home
        </button>
        <h1>Leaderboard</h1>
        <span style={{ width: 92 }} />
      </header>

      <LiquidGlassSurface preset="card" style={{ padding: 18 }}>
        <p>
          <span className="cx-sample-badge">SAMPLE DATA — NOT GLOBAL RANKINGS</span>
        </p>
        <p style={{ color: 'var(--cx-muted)' }}>
          This frontend-only preview uses invented sample rows to show the
          layout. No real players are connected and these are not verified
          ratings. A future backend can replace this data source without
          changing the interface.
        </p>

        <label style={{ display: 'grid', gap: 6, maxWidth: 240, marginBottom: 14 }}>
          <span style={{ fontSize: 12, fontWeight: 650, color: 'var(--cx-muted)' }}>
            Category
          </span>
          <select
            className="glass-select"
            value={category}
            onChange={(e) => setCategory(e.target.value as Category)}
            aria-label="Rating category"
          >
            <option value="rapid">Rapid</option>
            <option value="blitz">Blitz</option>
            <option value="bullet">Bullet</option>
          </select>
        </label>

        <table className="cx-leaderboard-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Player (sample)</th>
              <th>Rating</th>
              <th>Games</th>
              <th>W / D / L</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((player, i) => (
              <tr key={player.name}>
                <td>{i + 1}</td>
                <td>{player.name}</td>
                <td>{player[category]}</td>
                <td>{player.games}</td>
                <td>
                  {player.wins} / {player.draws} / {player.losses}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </LiquidGlassSurface>
    </main>
  )
}

export default LeaderboardPage
