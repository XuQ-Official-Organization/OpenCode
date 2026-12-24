import { Link, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Layers3 } from 'lucide-react'
import {
  getPuzzleTheme,
  getPuzzleThemeCategory,
} from '../data/themes'
import '../styles/PuzzleThemes.css'

export default function PuzzleThemeDetailPage() {
  const { categorySlug, themeSlug } = useParams()

  const category = getPuzzleThemeCategory(categorySlug)
  const theme = getPuzzleTheme(categorySlug, themeSlug)

  if (!category || !theme) {
    return (
      <main className="puzzle-themes-page">
        <div className="puzzle-themes-empty">
          <h2>Theme not found</h2>
          <p>The requested puzzle theme does not exist.</p>
          <Link
            to="/puzzles/themes"
            className="puzzle-themes-action"
          >
            Back to Puzzle Themes
          </Link>
        </div>
      </main>
    )
  }

  return (
    <main className="puzzle-themes-page">
      <header className="puzzle-themes-header">
        <Link
          to={`/puzzles/themes/${category.slug}`}
          className="puzzle-themes-back"
        >
          <ChevronLeft size={18} />
          <span>{category.name}</span>
        </Link>

        <div className="puzzle-themes-heading">
          <span className="puzzle-themes-eyebrow">
            {category.name.toUpperCase()} THEME
          </span>
          <h1>{theme.name}</h1>
          <p>{theme.description}</p>
        </div>
      </header>

      <section className="puzzle-themes-content">
        <div className="puzzle-theme-overview">
          <div className="puzzle-theme-overview-icon">
            <Layers3 size={25} />
          </div>

          <div className="puzzle-theme-overview-info">
            <span>PUZZLE COLLECTION</span>
            <h2>{theme.name}</h2>
            <p>
              Explore puzzle sets focused on this chess theme.
            </p>
          </div>

          <div className="puzzle-theme-overview-count">
            <strong>{theme.sets.length}</strong>
            <span>{theme.sets.length === 1 ? 'SET' : 'SETS'}</span>
          </div>
        </div>

        <div className="puzzle-themes-section-heading">
          <div>
            <h2>Puzzle Sets</h2>
            <p>
              Each set will contain puzzles grouped by its learning focus.
            </p>
          </div>
        </div>

        {theme.sets.length > 0 ? (
          <div className="puzzle-theme-set-list">
            {theme.sets.map((set, index) => (
              <Link
                key={set.id}
                to={`/puzzles/themes/${category.slug}/${theme.slug}/${set.id}`}
                className="puzzle-theme-set-card"
              >
                <div className="puzzle-theme-set-number">
                  {String(index + 1).padStart(2, '0')}
                </div>

                <div className="puzzle-theme-set-info">
                  <h3>{set.title}</h3>
                  <p>{set.description}</p>
                  <span>
                    {set.puzzleCount} puzzles
                  </span>
                </div>

                <ChevronRight size={20} />
              </Link>
            ))}
          </div>
        ) : (
          <div className="puzzle-themes-empty">
            <Layers3 size={27} />
            <h3>No Puzzle Sets Yet</h3>
            <p>
              Puzzle sets for this theme have not been added yet.
              The collection will appear here once its puzzle content
              is prepared.
            </p>
          </div>
        )}
      </section>
    </main>
  )
}
