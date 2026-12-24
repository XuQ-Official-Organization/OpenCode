import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Search } from 'lucide-react'
import { puzzleThemeCategories } from '../data/themes'
import '../styles/PuzzleThemes.css'

export default function PuzzleThemesPage() {
  const [search, setSearch] = useState('')

  const filteredCategories = useMemo(() => {
    const query = search.trim().toLowerCase()

    if (!query) return puzzleThemeCategories

    return puzzleThemeCategories.filter((category) => {
      const categoryMatch =
        category.name.toLowerCase().includes(query) ||
        category.description.toLowerCase().includes(query)

      const themeMatch = category.themes.some((theme) =>
        theme.name.toLowerCase().includes(query)
      )

      return categoryMatch || themeMatch
    })
  }, [search])

  return (
    <main className="puzzle-themes-page">
      <header className="puzzle-themes-header">
        <Link to="/puzzles" className="puzzle-themes-back">
          <ChevronRight className="puzzle-themes-back-icon" />
          <span>Puzzles</span>
        </Link>

        <div className="puzzle-themes-heading">
          <span className="puzzle-themes-eyebrow">PUZZLE LIBRARY</span>
          <h1>Puzzle Themes</h1>
          <p>
            Explore chess puzzles by opening, game phase, tactical ideas,
            techniques, and strategies.
          </p>
        </div>
      </header>

      <section className="puzzle-themes-content">
        <div className="puzzle-themes-search">
          <Search size={18} />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search puzzle themes..."
            aria-label="Search puzzle themes"
          />
        </div>

        <div className="puzzle-themes-section-heading">
          <div>
            <h2>Explore Categories</h2>
            <p>
              Choose a category to browse its available puzzle themes.
            </p>
          </div>

          <span className="puzzle-themes-category-count">
            {filteredCategories.length} categories
          </span>
        </div>

        {filteredCategories.length > 0 ? (
          <div className="puzzle-theme-category-grid">
            {filteredCategories.map((category, index) => (
              <Link
                key={category.slug}
                to={`/puzzles/themes/${category.slug}`}
                className="puzzle-theme-category-card"
              >
                <div className="puzzle-theme-card-top">
                  <span className="puzzle-theme-card-number">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <ChevronRight size={19} />
                </div>

                <div className="puzzle-theme-card-info">
                  <h3>{category.name}</h3>
                  <p>{category.description}</p>
                </div>

                <div className="puzzle-theme-card-footer">
                  <span>
                    {category.themes.length}{' '}
                    {category.themes.length === 1 ? 'theme' : 'themes'}
                  </span>

                  <span
                    className={`puzzle-theme-status ${
                      category.status === 'ready'
                        ? 'is-ready'
                        : 'is-pending'
                    }`}
                  >
                    {category.status === 'ready' ? 'Available' : 'Coming Soon'}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="puzzle-themes-empty">
            <Search size={26} />
            <h3>No categories found</h3>
            <p>Try another search term.</p>
          </div>
        )}
      </section>
    </main>
  )
}
