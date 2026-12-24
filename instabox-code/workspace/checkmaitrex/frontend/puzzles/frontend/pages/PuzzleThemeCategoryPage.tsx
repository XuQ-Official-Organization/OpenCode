import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import {
  getPuzzleThemeCategory,
} from '../data/themes'
import '../styles/PuzzleThemes.css'

export default function PuzzleThemeCategoryPage() {
  const { categorySlug } = useParams()
  const [search, setSearch] = useState('')

  const category = getPuzzleThemeCategory(categorySlug)

  const filteredThemes = useMemo(() => {
    if (!category) return []

    const query = search.trim().toLowerCase()

    if (!query) return category.themes

    return category.themes.filter((theme) =>
      theme.name.toLowerCase().includes(query)
    )
  }, [category, search])

  if (!category) {
    return (
      <main className="puzzle-themes-page">
        <div className="puzzle-themes-empty">
          <h2>Category not found</h2>
          <p>The requested puzzle theme category does not exist.</p>
          <Link to="/puzzles/themes" className="puzzle-themes-action">
            Back to Puzzle Themes
          </Link>
        </div>
      </main>
    )
  }

  return (
    <main className="puzzle-themes-page">
      <header className="puzzle-themes-header">
        <Link to="/puzzles/themes" className="puzzle-themes-back">
          <ChevronLeft size={18} />
          <span>Puzzle Themes</span>
        </Link>

        <div className="puzzle-themes-heading">
          <span className="puzzle-themes-eyebrow">PUZZLE CATEGORY</span>
          <h1>{category.name}</h1>
          <p>{category.description}</p>
        </div>
      </header>

      <section className="puzzle-themes-content">
        <div className="puzzle-themes-section-heading">
          <div>
            <h2>Available Themes</h2>
            <p>
              Browse the themes included in the {category.name} category.
            </p>
          </div>

          <span className="puzzle-themes-category-count">
            {category.themes.length} themes
          </span>
        </div>

        {category.themes.length > 0 && (
          <div className="puzzle-themes-search">
            <Search size={18} />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={`Search ${category.name.toLowerCase()}...`}
              aria-label={`Search ${category.name} themes`}
            />
          </div>
        )}

        {filteredThemes.length > 0 ? (
          <div className="puzzle-theme-list">
            {filteredThemes.map((theme) => (
              <Link
                key={theme.slug}
                to={`/puzzles/themes/${category.slug}/${theme.slug}`}
                className="puzzle-theme-list-item"
              >
                <div className="puzzle-theme-list-info">
                  <h3>{theme.name}</h3>
                  <p>{theme.description}</p>
                </div>

                <div className="puzzle-theme-list-meta">
                  <span>
                    {theme.sets.length}{' '}
                    {theme.sets.length === 1 ? 'set' : 'sets'}
                  </span>
                  <ChevronRight size={19} />
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="puzzle-themes-empty">
            {category.themes.length === 0 ? (
              <>
                <h3>Coming Soon</h3>
                <p>
                  The themes for this category are still being finalized.
                </p>
              </>
            ) : (
              <>
                <Search size={26} />
                <h3>No themes found</h3>
                <p>Try another search term.</p>
              </>
            )}
          </div>
        )}
      </section>
    </main>
  )
}
