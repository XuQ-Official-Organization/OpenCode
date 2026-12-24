import { useState } from 'react'
import { BookOpen, Star } from 'lucide-react'

const openingSamples = [
  { name: 'Ruy Lopez', eco: 'C60–C99', side: 'White', games: 24, winRate: 58, level: 'Classical' },
  { name: 'Italian Game', eco: 'C50–C59', side: 'White', games: 19, winRate: 63, level: 'Open Game' },
  { name: 'Queen’s Gambit', eco: 'D06–D69', side: 'White', games: 15, winRate: 53, level: 'Closed Game' },
  { name: 'Sicilian Defense', eco: 'B20–B99', side: 'Black', games: 31, winRate: 55, level: 'Semi-Open' },
  { name: 'French Defense', eco: 'C00–C19', side: 'Black', games: 12, winRate: 50, level: 'Semi-Open' },
  { name: 'Caro-Kann Defense', eco: 'B10–B19', side: 'Black', games: 17, winRate: 59, level: 'Semi-Open' },
]

export default function ProfileShowcase() {
  const [side, setSide] = useState<'All' | 'White' | 'Black'>('All')
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('cx-profile-opening-favorites') || '[]')
      return Array.isArray(saved)
        ? saved.filter((value): value is string => typeof value === 'string')
        : []
    } catch {
      return []
    }
  })

  const visible = openingSamples.filter((opening) => side === 'All' || opening.side === side)

  const toggleFavorite = (name: string) => {
    setFavorites((current) => {
      const next = current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name]

      try {
        localStorage.setItem('cx-profile-opening-favorites', JSON.stringify(next))
      } catch {
        // Favorites remain available for the current session.
      }

      return next
    })
  }

  return (
    <section className="cx-profile-section" aria-labelledby="cx-opening-repertoire-title">
      <div className="cx-profile-section-heading">
        <h2 id="cx-opening-repertoire-title">Opening Repertoire</h2>
        <BookOpen size={18} color="var(--cx-gold)" />
      </div>
      <div className="cx-profile-chart-card">
        <p>Browse opening ideas and save useful lines to a local shortlist.</p>
        <div style={{ display: 'flex', gap: 7, marginBottom: 12 }}>
          {(['All', 'White', 'Black'] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={`cx-profile-secondary-button ${side === value ? 'active' : ''}`}
              aria-pressed={side === value}
              onClick={() => setSide(value)}
            >
              {value}
            </button>
          ))}
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          {visible.map((opening) => (
            <article
              key={opening.name}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '11px 0',
                borderTop: '1px solid var(--cx-border)',
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ display: 'block', color: 'var(--cx-text)', fontSize: 12 }}>
                  {opening.name}
                </strong>
                <span style={{ display: 'block', marginTop: 4, color: 'var(--cx-muted)', fontSize: 10 }}>
                  {opening.side} · {opening.eco} · {opening.level}
                </span>
                <small style={{ display: 'block', marginTop: 4, color: 'var(--cx-muted)', fontSize: 9 }}>
                  {opening.games} reference games · {opening.winRate}% illustrative win rate
                </small>
              </div>
              <button
                type="button"
                onClick={() => toggleFavorite(opening.name)}
                aria-label={favorites.includes(opening.name)
                  ? `Remove ${opening.name} from favorites`
                  : `Save ${opening.name} to favorites`}
                aria-pressed={favorites.includes(opening.name)}
                style={{
                  display: 'grid',
                  placeItems: 'center',
                  width: 36,
                  height: 36,
                  flex: '0 0 36px',
                  border: '1px solid var(--cx-border)',
                  borderRadius: 9,
                  color: favorites.includes(opening.name) ? 'var(--cx-gold)' : 'var(--cx-muted)',
                  background: 'var(--cx-surface-2)',
                  cursor: 'pointer',
                }}
              >
                <Star size={16} fill={favorites.includes(opening.name) ? 'currentColor' : 'none'} />
              </button>
            </article>
          ))}
        </div>
        <small>Reference examples only—not your personal game history. Favorites are saved on this device.</small>
      </div>
    </section>
  )
}
